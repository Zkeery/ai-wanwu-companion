"""Official wire format through MockTransport; no sockets or paid inference."""
import json
import asyncio
import time

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.services.decisions_adapter import DecisionsAdapter, DecisionsError, ENDPOINT, MODEL, decode


def answer(choices, choice="chat", confidence=.99, probability=.99):
    other = (1 - probability) / (len(choices) - 1)
    return {"model": MODEL, "answers": [{"type": "choice", "name": "chat_intent", "choice": choice,
            "confidence": confidence, "probabilities": [{"value": value, "probability": probability if value == choice else other}
                                                        for value in choices]}]}


@pytest.fixture(autouse=True)
def no_real_http(monkeypatch):
    attempts = []
    def forbidden(*args, **kwargs):
        attempts.append(True)
        raise AssertionError("Real provider transport forbidden")
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", forbidden)
    async def async_forbidden(*args, **kwargs):
        return forbidden(*args, **kwargs)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", async_forbidden)
    yield
    assert attempts == []


def settings(**extra):
    return Settings(_env_file=None, decisions_routing_mode="active", decisions_api_key="isolated-test-only", **extra)


def adapter(handler, configured=None, **kwargs):
    def factory(**options):
        assert options["follow_redirects"] is False and options["trust_env"] is False
        return httpx.AsyncClient(transport=httpx.MockTransport(handler), **options)
    return DecisionsAdapter(settings_factory=lambda: configured or settings(), client_factory=factory, **kwargs)


def test_official_endpoint_bounded_input_and_independent_configuration():
    seen = []
    def provider(request):
        assert str(request.url) == ENDPOINT and request.method == "POST"
        assert request.headers["Authorization"] == "Bearer isolated-test-only"
        payload = json.loads(request.content); seen.append(payload)
        return httpx.Response(200, json=answer([item["value"] for item in payload["questions"][0]["choices"]]))
    history = [{"role": "system", "content": "private-personality"},
               *[{"role": "user" if n % 2 else "assistant", "content": str(n) + "x" * 2000} for n in range(12)],
               {"role": "tool", "content": "private-tool-output"}]
    result = adapter(provider).classify("今天好累", history, {"kind": "home", "elements": {"tree": 2}}, {"plant_tree": "种树"})
    assert result.intent == "chat"
    payload = seen[0]; evidence = payload["input"][0]["content"][0]["data"]
    assert payload["model"] == MODEL and len(payload["questions"]) == 1
    assert payload["questions"][0]["type"] == "choice"
    assert len(evidence["recent_messages"]) == 4
    assert [r["content"][0] for r in evidence["recent_messages"]] == ["8", "9", "1", "1"]
    assert all(len(r["content"]) <= 1000 for r in evidence["recent_messages"])
    assert "private-personality" not in json.dumps(payload) and "private-tool-output" not in json.dumps(payload)
    assert settings().chat_model == "qwen-plus" and settings().model_api_key == ""
    assert "isolated-test-only" not in repr(settings())


@pytest.mark.parametrize("kwargs", [{"decisions_routing_mode": "off", "decisions_api_key": "fake"},
                                   {"decisions_routing_mode": "active", "decisions_api_key": ""}])
def test_unconfigured_never_constructs_transport(kwargs):
    def forbidden(**options):
        pytest.fail("Transport must not be created")
    value = DecisionsAdapter(settings_factory=lambda: Settings(_env_file=None, **kwargs), client_factory=forbidden)
    with pytest.raises(DecisionsError, match="not_configured"):
        value.classify("你好", [], {"kind": "none"}, {})


@pytest.mark.parametrize("status", [301, 307, 400, 401, 403, 429, 500, 503])
def test_errors_and_redirects_are_single_attempt_without_sensitive_error(status):
    calls = []
    def provider(request):
        calls.append(request)
        return httpx.Response(status, headers={"Location": "https://example.invalid/never-follow"}, text="sensitive-provider-body")
    with pytest.raises(DecisionsError) as error:
        adapter(provider).classify("private-user-message", [], {"kind": "none"}, {})
    assert len(calls) == 1
    assert "sensitive" not in str(error.value) and "private-user" not in str(error.value)


def test_timeout_no_retry():
    calls = []
    def provider(request):
        calls.append(request)
        raise httpx.ReadTimeout("isolated timeout")
    with pytest.raises(DecisionsError):
        adapter(provider).classify("你好", [], {}, {})
    assert len(calls) == 1


