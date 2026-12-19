"""Exercise the isolated trial through real ASGI routes, with no provider network."""
import base64
import json
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.services import model_client
from scripts.biped_trial import TrialBudget, attach_guard, operation, scope, unavailable
from scripts.real_web_budget import install
from tests.test_real_web_budget import ENDPOINT, grant
from tests.test_concept_pipeline import CONCEPT


def test_manual_guard(tmp_path):
    budget = TrialBudget(tmp_path, ENDPOINT)
    assert unavailable(budget.status(), "photo")
    grant(tmp_path)
    assert operation("/api/v1/characters/2/recreations") is None
    assert operation("/api/v1/characters/2/chat") == "chat"
    with pytest.raises(ValueError):
        budget.claim("qwen3.8-flash")
    token = scope.set("chat")
    try:
        with pytest.raises(ValueError):
            budget.claim("wan2.6-t2i")
        for _ in range(4):
            budget.settle(budget.claim("qwen3.8-flash"), "succeeded", 200)
        assert unavailable(budget.status(), "create")
        assert unavailable(budget.status(), "chat")
        assert not unavailable(budget.status(), "photo")
    finally:
        scope.reset(token)
    assert budget.status()["requests"] == 4


@pytest.mark.parametrize("manual", [True, False])
def test_guarded_photo_yard_and_stream(client, tmp_path, monkeypatch, png_header, parse_sse, manual):
    budget = TrialBudget(tmp_path, ENDPOINT)
    grant(tmp_path)
    app = attach_guard(FastAPI(), True, budget)
    app.mount("/", client.app)
    browser = TestClient(app, headers={"origin": "http://yard37.localhost:3059",
                                      "authorization": client.headers["authorization"]})
    cfg = Settings(_env_file=None, model_api_key="offline-test", model_base_url=ENDPOINT,
                   image_base_url=ENDPOINT, image_model="wan2.6-t2i", vision_model="ling-3.0-flash-vl",
                   chat_model="qwen3.8-flash", model_max_retries=0, model_http_pool_enabled=False,
                   character_bundle_enabled=True, photo_persona_review_enabled=True, upload_dir=str(tmp_path))
    monkeypatch.setattr(model_client, "get_settings", lambda: cfg)
    monkeypatch.setattr("app.api.photos.get_settings", lambda: cfg)
    calls = []

    def respond(request):
        data = json.loads(request.content)
        calls.append((scope.get(), data["model"]))
        if data.get("stream"):
            class Body(httpx.SyncByteStream):
                def __iter__(self):
                    yield b'data: {"choices":[{"delta":{"content":"hello"}}]}\n\ndata: [DO'
                    yield b'NE]\n\n'
            return httpx.Response(200, stream=Body())
        if data["model"] == cfg.image_model:
            return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(png_header).decode()}]})
        facts = {"label": "杯子", "visual_features": "白色圆点"}
        if not manual:
            facts.update(character_name="不应沿用此名", character_persona=None, opening_line="不完整构思")
        content = [facts] if data["model"] == cfg.vision_model else CONCEPT
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(content)}}]})

    original = httpx.Client
    original_send = install(budget)
    # The synthetic browser must not be mistaken for a model transport.
    monkeypatch.setattr(browser, "send", original_send.__get__(browser))
    monkeypatch.setattr(model_client.httpx, "Client", lambda **kw: original(transport=httpx.MockTransport(respond), **kw))
    try:
        assert browser.get("/api/v1/yard-trial").json()["requests"] == 0
        assert browser.post("/api/v1/photos", headers={"origin": "https://outside.invalid"}).status_code == 403
        assert calls == []
        upload = dict(files={"file": ("new.png", png_header, "image/png")},
                      headers={"Idempotency-Key": str(uuid4())}, data={"choose_object": str(manual).lower()})
        photo = browser.post("/api/v1/photos", **upload)
        assert photo.status_code == 201
        assert photo.json().get("requires_review", False) is (not manual)
        assert browser.post("/api/v1/photos", **upload).json() == photo.json()
        assert calls == [("photo", cfg.vision_model)]
        assert not budget.status()["paused"]
        assert "不应沿用此名" not in photo.text
        obj = photo.json()["objects"][0]
        assert obj["label"] == "杯子" and obj["visual_features"] == "白色圆点"
        assert browser.get(f"/api/v1/photos/{photo.json()['id']}").json()["objects"][0] == obj
        assert browser.get("/api/v1/characters").json() == []
        assert len(calls) == 1
        events = parse_sse(browser.post("/api/v1/characters", json={"object_id": obj["id"]}).text)
        assert events[-1][0] == "done", events
        child = events[-1][1]
        assert child["name"] == CONCEPT["name"]
        assert child["biped"]["form"] == "cup"
        home = browser.post("/api/v1/living/spaces", json={"mode": "private", "scene_type": "home",
                                                          "companion_id": str(child["id"])}).json()
        url = f"/api/v1/characters/{child['id']}"
        assert browser.put(url + "/location", json={"space_id": home["id"]}).is_success
        overview = browser.get("/api/v1/characters/overview").json()[0]
        assert overview["character"]["biped"] == home["avatar3d"]["biped"]
        assert len(calls) == 3
        chat = parse_sse(browser.post(url + "/chat", json={"message": "你好"}).text)
        assert chat[-1][0] == "done", chat
        assert calls == [("photo", cfg.vision_model), ("create", cfg.chat_model),
                         ("create", cfg.image_model), ("chat", cfg.chat_model)]
        assert budget.status()["reserved_cny"] == 2.5072
        assert not budget.status()["paused"]
    finally:
        original.send = original_send
        browser.close()


def test_profile_review_keeps_object_validation_strict():
    from app.services.parsers import parse_recognize, ParseError
    facts = {"label": "香水瓶", "visual_features": "粉色玻璃，银色瓶盖", "category": "object"}
    data = {**facts, "character_name": "小瓶", "character_persona": ""}
    def read(item, *more):
        return parse_recognize(json.dumps([item, *more]), review_missing_persona=True)

    with pytest.raises(ParseError):
        parse_recognize(json.dumps([data]))
    for missing in ("", [], None, "  "):
        obj = read({**data, "character_persona": missing})[0]
        assert obj.requires_review and obj.concept is None
        assert obj.label == facts["label"] and obj.visual_features == facts["visual_features"]
    assert read({**facts, "concept": {**CONCEPT, "persona": None}})[0].requires_review
    assert read({**facts, "concept": CONCEPT}, data)[0].concept.persona == CONCEPT["persona"]
    for bad in ({"label": None, "name": "小瓶"}, {"visual_features": []},
                {"category": "invalid"}, {"character_persona": "完整性格但没有开场"}):
        with pytest.raises(ParseError):
            read({**data, **bad})
    with pytest.raises(ParseError):
        read(data, {"label": "另一个物品", "visual_features": 123})
