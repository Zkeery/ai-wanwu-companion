from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import text

from app.core.database import SessionLocal, engine
from app.living import desk_tidy
from app.living.gatherings import visits
from app.models.models import Character, Memory, Message
from tests.auth_helpers import TEST_USER_ID, TEST_TOKEN
from tests.test_desk_pair import SPACES, member
from tests.test_guest_access import _client, _guest


def partner(cid):
    with SessionLocal() as db:
        return {"id": cid, "created_at": db.get(Character, cid).created_at.isoformat()}


@pytest.fixture
def desk(client):
    sid = client.post(SPACES, json={"scene_type": "home", "mode": "shared"}).json()["id"]
    return sid, f"{SPACES}/{sid}/desk-tidy", partner(member(client, sid, "台灯"))


def save(client, path, action, revision, person=None, status=200):
    response = client.post(path, json={"action": action, "expected_revision": revision, "partner": person})
    assert response.status_code == status, response.text
    return response.json()


def test_resume_once_and_replay(client, desk):
    sid, path, lamp = desk
    space = client.get(f"{SPACES}/{sid}").json()
    start = client.get(path)
    assert "no-store" in start.headers["cache-control"]
    assert start.json() == dict(step=0, revision=0, partner=None, records=[], more=False)
    save(client, path, "book", 0, lamp, 409)
    halfway = save(client, path, "paper", 0, lamp)
    assert halfway["step"] == 1 and halfway["records"] == []
    engine.dispose()
    assert client.get(path).json() == halfway
    save(client, path, "paper", 0, lamp, 409)
    save(client, path, "paper", 1, lamp, 409)
    save(client, path, "book", 1, partner(member(client, sid, "杯子")), 409)

    def finish(_):
        return _client(client.app, TEST_TOKEN).post(path, json={
            "action": "book", "expected_revision": 1, "partner": lamp}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(finish, range(2))) == [200, 409]
    save(client, path, "book", 1, lamp, 409)
    engine.dispose()
    done = client.get(path).json()
    assert done["step"] == 2 and len(done["records"]) == 1
    record = done["records"][0]
    assert record["revision"] == 2 and record["partner"] == lamp and record["completed_at"] > 0
    assert "私有信息" not in str(done)
    assert client.get(f"{SPACES}/{sid}").json()["revision"] == space["revision"]
    assert save(client, path, "restart", 2)["records"] == [record]
    save(client, path, "paper", 3, lamp)
    reset = save(client, path, "abandon", 4)
    assert reset["step"] == 0 and reset["partner"] is None and reset["records"] == [record]
    save(client, path, "book", 4, lamp, 409)
    with SessionLocal() as db:
        assert not db.query(Message).count() and not db.query(Memory).count()


def test_scope_and_departure(client, anon, desk):
    sid, path, lamp = desk
    assert anon.get(path).status_code == 401
    other = _client(anon.app, _guest(anon)[0])
    assert other.get(path).status_code == 404
    save(other, path, "paper", 0, lamp, 404)
    for scene, mode in [("home", "private"), ("forest", "shared"), ("desert", "shared")]:
        body = {"mode": mode, "scene_type": scene}
        if mode == "private":
            body["companion_id"] = str(lamp["id"])
        wrong = client.post(SPACES, json=body).json()["id"]
        assert client.get(f"{SPACES}/{wrong}/desk-tidy").status_code == 409
        save(client, f"{SPACES}/{wrong}/desk-tidy", "paper", 0, lamp, 409)
    save(client, path, "paper", 0, {**lamp, "created_at": "2001-01-01T00:00:00"}, 409)
    save(client, path, "paper", 0, lamp)
    with SessionLocal() as db:
        db.execute(visits.insert().values(character_id=lamp["id"], owner_id=TEST_USER_ID, group_id="away"))
        db.commit()
    save(client, path, "book", 1, lamp, 409)
    assert client.get(path).json()["step"] == 1
    assert save(client, path, "abandon", 1)["records"] == []


def test_failed_record_rolls_back(client, desk):
    _, path, lamp = desk
    halfway = save(client, path, "paper", 0, lamp)
    with engine.begin() as conn:
        conn.execute(text("""CREATE TRIGGER fail_record BEFORE INSERT ON living_desk_completions
                            BEGIN SELECT RAISE(ABORT, 'failure'); END"""))
    save(client, path, "book", 1, lamp, 503)
    assert client.get(path).json() == halfway
    with engine.begin() as conn:
        conn.execute(text("DROP TRIGGER fail_record"))
    assert len(save(client, path, "book", 1, lamp)["records"]) == 1


def test_history_cursor_and_cascade(client, desk, monkeypatch):
    sid, path, lamp = desk
    monkeypatch.setattr(desk_tidy, "PAGE_SIZE", 1)
    for rev in (0, 3):
        save(client, path, "paper", rev, lamp)
        save(client, path, "book", rev + 1, lamp)
        save(client, path, "restart", rev + 2)
    page = client.get(path).json()
    assert page["more"] and page["records"][0]["revision"] == 5
    older = client.get(path + "?before=5").json()
    assert not older["more"] and older["records"][0]["revision"] == 2
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM living_spaces WHERE id=:sid"), {"sid": sid})
        for table in (desk_tidy.progress, desk_tidy.journal):
            assert not conn.execute(table.select()).first()
