import io
import os
import re
import secrets
import time
import uuid
from collections import defaultdict, deque
from datetime import timedelta, timezone
from functools import wraps
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, abort, g, jsonify, request, send_file, session
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

import triage
import voice
from models import (Base, Complaint, Event, Pickup, StoredFile, User, as_utc,
                    iso, now)

HERE = Path(__file__).parent
IST = timezone(timedelta(hours=5, minutes=30))
PRIORITIES = ["high", "medium", "low"]
OPEN = ["submitted", "assigned", "reopened"]


def database(url):
    """Hosts hand out postgres:// links. SQLAlchemy needs the driver named."""
    for start in ("postgres://", "postgresql://"):
        if url.startswith(start):
            url = "postgresql+psycopg://" + url[len(start):]
    # Hosted databases often sit behind a pooler that cannot keep prepared statements.
    args = {"prepare_threshold": None} if url.startswith("postgresql+psycopg") else {}
    return create_engine(url, pool_pre_ping=True, connect_args=args)


def secret_key(folder):
    if os.getenv("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    path = folder / "secret_key"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


def create_app(data_dir=None, database_url=None):
    load_dotenv(HERE / ".env")
    data = Path(data_dir or HERE / "data")
    data.mkdir(parents=True, exist_ok=True)
    url = (database_url or os.getenv("DATABASE_URL")
           or f"sqlite:///{(data / 'cleancity.db').as_posix()}")
    engine = database(url)
    Base.metadata.create_all(engine)
    Session = sessionmaker(engine, expire_on_commit=False)

    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=secret_key(data), MAX_CONTENT_LENGTH=12 * 1024 * 1024,
        SESSION_COOKIE_SAMESITE="Lax", SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE") == "1",
        PERMANENT_SESSION_LIFETIME=timedelta(days=14))
    app.Session = Session

    # ---------- helpers ----------

    @app.before_request
    def open_db():
        g.db = Session()
        uid = session.get("uid")
        g.user = g.db.get(User, uid) if uid else None

    @app.teardown_request
    def close_db(_error):
        db = g.pop("db", None)
        if db is not None:
            db.close()

    @app.errorhandler(HTTPException)
    def http_error(error):
        text = {413: "That file is too large. The limit is 12 MB."}.get(
            error.code, error.description)
        return jsonify(error=text), error.code

    def needs(*roles):
        def wrap(view):
            @wraps(view)
            def inner(*args, **kwargs):
                if not g.user:
                    abort(401, "Sign in to continue.")
                if roles and g.user.role not in roles:
                    abort(403, "Your account cannot do this.")
                return view(*args, **kwargs)
            return inner
        return wrap

    calls = defaultdict(deque)

    def limit(name, most, seconds, who=None):
        """Small in-memory rate limit. Protects logins and paid API credits."""
        queue = calls[(name, who or (g.user.id if g.user else request.remote_addr))]
        while queue and queue[0] < time.time() - seconds:
            queue.popleft()
        if len(queue) >= most:
            abort(429, "Too many tries. Wait a few minutes and try again.")
        queue.append(time.time())

    def body():
        value = request.get_json(silent=True)
        if not isinstance(value, dict):
            abort(400, "Send the details as JSON.")
        return value

    def text_of(source, key, most, required=None):
        value = str(source.get(key) or "").strip()[:most]
        if required and not value:
            abort(400, required)
        return value

    def read_photo():
        """Re-encodes the photo, which also strips hidden GPS and camera data."""
        file = request.files.get("photo")
        if not file:
            abort(400, "Add a photo first.")
        try:
            image = ImageOps.exif_transpose(Image.open(file.stream)).convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError,
                Image.DecompressionBombError):
            abort(400, "That file is not a photo this app can open. Use JPG or PNG.")
        image.thumbnail((1600, 1600))
        out = io.BytesIO()
        image.save(out, "JPEG", quality=82)
        return out.getvalue()

    def save_photo(jpeg):
        name = f"{uuid.uuid4().hex}.jpg"
        g.db.add(StoredFile(name=name, data=jpeg))
        return name

    def load_file(name):
        row = g.db.get(StoredFile, name)
        if row:
            return row.data
        old = data / "photos" / name  # photos saved by the first version of the app
        return old.read_bytes() if old.is_file() else None

    def save_clip(name, audio):
        with Session() as db:
            db.add(StoredFile(name=name, data=audio))
            try:
                db.commit()
            except IntegrityError:
                pass  # another request saved the same sentence first

    def location(source, required=True):
        try:
            lat, lng = float(source["lat"]), float(source["lng"])
        except (KeyError, TypeError, ValueError):
            if required:
                abort(400, "Set the location of the garbage.")
            return None
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            abort(400, "That location is not valid.")
        return lat, lng

    def find(cid):
        c = g.db.get(Complaint, cid)
        allowed = c and (g.user.role == "admin" or c.resident_id == g.user.id
                         or c.worker_id == g.user.id)
        if not allowed:
            abort(404, "No complaint found with that number.")
        return c

    def targets(c):
        """When a worker should be assigned and the site clean. A reopened
        complaint gets a fresh deadline from the moment it was sent back."""
        assign, clean = triage.TARGET_HOURS[c.priority]
        again = [e.created_at for e in c.events if e.status == "reopened"]
        start = as_utc(again[-1] if again else c.created_at)
        return start + timedelta(hours=assign), start + timedelta(hours=clean)

    def spoken_time(value):
        local = value.astimezone(IST)
        return f"{local:%A}, {local.day} {local:%B} at " + f"{local:%I:%M %p}".lstrip("0")

    def log(c, status, message):
        c.status = status
        c.events.append(Event(status=status, message=message))

    def show(c, full=False):
        assign_by, clean_by = targets(c)
        waiting = c.status in OPEN
        out = {
            "id": c.id, "code": c.code, "category": c.category,
            "label": triage.label(c.category), "department": c.department,
            "priority": c.priority, "reasons": c.reasons, "status": c.status,
            "description": c.description, "place": c.place, "lat": c.lat,
            "lng": c.lng, "suggested_category": c.suggested_category,
            "suggested_by": c.suggested_by,
            "worker": {"id": c.worker.id, "name": c.worker.name} if c.worker else None,
            "duplicate_of": f"CC-{1000 + c.duplicate_of}" if c.duplicate_of else None,
            "photo_before": f"/api/photos/{c.photo_before}",
            "photo_after": f"/api/photos/{c.photo_after}" if c.photo_after else None,
            "created_at": iso(c.created_at), "resolved_at": iso(c.resolved_at),
            "due_at": iso(clean_by) if waiting else None,
            "late": waiting and now() > clean_by,
        }
        # A duplicate link is only useful to staff; residents see their own report.
        if g.user.role != "admin":
            out["duplicate_of"] = bool(c.duplicate_of)
        else:
            out["resident"] = c.resident.name
        if full:
            out["events"] = [{"id": e.id, "status": e.status, "message": e.message,
                              "created_at": iso(e.created_at)} for e in c.events]
            ahead = []
            if c.status == "submitted":
                ahead.append({"step": "assigned", "by": iso(assign_by)})
            if waiting:
                ahead.append({"step": "resolved", "by": iso(clean_by)})
            if c.status != "confirmed":
                ahead.append({"step": "confirmed", "by": None})
            out["ahead"] = ahead
        return out

    @app.get("/api/health")
    def health():
        return {"ok": True}

    # ---------- accounts ----------

    @app.post("/api/register")
    def register():
        limit("register", 60, 3600, request.remote_addr)  # shared behind a proxy
        d = body()
        name = text_of(d, "name", 80, "Enter your name.")
        email = text_of(d, "email", 160, "Enter your email.").lower()
        password = str(d.get("password") or "")
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            abort(400, "That email address is not valid.")
        if len(password) < 8:
            abort(400, "Use a password with at least 8 characters.")
        user = User(name=name, email=email, role="resident",
                    area=text_of(d, "area", 80),
                    password_hash=generate_password_hash(password))
        g.db.add(user)
        try:
            g.db.commit()
        except IntegrityError:
            abort(409, "An account with this email already exists. Sign in instead.")
        session.clear()
        session.permanent = True
        session["uid"] = user.id
        return user.public(), 201

    @app.post("/api/login")
    def login():
        d = body()
        email = text_of(d, "email", 160).lower()
        limit("login", 10, 600, f"{request.remote_addr}|{email}")
        user = g.db.scalar(select(User).where(User.email == email))
        if not user or not check_password_hash(user.password_hash, str(d.get("password") or "")):
            abort(401, "Email or password is wrong.")
        session.clear()
        session.permanent = True
        session["uid"] = user.id
        return user.public()

    @app.post("/api/logout")
    def logout():
        session.clear()
        return {"ok": True}

    @app.get("/api/me")
    def me():
        return jsonify(user=g.user.public() if g.user else None,
                       voice=voice.enabled(), photo_ai=bool(os.getenv("ANTHROPIC_API_KEY")),
                       categories={k: v[0] for k, v in triage.CATEGORIES.items()})

    @app.patch("/api/me")
    @needs()
    def update_me():
        g.user.area = text_of(body(), "area", 80)
        g.db.commit()
        return g.user.public()

    # ---------- reporting ----------

    @app.post("/api/analyze")
    @needs("resident")
    def analyze():
        limit("analyze", 30, 3600)
        return triage.from_photo(read_photo(), text_of(request.form, "description", 1000))

    @app.post("/api/transcribe")
    @needs("resident")
    def transcribe():
        if not voice.enabled():
            abort(503, "Voice complaints need an ElevenLabs key. Type the problem instead.")
        limit("transcribe", 20, 3600)
        file = request.files.get("audio")
        audio = file.read() if file else b""
        if not audio:
            abort(400, "The recording is empty. Try again.")
        try:
            text = voice.transcribe(audio, file.filename or "voice.webm",
                                    file.mimetype or "audio/webm")
        except voice.VoiceError as error:
            abort(502, str(error))
        return {"text": text} | {"guess": triage.from_text(text)}

    @app.post("/api/complaints")
    @needs("resident")
    def create_complaint():
        limit("complaint", 20, 3600)
        f = request.form
        category = f.get("category")
        if category not in triage.CATEGORIES:
            abort(400, "Choose the type of problem.")
        lat, lng = location(f)
        description = text_of(f, "description", 1000)
        near, large = f.get("near_sensitive") == "true", f.get("large_pile") == "true"
        jpeg = read_photo()

        week_ago = now() - timedelta(days=7)
        nearby = [c for c in g.db.scalars(select(Complaint).where(
                      Complaint.category == category, Complaint.status.in_(OPEN)))
                  if as_utc(c.created_at) > week_ago
                  and triage.metres(lat, lng, c.lat, c.lng) <= 75]
        original = next((c for c in nearby if not c.duplicate_of), None)
        repeats = len(nearby)
        priority, reasons = triage.prioritise(category, description, near, large, repeats)

        seconds = f.get("seconds", "")
        suggestion = f.get("suggested_category")
        c = Complaint(
            resident_id=g.user.id, category=category, description=description,
            department=triage.CATEGORIES[category][1], priority=priority,
            reasons=reasons, lat=lat, lng=lng, place=text_of(f, "place", 200),
            near_sensitive=near, large_pile=large,
            suggested_category=suggestion if suggestion in triage.CATEGORIES else None,
            suggested_by=f.get("suggested_by") if f.get("suggested_by") in ("ai", "keywords") else None,
            seconds_to_file=min(int(seconds), 3600) if seconds.isdigit() else None,
            duplicate_of=original.id if original else None, photo_before=save_photo(jpeg))
        g.db.add(c)
        g.db.flush()
        already = " Someone nearby reported this too, so we raised its urgency." if original else ""
        log(c, "submitted", f"Complaint received. {triage.label(category)}, {priority} priority."
            f"{already} Your tracking number is {c.code}. "
            f"We expect the site to be clean by {spoken_time(targets(c)[1])}. "
            "You will be notified when a worker is assigned.")
        # A repeat report also pushes the first report up the queue.
        if original:
            level, why = triage.prioritise(category, original.description,
                                           original.near_sensitive, original.large_pile, repeats)
            if PRIORITIES.index(level) < PRIORITIES.index(original.priority):
                original.priority = level
            original.reasons = why
        g.db.commit()
        return show(c, full=True), 201

    @app.get("/api/complaints")
    @needs()
    def list_complaints():
        query = select(Complaint).order_by(Complaint.id.desc())
        if g.user.role == "resident":
            query = query.where(Complaint.resident_id == g.user.id)
        elif g.user.role == "worker":
            query = query.where(Complaint.worker_id == g.user.id)
        rows = [show(c) for c in g.db.scalars(query)]
        if g.user.role == "worker":
            here = location(request.args, required=False)
            for r in rows:
                r["distance"] = (round(triage.metres(*here, r["lat"], r["lng"]))
                                 if here else None)
            rows.sort(key=lambda r: (r["status"] not in OPEN,
                                     PRIORITIES.index(r["priority"]), r["distance"] or 0))
        return jsonify(rows)

    @app.get("/api/complaints/<int:cid>")
    @needs()
    def get_complaint(cid):
        c = find(cid)
        if c.resident_id == g.user.id:
            for e in c.events:
                e.seen = True
            g.db.commit()
        return show(c, full=True)

    @app.get("/api/notifications")
    @needs("resident")
    def notifications():
        rows = g.db.scalars(select(Event).join(Complaint).where(
            Complaint.resident_id == g.user.id, Event.seen.is_(False),
            Event.status.in_(["assigned", "resolved"])).order_by(Event.id.desc()))
        return jsonify([{"id": e.id, "complaint_id": e.complaint_id,
                         "message": e.message} for e in rows])

    @app.get("/api/photos/<name>")
    @needs()
    def photo(name):
        c = g.db.scalar(select(Complaint).where(
            (Complaint.photo_before == name) | (Complaint.photo_after == name)))
        if not c:
            abort(404, "Photo not found.")
        find(c.id)
        jpeg = load_file(name)
        if jpeg is None:
            abort(404, "Photo not found.")
        reply = send_file(io.BytesIO(jpeg), mimetype="image/jpeg")
        reply.headers["Cache-Control"] = "private, max-age=3600"
        return reply

    @app.get("/api/events/<int:eid>/voice")
    @needs()
    def event_voice(eid):
        e = g.db.get(Event, eid)
        if not e:
            abort(404, "Message not found.")
        find(e.complaint_id)
        return spoken(e.message)

    def spoken(text):
        if not voice.enabled():
            abort(503, "ElevenLabs is not set up.")
        limit("voice", 60, 3600)
        try:
            return send_file(io.BytesIO(voice.speak(text, load_file, save_clip)),
                             mimetype="audio/mpeg")
        except voice.VoiceError as error:
            abort(502, str(error))

    # ---------- worker and resident steps ----------

    @app.post("/api/complaints/<int:cid>/resolve")
    @needs("worker")
    def resolve(cid):
        c = find(cid)
        if c.status not in ("assigned", "reopened"):
            abort(409, "This task is already finished.")
        c.photo_after = save_photo(read_photo())
        c.resolved_at = now()
        log(c, "resolved", f"Good news. The site for complaint {c.code} has been cleaned. "
            "Please check the photo and confirm.")
        g.db.commit()
        return show(c, full=True)

    @app.post("/api/complaints/<int:cid>/confirm")
    @needs("resident")
    def confirm(cid):
        c = find(cid)
        if c.status != "resolved":
            abort(409, "There is nothing to confirm yet.")
        if body().get("clean") is True:
            c.confirmed_at = now()
            log(c, "confirmed", f"Thank you for confirming. Complaint {c.code} is closed.")
        else:
            c.resolved_at = None
            again = now() + timedelta(hours=triage.TARGET_HOURS[c.priority][1])
            log(c, "reopened", f"Complaint {c.code} is open again. The team will return to the site. "
                f"Expected by {spoken_time(again)}.")
        g.db.commit()
        return show(c, full=True)

    # ---------- admin ----------

    @app.patch("/api/complaints/<int:cid>")
    @needs("admin")
    def edit(cid):
        c, d = find(cid), body()
        if "category" in d:
            if d["category"] not in triage.CATEGORIES:
                abort(400, "Choose a valid problem type.")
            c.category = d["category"]
            c.department = triage.CATEGORIES[c.category][1]
        if "priority" in d:
            if d["priority"] not in PRIORITIES:
                abort(400, "Choose a valid priority.")
            c.priority = d["priority"]
        if "worker_id" in d and d["worker_id"] != c.worker_id:
            worker = g.db.get(User, d["worker_id"]) if isinstance(d["worker_id"], int) else None
            if not worker or worker.role != "worker":
                abort(400, "Choose a worker.")
            if c.status not in OPEN:
                abort(409, "This complaint is already resolved.")
            c.worker = worker
            log(c, "assigned", f"A worker has been assigned to complaint {c.code}. "
                f"{worker.name} will clean the site. "
                f"Expected by {spoken_time(targets(c)[1])}.")
        g.db.commit()
        return show(c, full=True)

    @app.get("/api/workers")
    @needs("admin")
    def workers():
        rows = g.db.scalars(select(User).where(User.role == "worker").order_by(User.name))
        return jsonify([u.public() for u in rows])

    @app.post("/api/workers")
    @needs("admin")
    def add_worker():
        d = body()
        name = text_of(d, "name", 80, "Enter the worker's name.")
        email = text_of(d, "email", 160, "Enter the worker's email.").lower()
        if len(str(d.get("password") or "")) < 8:
            abort(400, "Use a password with at least 8 characters.")
        user = User(name=name, email=email, role="worker",
                    password_hash=generate_password_hash(str(d["password"])))
        g.db.add(user)
        try:
            g.db.commit()
        except IntegrityError:
            abort(409, "An account with this email already exists.")
        return user.public(), 201

    def summary():
        rows = list(g.db.scalars(select(Complaint)))
        today = now().astimezone(IST).date()

        def is_today(value):
            return value and as_utc(value).astimezone(IST).date() == today

        def average(values):
            values = [v for v in values if v is not None]
            return round(sum(values) / len(values), 1) if values else None

        done = [c for c in rows if c.status in ("resolved", "confirmed")]
        judged = [c for c in rows if c.suggested_by == "ai" and c.suggested_category]
        waiting = [c for c in rows if c.status in OPEN]
        new = sum(1 for c in rows if is_today(c.created_at))
        cleaned = sum(1 for c in rows if is_today(c.resolved_at))
        urgent = sum(1 for c in waiting if c.priority == "high")

        def count(n, word):
            return f"{n} {word}{'' if n == 1 else 's'}"
        return {
            "new_today": new, "cleaned_today": cleaned, "open": len(waiting),
            "urgent": urgent, "unassigned": sum(1 for c in waiting if not c.worker_id),
            "seconds_to_file": average(c.seconds_to_file for c in rows),
            "hours_to_resolve": average(
                (as_utc(c.resolved_at) - as_utc(c.created_at)).total_seconds() / 3600
                for c in done if c.resolved_at),
            "confirmed_share": round(100 * sum(c.status == "confirmed" for c in done)
                                     / len(done)) if done else None,
            "repeat_points": len({c.duplicate_of for c in rows if c.duplicate_of}),
            "ai_accuracy": round(100 * sum(c.suggested_category == c.category for c in judged)
                                 / len(judged)) if judged else None,
            "text": f"Daily summary. {count(new, 'new complaint')} today, "
                    f"{count(cleaned, 'site')} cleaned. {count(len(waiting), 'complaint')} still open, "
                    f"{urgent} high priority.",
        }

    @app.get("/api/stats")
    @needs("admin")
    def stats():
        return summary()

    @app.get("/api/stats/voice")
    @needs("admin")
    def stats_voice():
        return spoken(summary()["text"])

    # ---------- collection schedule ----------

    def next_pickup(area):
        local = now().astimezone(IST)
        best = None
        for p in g.db.scalars(select(Pickup).where(Pickup.area == area)):
            hour, minute = map(int, p.time.split(":"))
            when = (local + timedelta(days=(p.weekday - local.weekday()) % 7)).replace(
                hour=hour, minute=minute, second=0, microsecond=0)
            if when <= local:
                when += timedelta(days=7)
            if best is None or when < best[0]:
                best = (when, p)
        if not best:
            return None
        when, p = best
        days = (when.date() - local.date()).days
        day = {0: "today", 1: "tomorrow"}.get(days, f"on {when:%A}")
        clock = f"{when:%I:%M %p}".lstrip("0")
        return {"at": when.isoformat(), "waste": p.waste,
                "text": f"Reminder. {p.waste} collection in {area} is {day} at {clock}. "
                        "Please keep your bin ready."}

    @app.get("/api/schedule")
    @needs()
    def schedule():
        rows = [p.public() for p in g.db.scalars(
            select(Pickup).order_by(Pickup.area, Pickup.weekday, Pickup.time))]
        return {"pickups": rows, "areas": sorted({r["area"] for r in rows}),
                "next": next_pickup(g.user.area) if g.user.area else None}

    @app.get("/api/schedule/voice")
    @needs()
    def schedule_voice():
        coming = next_pickup(g.user.area)
        if not coming:
            abort(404, "No collection is planned for your area yet.")
        return spoken(coming["text"])

    @app.post("/api/schedule")
    @needs("admin")
    def add_pickup():
        d = body()
        clock = text_of(d, "time", 5)
        if d.get("weekday") not in range(7) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", clock):
            abort(400, "Choose a day and a time.")
        p = Pickup(area=text_of(d, "area", 80, "Enter the area."), weekday=int(d["weekday"]),
                   time=clock, waste=text_of(d, "waste", 40, "Enter the waste type."))
        g.db.add(p)
        g.db.commit()
        return p.public(), 201

    @app.delete("/api/schedule/<int:pid>")
    @needs("admin")
    def delete_pickup(pid):
        p = g.db.get(Pickup, pid)
        if p:
            g.db.delete(p)
            g.db.commit()
        return {"ok": True}

    return app


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=5000, threaded=True)
