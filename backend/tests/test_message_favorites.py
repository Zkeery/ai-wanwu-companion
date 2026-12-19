"""HTTP contracts for private chat stars. All providers are offline."""
from uuid import uuid4

import pytest

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.models import Message, MessageMark
from app.scene_agent import chat as agent
from tests.test_chat_api import _create_character
from tests.test_guest_access import _guest, _client
from tests.test_living_api import _private
from tests.test_scene_agent_runtime import Scripted


def change(client, url, message, starred=True):
    return client.put(f"{url}/messages/{message['id']}/favorite",
                      json={"created_at": message["created_at"], "starred": starred})


@pytest.mark.parametrize("enabled", [False, True])
def test_original_home_and_persisted_user_ref(client, ready_character_id, parse_sse, monkeypatch, enabled):
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", enabled)
    monkeypatch.setattr(agent, "ProviderAdapter", lambda: Scripted({"type": "finish", "reply": "好呀"}))
    cid = ready_character_id
    url = f"/api/v1/characters/{cid}"
    home = _private(client, cid).json()["id"]
    assert client.put(url + "/location", json={"space_id": home}).status_code == 200
    body = {"message": "今天读书", "request_id": str(uuid4())}
    event, done = parse_sse(client.post(url + "/chat", json=body).text)[-1]
    assert event == "done", done
    original = client.get(url + "/messages").json()
    assert done["user_ref"] == {k: original[0][k] for k in ("id", "created_at")}
    assert original[1] == done["message"]
    other = _private(client, cid, "forest").json()["id"]
    assert client.put(url + "/location", json={"space_id": other}).status_code == 200
    for msg in original:
        saved = change(client, url, msg).json()
        assert saved["favorite"]["space_id"] == home
        assert saved["favorite"]["scene_type"] == "home"
        assert change(client, url, msg).json() == saved
    with SessionLocal() as db:
        db.add_all(Message(character_id=cid, role="user", content=str(i)) for i in range(21))
        db.commit()
    history = client.get(url + "/messages").json()
    assert len(history) == 23 and [x["role"] for x in history if "favorite" in x] == ["user", "assistant"]
    for _ in range(2):
        assert change(client, url, original[0], False).json() == original[0]
    assert change(client, url, original[0]).json()["favorite"]["space_id"] == home
    assert client.delete(url + "/messages").status_code == 204
    assert client.get(url + "/messages").json() == []
    assert change(client, url, original[0]).status_code == 404
    with SessionLocal() as db:
        assert db.get(MessageMark, original[1]["id"]) is None


def test_legacy_message_is_private_without_guessing_a_home(client, anon, ready_character_id):
    cid = ready_character_id
    url = f"/api/v1/characters/{cid}"
    with SessionLocal() as db:
        db.add(Message(character_id=cid, role="assistant", content="旧消息"))
        db.commit()
    msg, = client.get(url + "/messages").json()
    home = _private(client, cid).json()["id"]
    client.put(url + "/location", json={"space_id": home})
    saved = change(client, url, msg).json()
    assert saved["favorite"]["starred_at"] and not saved["favorite"].get("space_id")
    foreign = _client(anon.app, _guest(anon)[0])
    assert foreign.get(url + "/messages").status_code == 404
    assert change(foreign, url, msg, False).status_code == 404
    assert change(client, url, {**msg, "created_at": "2020-01-01T00:00:00"}, False).status_code == 404
    assert client.get(url + "/messages").json() == [saved]
    assert client.delete(url).status_code == 204
    with SessionLocal() as db:
        assert db.get(MessageMark, msg["id"]) is None
    assert change(client, url, msg).status_code == 404


@pytest.mark.parametrize("destination", ["unassigned", "shared", "group"])
def test_private_stars_do_not_cross_companions_or_bind_shared_locations(
        client, ready_character_id, png_header, parse_sse, monkeypatch, destination):
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", False)
    cid = ready_character_id
    root = "/api/v1/characters"
    url = f"{root}/{cid}"
    other = f"{root}/{_create_character(client, png_header, parse_sse)}"
    if destination == "shared":
        spaces = "/api/v1/living/spaces"
        sid = client.post(spaces, json={"scene_type": "desert", "mode": "shared"}).json()["id"]
        assert client.post(f"{spaces}/{sid}/members", json={"companion_id": str(cid)}).status_code == 201
        assert client.put(url + "/location", json={"space_id": sid}).status_code == 200
    if destination == "group":
        home = _private(client, cid).json()["id"]
        client.put(url + "/location", json={"space_id": home})
        group = client.post("/api/v1/gatherings", json={"request_id": str(uuid4()),
            "title": "一起生活", "display_name": "主人", "scene_type": "home"}).json()
        visit = client.post(f"/api/v1/gatherings/{group['id']}/commands", json={
            "request_id": str(uuid4()), "expected_revision": group["revision"],
            "command": {"action": "visit", "character_id": cid}})
        assert visit.status_code == 200
    done = parse_sse(client.post(url + "/chat", json={"message": "我的私聊"}).text)[-1]
    assert done[0] == "done"
    msg = done[1]["message"]
    assert change(client, other, msg).status_code == 404
    saved = change(client, url, msg).json()
    assert set(saved["favorite"]) == {"starred_at"}
    assert client.get(other + "/messages").json() == []
    assert change(client, other, msg, False).status_code == 404
    assert client.get(url + "/messages").json()[-1] == saved
