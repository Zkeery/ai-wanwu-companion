"""Offline checks for the same-account household. No chat or image requests."""
import pytest

from app.core.database import SessionLocal
from app.living.gatherings import visits
from app.models.models import Character, Memory, Message, ObjectStory
from tests.auth_helpers import TEST_USER_ID
from tests.test_guest_access import _guest, _client, _ready_character

SPACES = "/api/v1/living/spaces"


def member(client, sid, label, move=True):
    cid = _ready_character(TEST_USER_ID)
    with SessionLocal() as db:
        ch = db.get(Character, cid)
        ch.object.label = label
        ch.name = "水杯" if "灯" in label else "台灯"
        ch.persona = "不能作为台词的私有信息"
        db.commit()
    assert client.post(f"{SPACES}/{sid}/members", json={"companion_id": str(cid)}).status_code == 201
    if move:
        enter(client, sid, cid)
    return cid


def enter(client, sid, cid):
    assert client.put(f"/api/v1/characters/{cid}/location", json={"space_id": sid}).status_code == 200


@pytest.fixture
def home(client):
    sid = client.post(SPACES, json={"scene_type": "home", "mode": "shared"}).json()["id"]
    return sid, f"{SPACES}/{sid}/desk-pair"


def test_only_actual_residents_no_writes(client, home):
    sid, path = home
    assert client.get(path).json() is None
    member(client, sid, "书本")
    lamp = member(client, sid, "黄色台灯")
    assert client.get(path).json() is None
    cup = member(client, sid, "白色马克杯", move=False)
    assert client.get(path).json() is None
    enter(client, sid, cup)
    member(client, sid, "水杯")
    before = client.get(f"{SPACES}/{sid}").json()["revision"]
    response = client.get(path)
    assert "no-store" in response.headers["cache-control"]
    pair = response.json()
    assert set(pair) == {"lamp_id", "cup_id", "version"}
    assert (pair["lamp_id"], pair["cup_id"]) == (lamp, cup)
    assert client.get(path).json() == pair
    assert client.get(f"{SPACES}/{sid}").json()["revision"] == before
    with SessionLocal() as db:
        for table in (Message, Memory, ObjectStory):
            assert db.query(table).count() == 0
    assert client.delete(f"{SPACES}/{sid}/members/{lamp}").status_code == 204
    assert client.get(path).json() is None
    assert client.post(f"{SPACES}/{sid}/members", json={"companion_id": str(lamp)}).status_code == 201
    enter(client, sid, lamp)
    assert client.get(path).json()["version"] != pair["version"]


def test_scope(client, anon, home):
    sid, path = home
    lamp = member(client, sid, "书桌灯")
    cup = member(client, sid, "杯子")
    assert anon.get(path).status_code == 401
    token, _ = _guest(anon)
    assert _client(anon.app, token).get(path).status_code == 404
    for scene, mode in [("home", "private"), ("forest", "shared"), ("desert", "shared")]:
        body = {"mode": mode, "scene_type": scene}
        if mode == "private":
            body["companion_id"] = str(cup)
        other = client.post(SPACES, json=body).json()["id"]
        assert client.get(f"{SPACES}/{other}/desk-pair").status_code == 409
    with SessionLocal() as db:
        ch = db.get(Character, lamp)
        ch.status = "failed"
        db.commit()
        assert client.get(path).json() is None
        ch.status = "ready"
        ch.object.label = "书桌"
        db.commit()
        assert client.get(path).json() is None
        ch.object.label = "台灯"
        db.execute(visits.insert().values(character_id=lamp, owner_id=TEST_USER_ID, group_id="away"))
        db.commit()
        assert client.get(path).json() is None
