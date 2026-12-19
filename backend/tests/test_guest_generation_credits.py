"""The displayed guest allowance must match both durable creation limits."""
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.models import GenerationCredits, GuestAccount
from app.services.guest_access import release_guest_companion


@pytest.mark.parametrize("used,credits,expected", [(0, 5, 2), (1, 4, 1), (2, 3, 0), (0, 1, 1), (0, 0, 0)])
def test_guest_shows_smaller_remaining_limit(anon, monkeypatch, used, credits, expected):
    monkeypatch.setattr(get_settings(), "generation_quota_enabled", True)
    auth = anon.post("/api/v1/auth/guest").json()
    owner = auth["user"]["id"]
    with SessionLocal() as db:
        db.get(GuestAccount, owner).companions = used
        db.add(GenerationCredits(owner_id=owner, available=credits))
        db.commit()
    guest = TestClient(anon.app, headers={"Authorization": f"Bearer {auth['token']}"})
    assert guest.get("/api/v1/characters/generation-credits").json() == {
        "enabled": True, "available": expected, "scope": "guest", "limit": 2,
    }


def test_guest_cap_still_applies_when_common_credit_quota_is_disabled(anon, monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_quota_enabled", False)
    auth = anon.post("/api/v1/auth/guest").json()
    guest = TestClient(anon.app, headers={"Authorization": f"Bearer {auth['token']}"})
    assert guest.get("/api/v1/characters/generation-credits").json()["available"] == 2
    with SessionLocal() as db:
        db.get(GuestAccount, auth["user"]["id"]).companions = 2
        db.commit()
    assert guest.get("/api/v1/characters/generation-credits").json()["available"] == 0
    with SessionLocal() as db:
        release_guest_companion(db, auth["user"]["id"])
        db.commit()
    assert guest.get("/api/v1/characters/generation-credits").json()["available"] == 1


def test_invite_account_credit_contract_is_unchanged(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_quota_enabled", True)
    assert client.get("/api/v1/characters/generation-credits").json() == {"enabled": True, "available": 5}
    monkeypatch.setattr(get_settings(), "generation_quota_enabled", False)
    assert client.get("/api/v1/characters/generation-credits").json() == {"enabled": False, "available": None}
