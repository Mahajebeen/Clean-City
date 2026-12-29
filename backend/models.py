from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, DateTime, Float, ForeignKey, Integer,
                        LargeBinary, String, Text)
from sqlalchemy.orm import (DeclarativeBase, Mapped, mapped_column,
                            relationship)


def now():
    return datetime.now(timezone.utc)


def as_utc(value):
    """SQLite drops the time zone, PostgreSQL keeps it. Treat both as UTC."""
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def iso(value):
    return as_utc(value).isoformat() if value else None


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(160), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(12), default="resident")
    area: Mapped[str] = mapped_column(String(80), default="")

    def public(self):
        return {"id": self.id, "name": self.name, "email": self.email,
                "role": self.role, "area": self.area}


class Complaint(Base):
    __tablename__ = "complaints"
    id: Mapped[int] = mapped_column(primary_key=True)
    resident_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    worker_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    duplicate_of: Mapped[int | None] = mapped_column(ForeignKey("complaints.id"))

    category: Mapped[str] = mapped_column(String(30))
    suggested_category: Mapped[str | None] = mapped_column(String(30))
    suggested_by: Mapped[str | None] = mapped_column(String(12))  # ai | keywords
    department: Mapped[str] = mapped_column(String(80))
    priority: Mapped[str] = mapped_column(String(8))
    reasons: Mapped[list] = mapped_column(JSON, default=list)
    description: Mapped[str] = mapped_column(Text, default="")
    place: Mapped[str] = mapped_column(String(200), default="")
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    near_sensitive: Mapped[bool] = mapped_column(Boolean, default=False)
    large_pile: Mapped[bool] = mapped_column(Boolean, default=False)
    seconds_to_file: Mapped[int | None] = mapped_column(Integer)

    photo_before: Mapped[str] = mapped_column(String(80))
    photo_after: Mapped[str | None] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(12), default="submitted")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    resident: Mapped[User] = relationship(foreign_keys=[resident_id])
    worker: Mapped[User | None] = relationship(foreign_keys=[worker_id])
    events: Mapped[list["Event"]] = relationship(
        back_populates="complaint", order_by="Event.id",
        cascade="all, delete-orphan")

    @property
    def code(self):
        return f"CC-{1000 + self.id}"


class Event(Base):
    """One step in a complaint's life. `message` is what the app says aloud."""
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(primary_key=True)
    complaint_id: Mapped[int] = mapped_column(ForeignKey("complaints.id"))
    status: Mapped[str] = mapped_column(String(12))
    message: Mapped[str] = mapped_column(Text)
    seen: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    complaint: Mapped[Complaint] = relationship(back_populates="events")


class StoredFile(Base):
    """Photos and voice clips. Kept in the database because free hosts wipe their disk."""
    __tablename__ = "files"
    name: Mapped[str] = mapped_column(String(80), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)


class Pickup(Base):
    """A weekly garbage collection slot. weekday: 0 is Monday."""
    __tablename__ = "pickups"
    id: Mapped[int] = mapped_column(primary_key=True)
    area: Mapped[str] = mapped_column(String(80))
    weekday: Mapped[int] = mapped_column(Integer)
    time: Mapped[str] = mapped_column(String(5))
    waste: Mapped[str] = mapped_column(String(40))

    def public(self):
        return {"id": self.id, "area": self.area, "weekday": self.weekday,
                "time": self.time, "waste": self.waste}
