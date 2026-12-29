import io
from datetime import datetime, timedelta

import pytest
import requests
from PIL import Image

import seed
import triage
import voice
from app import create_app, database
from models import Complaint


@pytest.fixture
def app(tmp_path, monkeypatch):
    for key in ("ELEVENLABS_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_VOICE_ID"):
        monkeypatch.setenv(key, "")
    app = create_app(tmp_path, f"sqlite:///{(tmp_path / 't.db').as_posix()}")
    seed.demo(app)
    return app


def login(app, who):
    client = app.test_client()
    reply = client.post("/api/login", json={"email": f"{who}@demo.test",
                                            "password": seed.DEMO_PASSWORD})
    assert reply.status_code == 200
    return client


def photo():
    out = io.BytesIO()
    Image.new("RGB", (60, 40), "green").save(out, "PNG")
    out.seek(0)
    return out, "p.png"


def report(client, **extra):
    return client.post("/api/complaints", data={
        "photo": photo(), "category": "overflowing_bin", "lat": "11.0168",
        "lng": "76.9558", "near_sensitive": "true"} | extra)


def test_full_flow(app):
    resident, admin, worker = (login(app, w) for w in ("resident", "admin", "kumar"))
    made = report(resident)
    assert made.status_code == 201
    c = made.json
    assert c["priority"] == "high" and c["code"] == "CC-1001"
    assert "CC-1001" in c["events"][0]["message"]
    url = f"/api/complaints/{c['id']}"
    assert worker.get(url).status_code == 404  # not assigned yet

    kumar = next(w for w in admin.get("/api/workers").json if w["name"] == "Kumar")
    assert admin.patch(url, json={"worker_id": kumar["id"]}).json["status"] == "assigned"
    assert len(resident.get("/api/notifications").json) == 1
    assert len(worker.get("/api/complaints?lat=11.02&lng=76.95").json) == 1
    assert worker.post(url + "/resolve").status_code == 400  # proof photo required
    assert worker.post(url + "/resolve", data={"photo": photo()}).json["status"] == "resolved"
    assert resident.post(url + "/confirm", json={"clean": False}).json["status"] == "reopened"
    worker.post(url + "/resolve", data={"photo": photo()})
    assert resident.post(url + "/confirm", json={"clean": True}).json["status"] == "confirmed"
    assert admin.get("/api/stats").json["confirmed_share"] == 100


def test_expected_time(app):
    resident, admin = login(app, "resident"), login(app, "admin")
    c = report(resident).json
    url = f"/api/complaints/{c['id']}"

    def hours(row, start):
        return (datetime.fromisoformat(row["due_at"]) - start).total_seconds() / 3600
    created = datetime.fromisoformat(c["created_at"])
    assert hours(c, created) == 24 and c["late"] is False
    assert [a["step"] for a in c["ahead"]] == ["assigned", "resolved", "confirmed"]
    assert "We expect the site to be clean by" in c["events"][0]["message"]
    assert hours(admin.patch(url, json={"priority": "low"}).json, created) == 72
    with app.Session() as db:
        db.get(Complaint, c["id"]).created_at = created - timedelta(days=4)
        db.commit()
    assert resident.get(url).json["late"] is True


def test_permissions(app):
    resident = login(app, "resident")
    c = report(resident).json
    other = app.test_client()
    assert other.get("/api/complaints").status_code == 401
    made = other.post("/api/register", json={"name": "X", "email": "x@demo.test",
                                             "password": "12345678", "role": "admin"})
    assert made.json["role"] == "resident"
    assert other.get(f"/api/complaints/{c['id']}").status_code == 404
    assert other.get(c["photo_before"]).status_code == 404
    assert other.get(f"/api/events/{c['events'][0]['id']}/voice").status_code == 404
    assert resident.get(c["photo_before"]).status_code == 200
    assert resident.patch(f"/api/complaints/{c['id']}", json={}).status_code == 403
    assert resident.get("/api/stats").status_code == 403


def test_duplicate_raises_first_report(app):
    resident, admin = login(app, "resident"), login(app, "admin")
    first = report(resident, near_sensitive="false").json
    assert first["priority"] == "medium"
    assert report(resident, near_sensitive="false").json["duplicate_of"] is True
    report(resident, near_sensitive="false")
    assert admin.get(f"/api/complaints/{first['id']}").json["priority"] == "high"
    assert report(resident, lat="11.05").json["duplicate_of"] is False


def test_bad_input(app):
    resident = login(app, "resident")
    assert report(resident, photo=(io.BytesIO(b"nope"), "x.jpg")).status_code == 400
    assert report(resident, category="x").status_code == 400
    assert report(resident, lat="abc").status_code == 400
    assert report(resident, lat="nan").status_code == 400


def test_hosted_database_links():
    for link in ("postgres://u:p@h/d?sslmode=require", "postgresql://u:p@h/d?sslmode=require"):
        assert database(link).url.drivername == "postgresql+psycopg"


def test_schedule_and_no_voice_key(app):
    resident = login(app, "resident")
    assert "Demo Ward" in resident.get("/api/schedule").json["next"]["text"]
    assert resident.get("/api/schedule/voice").status_code == 503


class Reply:
    ok, status_code, content, text = True, 200, b"mp3", ""

    def __init__(self, data=None):
        self.data = data

    def json(self):
        return self.data

    def raise_for_status(self):
        pass


def test_elevenlabs_is_called_once_per_sentence(app, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "test")
    monkeypatch.setattr(voice, "_voice_id", None)
    calls = []
    monkeypatch.setattr(requests, "get", lambda *a, **k: Reply({"voices": [{"voice_id": "v1"}]}))
    monkeypatch.setattr(requests, "post", lambda url, **k: calls.append((url, k)) or Reply(
        {"text": "The bin near the school is overflowing."}))
    resident = login(app, "resident")
    eid = report(resident).json["events"][0]["id"]
    for _ in range(2):
        reply = resident.get(f"/api/events/{eid}/voice")
        assert reply.data == b"mp3" and reply.mimetype == "audio/mpeg"
    assert len(calls) == 1 and calls[0][0].endswith("/v1/text-to-speech/v1")
    heard = resident.post("/api/transcribe", data={"audio": (io.BytesIO(b"a"), "v.webm")}).json
    assert heard["guess"]["category"] == "overflowing_bin" and heard["guess"]["near_sensitive"]


def test_photo_ai_and_fallback(app, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    answer = {"content": [{"type": "text", "text": '```json\n{"category":"blocked_drain",'
              '"large_pile":false,"near_sensitive":false,"summary":"A drain full of plastic."}\n```'}]}
    monkeypatch.setattr(requests, "post", lambda *a, **k: Reply(answer))
    assert triage.from_photo(b"x", "")["category"] == "blocked_drain"

    def down(*a, **k):
        raise requests.ConnectionError
    monkeypatch.setattr(requests, "post", down)
    guess = triage.from_photo(b"x", "plastic bottles everywhere")
    assert guess["category"] == "plastic_litter" and guess["source"] == "keywords"
