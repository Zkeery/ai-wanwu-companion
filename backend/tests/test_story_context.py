"""Check both wire inputs and committed answers, offline."""
from uuid import uuid4

import pytest

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.models import ObjectStory, StoryUse
from app.scene_agent import chat as agent
from app.services.model_client import ModelClient
from tests.auth_helpers import TEST_USER_ID
from tests.test_chat_api import _create_character
from tests.test_favorite_continuation import setup_home
from tests.test_message_favorites import change
from tests.test_object_story import write, remove
from tests.test_scene_agent_runtime import Scripted
from tests.test_voice import voice, wav  # noqa: F401


@pytest.fixture
def chat(client, ready_character_id, monkeypatch, parse_sse):
    url, home = setup_home(client, ready_character_id)
    path = url + "/object-story"
    calls = []

    def stream(self, messages):
        calls.append(messages)
        yield "是爷爷在巴黎买的" if "object_story" in str(messages) else "好呀"

    def send(message, **kwargs):
        body = {"message": message, "request_id": str(uuid4()), **kwargs}
        events = parse_sse(client.post(url + "/chat", json=body).text)
        assert events[-1][0] == "done", events
        result = events[-1][1]
        assert not result["proposal"]
        assert "".join(e["delta"] for k, e in events if k == "chunk") == result["message"]["content"]
        return result["message"]

    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    return url, home, path, calls, send


def test_topic_and_speaker_boundaries(client, chat, png_header, parse_sse):
    url, _, path, calls, send = chat
    assert "愿意" in send("你从哪里来？")["content"]
    assert not calls
    write(client, path, client.get(path).json(), "这只杯子是我毕业时姐姐送的。后来我带它去了杭州。")
    for question in ("不想聊毕业礼物", "别提姐姐送的礼物"):
        assert "换个话题" in send(question)["content"]
        assert not calls
    for question in ("天气怎么样", "给我讲个故事", "我的生日礼物呢", "喝点水吧",
                     "毕业论文怎么写？", "帮我挑毕业礼物"):
        assert send(question)["content"] == "好呀"
        assert "姐姐" not in str(calls[-1])
    assert "姐姐送给你的毕业礼物" in send("聊聊毕业礼物")["content"]
    assert "姐姐" in str(calls[-1]) and "杭州" not in str(calls[-1])
    assert "杭州" in send("然后呢？")["content"]
    assert "还不知道" in send("后来呢？")["content"]
    assert "杭州" in send("聊聊杭州")["content"]
    assert "巴黎" not in client.get(url + "/messages").text
    assert "是你姐姐送的" in send("你是谁送的？")["content"]
    assert "还不知道" in send("哪一年？")["content"]
    assert send("今天天气如何")["content"] == "好呀"
    assert send("然后呢")["content"] == "好呀"
    for call in calls[-2:]:
        assert "姐姐" not in str(call) and "杭州" not in str(call)
    other = _create_character(client, png_header, parse_sse)
    events = parse_sse(client.post(f"/api/v1/characters/{other}/chat", json={"message": "说说你的来历"}).text)
    assert "愿意" in events[-1][1]["message"]["content"]


