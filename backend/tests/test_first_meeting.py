"""First meeting contracts with real HTTP and isolated, offline providers."""
from uuid import uuid4

import pytest

from app.core.config import get_settings
from app.scene_agent import chat as agent
from app.services.first_meeting import first_question, short_replies
from app.services.model_client import ModelClient
from app.services.daily_model_quota import guest_models
from tests.test_guest_access import _client, _guest, _object_for
from tests.test_scene_agent_runtime import Scripted


@pytest.mark.parametrize("label,features,word,answers", [
    ("台灯", "", "光", ["书", "画纸"]),
    ("台灯", "整体为浅蓝色", "浅蓝色", ["书", "画纸"]),
    ("保温杯", "背景红色，有一盏灯", "热的", ["热的", "冰的"]),
    ("水杯", "", "冰的", ["热的", "冰的"]),
    ("小摆件", "绿色", "绿色", ["颜色", "造型"]),
    ("收纳盒", "", "收纳盒", ["样子", "用处"]),
])
def test_grounded_question(label, features, word, answers):
    opening = first_question(label, features)
    assert word in opening and opening.endswith("？")
    assert short_replies(opening) == answers
    assert "红色" not in opening and "昨天" not in opening
    assert short_replies("你好，很高兴见到你。") == []


@pytest.mark.parametrize("scene_agent", [False, True])
@pytest.mark.parametrize("correction,answer", [({}, "热的"), ({"label": "台灯", "visual_features": ""}, "画纸")])
def test_first_turn_and_refresh(client, png_header, parse_sse, monkeypatch, scene_agent, correction, answer):
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", scene_agent)
    root = "/api/v1/characters"
    photo = client.post("/api/v1/photos", files={"file": ("cup.png", png_header, "image/png")}).json()
    oid = photo["objects"][0]["id"]
    events = parse_sse(client.post(root, json={"object_id": oid, **correction}).text)
    event, character = events[-1]
    assert event == "done" and answer in character["opening_replies"]
    opening = character["opening_line"]
    url = f"{root}/{character['id']}"
    for _ in range(2):
        assert client.get(url).json() == character
        assert client.get(f"{root}/by-object/{oid}").json() == character
        assert client.get(root).json() == [character]
        assert client.get(url + "/messages").json() == []

    calls = []
    adapter = Scripted(*[{"type": "finish", "reply": reply} for reply in ("接着聊", "好呀")])
    monkeypatch.setattr(agent, "ProviderAdapter", lambda: adapter)

    def stream(self, messages):
        calls.append(messages)
        yield "接着聊"

    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    for index, text in enumerate((answer, "换个话题")):
        data = {"message": text, "request_id": str(uuid4())}
        events = parse_sse(client.post(url + "/chat", json=data).text)
        assert events[-1][0] == "done", events[-1]
        if scene_agent:
            history = adapter.calls[index][0]
            assert (opening in str(history)) is (index == 0)
        else:
            assert calls[index][-1] == {"role": "user", "content": text}
            if not index:
                assert calls[index][-2] == {"role": "assistant", "content": opening}
            else:
                assert opening not in str(calls[index])
        for _ in range(2):
            client.get(url)
            history = client.get(url + "/messages").json()
            assert [m["role"] for m in history] == ["user", "assistant"] * (index + 1)
            assert history[-2]["content"] == text
            assert all(m["content"] != opening for m in history)
        assert len(adapter.calls if scene_agent else calls) == index + 1


def test_guest_first_turn_keeps_quota_context_through_stream_end(anon, parse_sse, monkeypatch):
    token, uid = _guest(anon)
    guest = _client(anon.app, token)
    root = "/api/v1/characters"
    response = guest.post(root, json={"object_id": _object_for(uid)})
    character = parse_sse(response.text)[-1][1]
    url = f"{root}/{character['id']}"
    seen = []

    def stream(self, messages):
        for part in ("想喝", "热茶吗？"):
            seen.append(guest_models.get())
            yield part

    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    result = guest.post(url + "/chat", json={"message": "热的"})
    assert parse_sse(result.text)[-1][0] == "done"
    assert seen == [True, True] and not guest_models.get()
    assert [m["content"] for m in guest.get(url + "/messages").json()] == ["热的", "想喝热茶吗？"]
