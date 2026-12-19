"""Private, opt-in story management. No external model or delivery calls."""
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.core.database import SessionLocal
from app.models.models import ObjectStory
from app.services.model_client import ModelClient
from tests.test_chat_api import _create_character
from tests.test_teams import create, invite, join, other  # noqa: F401
from tests.test_wall import publish, shareable  # noqa: F401


def write(client, path, state, content, **kwargs):
    return client.put(path, json={"content": content, "expected_revision": state["revision"]}, **kwargs)


def remove(client, path, state, **kwargs):
    return client.delete(path, params={"expected_revision": state["revision"]}, **kwargs)


def test_opt_in_and_independent_lifecycle(client, ready_character_id, monkeypatch, parse_sse):
    url = f"/api/v1/characters/{ready_character_id}"
    path = url + "/object-story"
    empty = client.get(path)
    assert "no-store" in empty.headers["cache-control"]
    assert empty.json()["content"] is None
    with SessionLocal() as db:
        assert db.get(ObjectStory, ready_character_id) is None
    profile = client.get(url).json()
    memory = client.post(url + "/memories", json={"content": "喜欢喝茶"}).json()
    first = write(client, path, empty.json(), "  毕业时姐姐送的水杯。  ").json()
    assert first["content"] == "毕业时姐姐送的水杯。"
    assert client.get(path).json() == first
    revised = write(client, path, first, "毕业时同学送的水杯。").json()
    assert revised["revision"] != first["revision"]
    assert write(client, path, first, "旧窗口覆盖").status_code == 409
    assert remove(client, path, first).status_code == 409
    assert client.get(path).json() == revised
    assert client.get(url).json() == profile
    assert client.get(url + "/memories").json() == [memory]
    captured = []
    def reply(self, messages):
        captured.extend(messages)
        yield "想聊聊吗？"
    monkeypatch.setattr(ModelClient, "chat_stream", reply)
    assert parse_sse(client.post(url + "/chat", json={"message": "今天天气怎么样？"}).text)[-1][0] == "done"
    assert "喜欢喝茶" in str(captured)
    assert "姐姐" not in str(captured) and "同学" not in str(captured)
    assert client.delete(url + "/messages").status_code == 204
    assert client.get(path).json() == revised
    assert remove(client, path, revised).json()["content"] is None
    assert client.get(path).json()["content"] is None
    assert client.get(url + "/memories").json() == [memory]
    latest = write(client, path, client.get(path).json(), "重新填写").json()
    assert remove(client, path, revised).status_code == 409
    assert client.get(path).json() == latest
    assert client.delete(url).status_code == 204
    assert client.get(path).status_code == 404
    with SessionLocal() as db:
        assert db.get(ObjectStory, ready_character_id) is None


def test_single_story_and_unicode_boundaries(client, ready_character_id):
    path = f"/api/v1/characters/{ready_character_id}/object-story"
    empty = client.get(path).json()
    for invalid in ("", " \n\u3000", "🌱" * 1001):
        assert write(client, path, empty, invalid).status_code == 400
    assert client.put(path, json={"content": "越过核对"}).status_code == 422
    assert client.delete(path).status_code == 422
    assert client.get(path).json() == empty
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda s: write(client, path, empty, s), ("一个故事", "另一个故事")))
    assert sorted(r.status_code for r in responses) == [200, 409]
    state = client.get(path).json()
    assert state["content"] in {"一个故事", "另一个故事"}
    assert write(client, path, state, "  " + "🌱" * 1000 + " ").json()["content"] == "🌱" * 1000
    with SessionLocal() as db:
        assert db.query(ObjectStory).filter_by(character_id=ready_character_id).count() == 1


def test_only_owner_can_read_and_public_surfaces_exclude_story(client, anon, other, shareable, png_header, parse_sse):
    root = "/api/v1/characters"
    path = f"{root}/{shareable}/object-story"
    secret = "私人物品来历样例"
    state = write(client, path, client.get(path).json(), secret).json()
    assert state["content"] == secret
    assert anon.get(path).status_code == 401
    assert client.get(path, headers=other).status_code == 404
    assert write(client, path, state, "改写", headers=other).status_code == 404
    assert remove(client, path, state, headers=other).status_code == 404
    second = _create_character(client, png_header, parse_sse)
    assert client.get(f"{root}/{second}/object-story").json()["content"] is None
    assert secret not in client.get(root).text
    publish(client, shareable)
    works = anon.get("/api/v1/themes/fruit/works").json()
    assert works["total"] == 1 and secret not in str(works)
    team, _ = create(client)
    join(client, invite(client, team["id"]), other)
    team_path = f"/api/v1/teams/{team['id']}"
    assert client.put(f"{team_path}/submissions/{shareable}").status_code == 200
    shared = client.get(team_path, headers=other).json()
    assert len(shared["submissions"]) == 1 and secret not in str(shared)
    assert client.get(path).json() == state
