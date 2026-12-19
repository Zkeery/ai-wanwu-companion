import json
from uuid import uuid4

import pytest

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.models import Message, GuestAccount
from app.services.model_client import ModelClient
from tests.test_chat_api import _create_character
from tests.test_guest_access import _client, _guest, _object_for
from tests.test_living_api import _private
from tests.test_message_favorites import change


def setup_home(client, cid):
    url = f"/api/v1/characters/{cid}"
    home = _private(client, cid).json()["id"]
    assert client.put(url + "/location", json={"space_id": home}).status_code == 200
    return url, home


def start(client, url, home, parse_sse, text="种一棵树"):
    assert parse_sse(client.post(url + "/chat", json={"message": text}).text)[-1][0] == "done"
    original = client.get(url + "/messages").json()[-2]
    line = change(client, url, original).json()
    ref = {"message_id": line["id"], "starred_at": line["favorite"]["starred_at"], "space_id": home}
    return line, {"message": "后来我试过了", "request_id": str(uuid4()), "quote": ref}


@pytest.mark.parametrize("agent", [True, False])
def test_old_quote_separate_and_no_scene_action(client, ready_character_id, monkeypatch, parse_sse, agent):
    cid = ready_character_id
    url, home = setup_home(client, cid)
    line, body = start(client, url, home, parse_sse)
    with SessionLocal() as db:
        db.add_all(Message(character_id=cid, role="user", content=str(i)) for i in range(25))
        db.commit()
    assert client.get(url + "/scene-favorite", params={"space_id": home}).json() == line
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", agent)
    monkeypatch.setattr(get_settings(), "decisions_routing_mode", "active")
    calls = []
    def stream(self, messages):
        calls.append(messages)
        yield "你想再试一回吗？"
    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    event, result = parse_sse(client.post(url + "/chat", json=body).text)[-1]
    assert event == "done" and not result["action"] and not result["proposal"]
    assert calls[0][-1] == {"role": "user", "content": body["message"]}
    assert json.loads(calls[0][-2]["content"]) == {"quoted_message": {"speaker": "user", "text": "种一棵树"}}
    assert parse_sse(client.post(url + "/chat", json=body).text)[-1][1] == result
    assert client.post(url + "/chat", json={**body, "message": "改写"}).status_code == 409
    assert client.get(url + "/chat/requests/" + body["request_id"]).json()["status"] == "completed"
    messages = client.get(url + "/messages").json()
    assert len(calls) == 1 and len(messages) == 29 and messages[-2]["content"] == body["message"]
    assert client.delete(url + "/messages").status_code == 204
    assert client.post(url + "/chat", json=body).status_code == 409
    assert not client.get(url + "/messages").json()


def test_scope_latest_and_revocation(client, anon, ready_character_id, png_header, parse_sse):
    url, home = setup_home(client, ready_character_id)
    other, other_home = setup_home(client, _create_character(client, png_header, parse_sse))
    first, body = start(client, url, home, parse_sse, "把柠檬切薄一点")
    reply = client.get(url + "/messages").json()[-1]
    second = change(client, url, reply).json()
    def latest(path, sid):
        return client.get(path + "/scene-favorite", params={"space_id": sid}).json()
    assert latest(url, home) == second
    assert latest(url, other_home) is None and latest(other, home) is None
    assert client.post(other + "/chat", json=body).status_code == 409
    foreign = _client(anon.app, _guest(anon)[0])
    assert foreign.get(url + "/scene-favorite", params={"space_id": home}).status_code == 404
    assert foreign.post(url + "/chat", json=body).status_code == 404
    change(client, url, second, False)
    assert latest(url, home) == first
    forest = _private(client, ready_character_id, "forest").json()["id"]
    client.put(url + "/location", json={"space_id": forest})
    assert latest(url, home) is None and latest(url, forest) is None
    assert client.post(url + "/chat", json=body).status_code == 409
    del body["quote"]["space_id"]
    assert parse_sse(client.post(url + "/chat", json=body).text)[-1][0] == "done"
    body["request_id"] = str(uuid4())
    change(client, url, first, False)
    assert client.post(url + "/chat", json=body).status_code == 409
    change(client, url, first)
    assert client.post(url + "/chat", json=body).status_code == 409
    assert len(client.get(url + "/messages").json()) == 4


def test_guest_replay_does_not_charge_twice(anon, parse_sse):
    token, uid = _guest(anon)
    client = _client(anon.app, token)
    cid = parse_sse(client.post("/api/v1/characters", json={"object_id": _object_for(uid)}).text)[-1][1]["id"]
    url, home = setup_home(client, cid)
    _, body = start(client, url, home, parse_sse)
    for _ in range(2):
        assert parse_sse(client.post(url + "/chat", json=body).text)[-1][0] == "done"
    with SessionLocal() as db:
        assert db.get(GuestAccount, uid).messages == 2
