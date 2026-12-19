"""One durable tabletop per owned household. Completed rounds are its private journal."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import (CheckConstraint, Column, DateTime, ForeignKey, Integer, String,
                        Table, cast, insert, select, update)

from app.living.rules import LivingError
from app.living.store import LivingStore, metadata
from app.models.models import Character, LivingMembership


progress = Table(
    "living_desk_progress", metadata,
    Column("space_id", String(36), ForeignKey("living_spaces.id", ondelete="CASCADE"), primary_key=True),
    Column("revision", Integer, nullable=False),
    Column("step", Integer, nullable=False),
    Column("partner_id", Integer),
    Column("partner_created", DateTime),
    CheckConstraint("revision > 0 AND step BETWEEN 0 AND 2"),
    CheckConstraint("(step = 0 AND partner_id IS NULL AND partner_created IS NULL) OR "
                    "(step > 0 AND partner_id IS NOT NULL AND partner_created IS NOT NULL)"),
)
journal = Table(
    "living_desk_completions", metadata,
    Column("space_id", String(36), ForeignKey("living_spaces.id", ondelete="CASCADE"), primary_key=True),
    Column("revision", Integer, primary_key=True),
    Column("partner_id", Integer, nullable=False),
    Column("partner_created", DateTime, nullable=False),
    Column("completed_at", Integer, nullable=False),
)
PAGE_SIZE = 10


class Partner(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: int = Field(strict=True, gt=0, le=9007199254740991)
    created_at: datetime


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["paper", "book", "abandon", "restart"]
    expected_revision: int = Field(strict=True, ge=0, le=9007199254740991)
    partner: Partner | None = None


def _current(conn, owner_id, space_id):
    space = LivingStore._row(conn, owner_id, space_id)
    if space["mode"] != "shared" or space["scene_type"] != "home":
        raise LivingError("invalid_action", "请在自己的家庭庭院同住空间整理书桌")
    return conn.execute(select(progress).where(progress.c.space_id == space_id)).mappings().first()


def _partner(row):
    if row and row["partner_id"] is not None:
        return Partner(id=row["partner_id"], created_at=row["partner_created"])
    return None


def read(conn, owner_id, space_id, before=None):
    row = _current(conn, owner_id, space_id)
    query = select(journal).where(journal.c.space_id == space_id)
    if before is not None:
        query = query.where(journal.c.revision < before)
    rows = conn.execute(query.order_by(journal.c.revision.desc()).limit(PAGE_SIZE + 1)).mappings().all()
    return {
        "step": row["step"] if row else 0,
        "revision": row["revision"] if row else 0,
        "partner": _partner(row),
        "records": [{"revision": r["revision"], "completed_at": r["completed_at"],
                     "partner": _partner(r)} for r in rows[:PAGE_SIZE]],
        "more": len(rows) > PAGE_SIZE,
    }


def _require_present(conn, owner_id, space_id, partner):
    from app.living.gatherings import visits

    found = conn.execute(
        select(Character.id).join(LivingMembership, LivingMembership.companion_id == cast(Character.id, String))
        .where(Character.owner_id == owner_id, Character.status == "ready",
               Character.id == partner.id, Character.created_at == partner.created_at,
               Character.current_space_id == space_id, LivingMembership.space_id == space_id,
               ~select(visits.c.character_id).where(visits.c.character_id == Character.id).exists())
    ).first()
    if not found:
        raise LivingError("invalid_action", "伙伴不在桌旁，请重新核对")


def apply(conn, owner_id, space_id, command: Command, now):
    # Caller holds BEGIN IMMEDIATE from before the version check until after the journal insert.
    row = _current(conn, owner_id, space_id)
    revision = row["revision"] if row else 0
    step = row["step"] if row else 0
    if command.expected_revision != revision:
        raise LivingError("conflict", "书桌进度有变化，请重新核对")
    required, target = {"paper": (0, 1), "book": (1, 2), "abandon": (1, 0), "restart": (2, 0)}[command.action]
    if step != required:
        raise LivingError("invalid_action", "请按当前书桌进度操作")
    partner = command.partner
    if target:
        if not partner or (step == 1 and partner != _partner(row)):
            raise LivingError("invalid_action", "请和原来的伙伴继续整理")
        _require_present(conn, owner_id, space_id, partner)
    elif partner is not None:
        raise LivingError("invalid_request", "重置书桌无需指定伙伴")

    identity = dict(partner_id=partner.id if partner else None,
                    partner_created=partner.created_at if partner else None)
    values = dict(step=target, revision=revision + 1, **identity)
    if row:
        conn.execute(update(progress).where(progress.c.space_id == space_id).values(**values))
    else:
        conn.execute(insert(progress).values(space_id=space_id, **values))
    if target == 2:
        conn.execute(insert(journal).values(space_id=space_id, revision=revision + 1,
                                            completed_at=now, **identity))
    return read(conn, owner_id, space_id)
