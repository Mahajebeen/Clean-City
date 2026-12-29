"""Set up accounts.

python seed.py --demo              demo admin, workers, resident and a schedule
python seed.py --admin you@x.com   a real admin account (asks for a password)
python seed.py --from-env          for hosting: uses ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_PASSWORD
"""
import argparse
import getpass
import os
import sys

from sqlalchemy import select
from werkzeug.security import generate_password_hash

from app import create_app
from models import Pickup, User

DEMO_PASSWORD = "cleancity-demo"
DEMO = [("Ward Officer", "admin@demo.test", "admin"),
        ("Kumar", "kumar@demo.test", "worker"),
        ("Selvi", "selvi@demo.test", "worker"),
        ("Demo Resident", "resident@demo.test", "resident")]
AREA = "Demo Ward"
WASTE = [(0, "Wet waste"), (1, "Dry waste"), (2, "Wet waste"), (3, "Dry waste"),
         (4, "Wet waste"), (5, "Hazardous waste")]


def add(db, name, email, role, password, area=""):
    if db.scalar(select(User).where(User.email == email)):
        print(f"{email} already exists, skipped")
        return
    db.add(User(name=name, email=email, role=role, area=area,
                password_hash=generate_password_hash(password)))
    print(f"added {role}: {email}")


def demo(app, password=DEMO_PASSWORD):
    with app.Session() as db:
        for name, email, role in DEMO:
            add(db, name, email, role, password, AREA if role == "resident" else "")
        if not db.scalar(select(Pickup).where(Pickup.area == AREA)):
            db.add_all(Pickup(area=AREA, weekday=d, time="07:30", waste=w) for d, w in WASTE)
        db.commit()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--from-env", action="store_true")
    parser.add_argument("--admin", metavar="EMAIL")
    args = parser.parse_args()
    if args.from_env:
        app = create_app()
        email, password = os.getenv("ADMIN_EMAIL"), os.getenv("ADMIN_PASSWORD") or ""
        shown = os.getenv("DEMO_PASSWORD") or ""
        if DEMO_PASSWORD in (password, shown):
            sys.exit("Do not use the password from the README on a public site.")
        if email and len(password) >= 8:
            with app.Session() as db:
                add(db, "Admin", email.strip().lower(), "admin", password)
                db.commit()
        else:
            print("No admin added. Set ADMIN_EMAIL and ADMIN_PASSWORD (8 or more characters).")
        if len(shown) >= 8:
            demo(app, shown)
    elif args.demo:
        demo(create_app())
        print(f"Demo password for every demo account: {DEMO_PASSWORD}")
    elif args.admin:
        password = getpass.getpass("Password (8 or more characters): ")
        if len(password) < 8:
            sys.exit("Too short.")
        with create_app().Session() as db:
            add(db, "Admin", args.admin.lower(), "admin", password)
            db.commit()
    else:
        parser.print_help()