@pytest.mark.parametrize("agent_enabled", [False, True])
def test_revision_and_favorites(client, chat, monkeypatch, agent_enabled):
    url, home, path, calls, send = chat
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", agent_enabled)
    adapter = Scripted({"type": "finish", "reply": "好呀"})
    monkeypatch.setattr(agent, "ProviderAdapter", lambda: adapter)
    state = write(client, path, client.get(path).json(), "这只杯子是我毕业时姐姐送的。").json()
    reply = send("你是姐姐送的吗？聊聊毕业礼物")
    line = change(client, url, reply).json()
    lookup = url + "/scene-favorite?space_id=" + home
    assert client.get(lookup).json()["id"] == line["id"]
    quote = {"message_id": line["id"], "starred_at": line["favorite"]["starred_at"], "space_id": home}
    assert "姐姐" in send("再聊聊", quote=quote)["content"]
    assert not adapter.calls
    revised = write(client, path, state, "这只杯子是我毕业时同学送的。").json()
    assert client.get(lookup).json() is None
    assert client.get(url + "/messages").json()[1]["favorite"]["can_continue"] is False
    assert client.post(url + "/chat", json={"message": "继续", "request_id": str(uuid4()), "quote": quote}).status_code == 409
    assert change(client, url, line, False).status_code == 200
    assert change(client, url, line).json()["favorite"]["can_continue"] is False
    assert "同学" in send("你是谁送的")["content"]
    assert "姐姐" not in str(calls[-1])
    line = change(client, url, client.get(url + "/messages").json()[-1]).json()
    assert remove(client, path, revised).status_code == 200
    assert client.get(lookup).json() is None
    assert "愿意" in send("还记得你的来历吗？")["content"]
    assert send("今天想喝水")["content"] == "好呀"
    prompt = str(adapter.calls if agent_enabled else calls[-1])
    assert "姐姐" not in prompt and "同学" not in prompt
    assert "姐姐" in client.get(url + "/messages").text
    assert client.delete(url + "/messages").status_code == 204
    with SessionLocal() as db:
        assert not db.query(StoryUse).count()


def test_story_does_not_reach_intent_router(client, chat, monkeypatch):
    _, _, path, _, send = chat
    routed = []
    monkeypatch.setattr(get_settings(), "decisions_routing_mode", "shadow")
    monkeypatch.setattr("app.api.chat.route_request", lambda **kwargs: routed.append(kwargs))
    state = write(client, path, client.get(path).json(), "毕业那天姐姐给我买了台灯。").json()
    send("特别想聊聊毕业那天")
    assert not routed
    remove(client, path, state)
    send("你好")
    assert len(routed) == 1
    assert "姐姐" not in str(routed) and "毕业" not in str(routed)


def test_replacing_story_never_replays_old_request(client, chat):
    url, _, path, calls, send = chat
    state = write(client, path, client.get(path).json(), "这只杯子不是我毕业时姐姐送的。").json()
    rid = str(uuid4())
    assert "不是" in send("你的来历", request_id=rid)["content"]
    write(client, path, state, "我在青岛买的。")
    response = client.post(url + "/chat", json={"message": "你的来历", "request_id": rid})
    assert response.status_code == 409 and "姐姐" not in response.text
    assert "青岛" in send("你是怎么来的？")["content"]
    assert "姐姐" not in str(calls[-1])
    assert send("今天想喝水")["content"] == "好呀"
    assert "开场白" not in str(calls[-1])


def test_inflight_deletion_no_early_chunk(client, chat, monkeypatch, parse_sse, ready_character_id):
    url, _, path, _, _ = chat
    write(client, path, client.get(path).json(), "我搬家时买的台灯。")

    def stream(self, messages):
        assert "搬家" in str(messages)
        yield "1"
        with SessionLocal() as db:
            db.delete(db.get(ObjectStory, ready_character_id))
            db.commit()

    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    events = parse_sse(client.post(url + "/chat", json={"message": "你的故事"}).text)
    assert [kind for kind, _ in events] == ["error"]
    assert events[0][1]["error"]["code"] == "story_changed"
    assert "搬家" not in client.get(url + "/messages").text


def test_offline_voice_and_text(client, voice, chat, ready_character_id, monkeypatch):
    url, _, path, calls, send = chat
    service, _ = voice
    state = write(client, path, client.get(path).json(), "搬家那天姐姐送了我这盏台灯。").json()
    captured = []

    def select_reply(messages):
        captured.append(messages)
        return "2"

    monkeypatch.setattr(ModelClient, "_mock_chat", staticmethod(select_reply))
    service.send(TEST_USER_ID, ready_character_id, str(uuid4()), "聊聊搬家", wav(), offline=True)
    assert "姐姐" in str(captured[-1])
    assert "我记得你写过" in client.get(url + "/messages").json()[-1]["content"]
    send("你从哪里来")
    remove(client, path, state)
    service.send(TEST_USER_ID, ready_character_id, str(uuid4()), "你好", wav(), offline=True)
    assert "姐姐" not in str(captured[-1])
    send("今天天气")
    assert "姐姐" not in str(calls[-1])