def test_default_500ms_is_an_overall_cancellable_deadline():
    calls, cancelled = [], []
    async def provider(request):
        calls.append(True)
        try:
            await asyncio.sleep(2)
        finally:
            cancelled.append(True)
        return httpx.Response(200, json={})
    started = time.monotonic()
    with pytest.raises(DecisionsError):
        adapter(provider).classify("你好", [], {}, {})
    assert .45 <= time.monotonic() - started < 1.2
    assert calls == [True] and cancelled == [True]


def test_defaults_and_configurable_confidence():
    defaults = Settings(_env_file=None)
    assert defaults.decisions_routing_mode == 'off'
    assert defaults.decisions_timeout_seconds == .5 and defaults.decisions_min_confidence == .9
    value = answer(sorted(CHOICES), 'action:plant_tree', .85, .85)
    assert decode(json.dumps(value).encode(), CHOICES, '种棵树', .9).intent == 'clarify'
    assert decode(json.dumps(value).encode(), CHOICES, '种棵树', .8).intent == 'scene_action'


def test_response_size_and_wall_clock_bound():
    with pytest.raises(DecisionsError, match="response_limit"):
        adapter(lambda request: httpx.Response(200, content=b" " * 65537)).classify("你好", [], {}, {})
    ticks = iter([0, 4])
    with pytest.raises(DecisionsError, match="response_limit"):
        adapter(lambda request: httpx.Response(200, content=b"{}"), clock=lambda: next(ticks)).classify("你好", [], {}, {})


CHOICES = {"chat", "state_query", "clarify", "action:plant_tree", "action:quiet"}


@pytest.mark.parametrize("confidence,probability,expected", [(.90, .90, "scene_action"), (.8999, .99, "clarify"), (.99, .899, "clarify")])
def test_both_confidence_and_selected_probability_must_pass(confidence, probability, expected):
    value = answer(sorted(CHOICES), "action:plant_tree", confidence, probability)
    assert decode(json.dumps(value).encode(), CHOICES, "帮我种棵树", .9).intent == expected


@pytest.mark.parametrize("message", ["不要种树", "别种树了", "不想种树", "种树再放长椅", "种树，然后来点小雨"])
def test_veto_negative_and_multiple_actions_even_if_provider_is_confident(message):
    value = answer(sorted(CHOICES), "action:plant_tree")
    assert decode(json.dumps(value).encode(), CHOICES, message, .9).intent == "clarify"


def test_quiet_command_is_not_a_negative_tree_instruction():
    value = answer(sorted(CHOICES), "action:quiet")
    assert decode(json.dumps(value).encode(), CHOICES, "别吵了", .9).action == "quiet"


@pytest.mark.parametrize("corruption", ["refusal", "wrong_name", "wrong_model", "unknown_choice", "bool_choice", "nan", "bool_confidence", "duplicate_probability", "missing_probability", "bad_sum", "extra_answer", "missing_confidence"])
def test_malformed_or_refused_responses_are_not_actions(corruption):
    value = answer(sorted(CHOICES), "action:plant_tree")
    a = value["answers"][0]
    if corruption == "refusal": a["type"] = "refusal"
    elif corruption == "wrong_name": a["name"] = "unrelated"
    elif corruption == "wrong_model": value["model"] = "unrelated-model"
    elif corruption == "unknown_choice": a["choice"] = "delete_account"
    elif corruption == "bool_choice": a["choice"] = True
    elif corruption == "nan": a["confidence"] = float('nan')
    elif corruption == "bool_confidence": a["confidence"] = True
    elif corruption == "duplicate_probability": a["probabilities"].append(a["probabilities"][0])
    elif corruption == "missing_probability": a["probabilities"].pop()
    elif corruption == "bad_sum":
        for item in a["probabilities"]: item["probability"] = 1
    elif corruption == "extra_answer": value["answers"].append(dict(a))
    else: del a["confidence"]
    with pytest.raises(DecisionsError):
        decode(json.dumps(value).encode(), CHOICES, "帮我种树", .9)


@pytest.mark.parametrize("key,value", [("decisions_timeout_seconds", 0), ("decisions_timeout_seconds", 11),
                                       ("decisions_timeout_seconds", float('nan')), ("decisions_min_confidence", -.01),
                                       ("decisions_min_confidence", 1.01), ("decisions_model", "other"), ("decisions_routing_mode", "invalid")])
def test_configuration_is_bounded(key, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{key: value})
