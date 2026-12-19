"""Both real chat entrypoints, isolated DB, mocked Decisions and reply transports."""
import json
import asyncio
import logging
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import update

from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.models.models import Character, ChatIntentDecision, Message, SceneProposal
from app.scene_agent import chat as agent_host
from app.services import intent_routing
from app.services.decisions_adapter import DecisionsAdapter
from app.services.model_client import ModelClient
from tests.auth_helpers import TEST_USER_ID
from tests.test_decisions_adapter import answer
from tests.test_scene_bridge import home, act


@pytest.fixture(autouse=True)
def no_real_transport(monkeypatch):
    calls = []
    def blocked(*args, **kwargs):
        calls.append(True)
        raise AssertionError("Real model transport forbidden")
    monkeypatch.setattr(httpx.HTTPTransport, 'handle_request', blocked)
    async def async_blocked(*args, **kwargs):
        return blocked(*args, **kwargs)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, 'handle_async_request', async_blocked)
    yield
    assert calls == []


@pytest.fixture(params=[False, True], ids=['ordinary', 'scene-agent'])
def routing(request, monkeypatch):
    config = get_settings()
    monkeypatch.setattr(config, 'scene_agent_enabled', request.param)
    monkeypatch.setattr(config, 'decisions_routing_mode', 'active')
    monkeypatch.setattr(config, 'decisions_api_key', 'isolated-test-only')
    state = {'choice': 'chat', 'confidence': .99, 'probability': .99, 'http': [], 'reply_inputs': [],
             'status': 200, 'reply_hook': None, 'provider_hook': None}
    async def provider(req):
        payload = json.loads(req.content); state['http'].append(payload)
        if state['provider_hook']: state['provider_hook']()
        if state.get('provider_delay'): await asyncio.sleep(state['provider_delay'])
        choices = [c['value'] for c in payload['questions'][0]['choices']]
        if state['status'] != 200:
            return httpx.Response(state['status'], text='isolated provider failure')
        return httpx.Response(200, json=answer(choices, state['choice'], state['confidence'], state['probability']))
    monkeypatch.setattr(intent_routing, 'DecisionsAdapter', lambda: DecisionsAdapter(
        client_factory=lambda **options: httpx.AsyncClient(transport=httpx.MockTransport(provider), **options)))
    def reply(self, messages):
        state['reply_inputs'].append(messages)
        if state['reply_hook']: state['reply_hook']()
        yield '本地预设陪伴回复'
    monkeypatch.setattr(ModelClient, 'chat_stream', reply)
    class Delegate:
        def decide(self, history, *, timeout_seconds):
            state['reply_inputs'].append(history)
            if state['reply_hook']: state['reply_hook']()
            if state.get('delegate_action'):
                if not any(r.get('name') == 'read_scene' for r in history):
                    return {'type': 'tool', 'name': 'read_scene', 'arguments': {}}
                return {'type': 'tool', 'name': 'propose_scene_action', 'arguments': {'action': state['delegate_action']}}
            return {'type': 'finish', 'reply': '本地预设陪伴回复'}
    monkeypatch.setattr(agent_host, 'ProviderAdapter', Delegate)
    state['agent'] = request.param
    return state


def send(client, cid, parse_sse, message='今天好累', key=None):
    response = client.post(f'/api/v1/characters/{cid}/chat', json={'message': message, 'request_id': key or str(uuid4())})
    assert response.status_code == 200, response.text
    events = parse_sse(response.text)
    assert events[-1][0] == 'done', events
    return events[-1][1]


def evidence(state):
    return state['http'][-1]['input'][0]['content'][0]['data']


def test_chat_still_uses_existing_reply_model_and_does_not_modify_scene(client, ready_character_id, parse_sse, routing):
    snap = home(client, ready_character_id)
    done = send(client, ready_character_id, parse_sse)
    assert done['message']['content'] == '本地预设陪伴回复' and done['proposal'] is None
    assert len(routing['http']) == 1 and len(routing['reply_inputs']) == 1
    assert client.get('/api/v1/living/spaces/' + snap['id']).json()['items'] == []
    assert evidence(routing)['message'] == '今天好累'


def test_state_query_reads_real_saved_tree_count_before_reply(client, ready_character_id, parse_sse, routing):
    snap = home(client, ready_character_id)
    act(client, snap, {'action': 'place', 'kind': 'tree', 'x': .05, 'y': .15})
    routing['choice'] = 'state_query'
    done = send(client, ready_character_id, parse_sse, '院子里有几棵树')
    assert evidence(routing)['residence']['elements']['tree'] == 1
    assert done['proposal'] is None
    if routing['agent']:
        tool_result = next(r['content'] for r in routing['reply_inputs'][0] if r.get('name') == 'read_scene')
        assert tool_result['elements']['tree'] == 1
    else:
        assert '真实住处事实' in routing['reply_inputs'][0][0]['content']
        assert '"tree": 1' in routing['reply_inputs'][0][0]['content']


@pytest.mark.parametrize('confirmation', ['confirm', 'reject'])
def test_natural_language_action_only_creates_bound_proposal(client, ready_character_id, parse_sse, routing, confirmation):
    snap = home(client, ready_character_id)
    routing['choice'] = 'action:plant_tree'
    done = send(client, ready_character_id, parse_sse, '想给这里添一片树荫')
    assert done['proposal']['action'] == 'plant_tree'
    assert not client.get('/api/v1/living/spaces/' + snap['id']).json()['items']
    url = f"/api/v1/characters/{ready_character_id}/scene/proposals/{done['proposal']['id']}/{confirmation}"
    assert client.post(url).status_code == 200
    assert len(client.get('/api/v1/living/spaces/' + snap['id']).json()['items']) == (1 if confirmation == 'confirm' else 0)
    assert client.post(url).status_code == 409


@pytest.mark.parametrize('scene_type', ['home', 'desert', 'forest'])
def test_choices_only_include_the_actual_scene_allowlist(client, ready_character_id, parse_sse, routing, scene_type):
    from app.services.scene_bridge import allowed_actions
    snap = home(client, ready_character_id, scene_type)
    assert client.put(f'/api/v1/characters/{ready_character_id}/location', json={'space_id': snap['id']}).status_code == 200
    routing['choice'] = 'clarify'
    done = send(client, ready_character_id, parse_sse, '这里能做什么')
    selected = {c['value'].removeprefix('action:') for c in routing['http'][0]['questions'][0]['choices'] if c['value'].startswith('action:')}
    assert selected == set(allowed_actions(scene_type))
    assert evidence(routing)['residence']['kind'] == scene_type and done['proposal'] is None


@pytest.mark.parametrize('confidence,probability', [(.899, .99), (.99, .899)])
def test_low_confidence_does_not_propose_even_for_an_exact_legacy_command(client, ready_character_id, parse_sse, routing, confidence, probability):
    home(client, ready_character_id)
    routing.update(choice='action:plant_tree', confidence=confidence, probability=probability)
    done = send(client, ready_character_id, parse_sse, '帮我种棵树')
    assert done['proposal'] is None
    if not routing['agent']:
        assert '本轮请求需要澄清' in routing['reply_inputs'][0][0]['content']
        assert '本轮仅提议操作' not in routing['reply_inputs'][0][0]['content']


@pytest.mark.parametrize('message', ['不要种树', '种树然后放一张长椅', '把刚才那个弄一下'])
def test_negated_multiple_or_unclear_requests_cannot_create_proposals(client, ready_character_id, parse_sse, routing, message):
    home(client, ready_character_id)
    routing['choice'] = 'action:plant_tree' if message != '把刚才那个弄一下' else 'clarify'
    assert send(client, ready_character_id, parse_sse, message)['proposal'] is None


def test_no_home_cannot_invent_private_action(client, ready_character_id, parse_sse, routing):
    routing['choice'] = 'clarify'
    assert send(client, ready_character_id, parse_sse, '帮我种树')['proposal'] is None
    assert evidence(routing)['allowed_actions'] == {} and evidence(routing)['residence']['kind'] == 'none'
    with SessionLocal() as db:
        assert db.get(Character, ready_character_id).current_space_id is None


def test_visiting_gathering_never_modifies_shared_or_private_home(client, ready_character_id, parse_sse, routing):
    from app.living.gatherings import GatheringStore
    from tests.test_gatherings import create, command
    store = GatheringStore(engine, lambda: 1_800_000_000)
    g = command(store, create(store), 'visit', character_id=ready_character_id)
    before = store.read(TEST_USER_ID, g['id'])
    routing['choice'] = 'clarify'
    assert send(client, ready_character_id, parse_sse, '帮我种树')['proposal'] is None
    assert evidence(routing)['allowed_actions'] == {} and evidence(routing)['residence']['kind'] == 'gathering'
    assert store.read(TEST_USER_ID, g['id']) == before


def test_gathering_state_query_does_not_invent_private_or_shared_item_counts(client, ready_character_id, parse_sse, routing):
    from app.living.gatherings import GatheringStore
    from tests.test_gatherings import create, command
    store = GatheringStore(engine, lambda: 1_800_000_000)
    g = command(store, create(store), 'visit', character_id=ready_character_id)
    before = store.read(TEST_USER_ID, g['id'])
    routing['choice'] = 'state_query'
    assert send(client, ready_character_id, parse_sse, '我现在在哪个院子，院子里几棵树')['proposal'] is None
    assert evidence(routing)['residence']['kind'] == 'gathering'
    assert '共同空间' in routing['reply_inputs'][0][0]['content']
    assert '未知' in routing['reply_inputs'][0][0]['content']
    assert store.read(TEST_USER_ID, g['id']) == before


@pytest.mark.parametrize('status', [401, 429, 500])
def test_provider_failures_fall_back_without_blocking_chat_or_retrying(client, ready_character_id, parse_sse, routing, status):
    home(client, ready_character_id)
    routing['status'] = status
    key = str(uuid4())
    done = send(client, ready_character_id, parse_sse, key=key)
    assert done['message']['content'] == '本地预设陪伴回复'
    send(client, ready_character_id, parse_sse, key=key)
    assert len(routing['http']) == 1
    with SessionLocal() as db:
        assert db.query(ChatIntentDecision).filter_by(request_id=key).one().status == 'fallback'


def test_disabled_is_existing_behavior_without_any_classification(client, ready_character_id, parse_sse, routing, monkeypatch):
    monkeypatch.setattr(get_settings(), 'decisions_routing_mode', 'off')
    send(client, ready_character_id, parse_sse)
    assert routing['http'] == []
    with SessionLocal() as db:
        assert db.query(ChatIntentDecision).count() == 0


def test_only_four_recent_messages_reach_decisions(client, ready_character_id, parse_sse, routing):
    with SessionLocal() as db:
        for n in range(12): db.add(Message(character_id=ready_character_id, role='user' if n % 2 else 'assistant', content=f'历史{n}'))
        db.commit()
    send(client, ready_character_id, parse_sse)
    assert [r['content'] for r in evidence(routing)['recent_messages']] == ['历史8', '历史9', '历史10', '历史11']


def test_replayed_request_reuses_classification_and_survives_new_adapter(client, ready_character_id, parse_sse, routing):
    home(client, ready_character_id)
    key = str(uuid4())
    first = send(client, ready_character_id, parse_sse, key=key)
    again = send(client, ready_character_id, parse_sse, key=key)
    assert len(routing['http']) == 1
    if routing['agent']:
        assert first == again and len(routing['reply_inputs']) == 1
    with SessionLocal() as db:
        assert db.query(ChatIntentDecision).filter_by(request_id=key).count() == 1


def test_change_of_scene_cannot_reuse_a_cached_action(client, ready_character_id, parse_sse, routing):
    home(client, ready_character_id)
    routing['choice'] = 'action:plant_tree'
    key = str(uuid4())
    first = send(client, ready_character_id, parse_sse, '想给这里添一片树荫', key)
    assert first['proposal'] is not None
    desert = home(client, ready_character_id, 'desert')
    assert client.put(f'/api/v1/characters/{ready_character_id}/location', json={'space_id': desert['id']}).status_code == 200
    again = send(client, ready_character_id, parse_sse, '想给这里添一片树荫', key)
    assert again['proposal'] is None and len(routing['http']) == 1


def test_scene_change_during_classification_cancels_proposal(client, ready_character_id, parse_sse, routing):
    home(client, ready_character_id)
    routing['choice'] = 'action:plant_tree'
    def move():
        with SessionLocal() as db:
            ch = db.get(Character, ready_character_id); ch.location_epoch += 1; db.commit()
    routing['provider_hook'] = move
    assert send(client, ready_character_id, parse_sse, '想给这里添一片树荫')['proposal'] is None


def test_auth_boundary_and_classification_cleanup(client, anon, ready_character_id, parse_sse, routing):
    url = f'/api/v1/characters/{ready_character_id}/chat'
    assert anon.post(url, json={'message': '你好'}).status_code == 401
    assert client.post('/api/v1/characters/999999/chat', json={'message': '你好'}).status_code == 404
    assert routing['http'] == []
    send(client, ready_character_id, parse_sse)
    with SessionLocal() as db:
        assert db.query(ChatIntentDecision).count() == 1
    assert client.delete(f'/api/v1/characters/{ready_character_id}/messages').status_code == 204
    with SessionLocal() as db:
        assert db.query(ChatIntentDecision).count() == 0 and db.query(SceneProposal).count() == 0


def test_pending_reservation_never_spends_a_second_call(client, ready_character_id, parse_sse, routing):
    home(client, ready_character_id)
    key = str(uuid4()); send(client, ready_character_id, parse_sse, key=key)
    with SessionLocal() as db:
        record = db.query(ChatIntentDecision).filter_by(request_id=key).one()
        record.status, record.result_json = 'pending', None; db.commit()
    if routing['agent']:
        # Completed chat replay never even reaches classification again.
        send(client, ready_character_id, parse_sse, key=key)
    else:
        send(client, ready_character_id, parse_sse, key=key)
    assert len(routing['http']) == 1


@pytest.mark.parametrize('message,opposite_choice', [('今天好累', 'action:plant_tree'),
                                                   ('帮我种棵树', 'chat'), ('院子里有几棵树', 'clarify')])
def test_shadow_is_identical_to_off_despite_opposite_classification(client, ready_character_id, parse_sse, routing, monkeypatch, caplog, message, opposite_choice):
    snap = home(client, ready_character_id)
    if routing['agent'] and message == '帮我种棵树': routing['delegate_action'] = 'plant_tree'
    config = get_settings()
    monkeypatch.setattr(config, 'decisions_routing_mode', 'off')
    def run():
        response = client.post(f'/api/v1/characters/{ready_character_id}/chat', json={'message': message, 'request_id': str(uuid4())})
        assert response.status_code == 200
        events = parse_sse(response.text)
        done = events[-1][1]
        return [event for event, _ in events], done['message']['content'], done['proposal']['action'] if done['proposal'] else None
    baseline = run()
    baseline_inputs = json.loads(json.dumps(routing['reply_inputs']))
    assert client.delete(f'/api/v1/characters/{ready_character_id}/messages').status_code == 204
    routing['reply_inputs'].clear()
    monkeypatch.setattr(config, 'decisions_routing_mode', 'shadow')
    routing['choice'] = opposite_choice
    caplog.set_level(logging.INFO, logger='app.services.intent_routing')
    shadow = run()
    assert shadow == baseline
    assert routing['reply_inputs'] == baseline_inputs
    assert len(routing['http']) == 1
    assert client.get('/api/v1/living/spaces/' + snap['id']).json()['items'] == []
    records = [r for r in caplog.records if getattr(r, 'routing_mode', None) == 'shadow']
    assert len(records) == 1
    record = records[0]
    assert record.classification_choice == opposite_choice and record.confidence == .99
    assert record.elapsed_ms >= 0
    expected = ('scene_agent' if routing['agent'] else 'ordinary') + (':scene_proposal' if message == '帮我种棵树' else ':chat')
    assert record.actual_flow == expected
    assert 'isolated-test-only' not in caplog.text and message not in caplog.text


def test_shadow_logs_low_confidence_without_changing_the_actual_proposal(client, ready_character_id, parse_sse, routing, monkeypatch, caplog):
    home(client, ready_character_id)
    monkeypatch.setattr(get_settings(), 'decisions_routing_mode', 'shadow')
    routing.update(choice='action:plant_tree', confidence=.72, probability=.72)
    if routing['agent']: routing['delegate_action'] = 'plant_tree'
    caplog.set_level(logging.INFO, logger='app.services.intent_routing')
    assert send(client, ready_character_id, parse_sse, '帮我种棵树')['proposal']['action'] == 'plant_tree'
    record = next(r for r in caplog.records if getattr(r, 'routing_mode', None) == 'shadow')
    assert record.classification == 'clarify' and record.classification_choice == 'action:plant_tree'
    assert record.confidence == .72 and record.selected_probability == .72
    assert record.actual_flow.endswith(':scene_proposal')


def test_shadow_failure_logs_fallback_and_keeps_existing_flow(client, ready_character_id, parse_sse, routing, monkeypatch, caplog):
    monkeypatch.setattr(get_settings(), 'decisions_routing_mode', 'shadow')
    routing['status'] = 429
    caplog.set_level(logging.INFO, logger='app.services.intent_routing')
    assert send(client, ready_character_id, parse_sse)['message']['content'] == '本地预设陪伴回复'
    record = next(r for r in caplog.records if getattr(r, 'routing_mode', None) == 'shadow')
    assert record.routing_status == 'fallback' and record.confidence is None
    assert record.actual_flow.endswith(':chat') and len(routing['http']) == 1


def test_configured_threshold_changes_active_decision_without_changing_code(client, ready_character_id, parse_sse, routing, monkeypatch):
    home(client, ready_character_id)
    monkeypatch.setattr(get_settings(), 'decisions_min_confidence', .8)
    routing.update(choice='action:plant_tree', confidence=.85, probability=.85)
    assert send(client, ready_character_id, parse_sse, '想给这里添一片树荫')['proposal']['action'] == 'plant_tree'


def test_another_owner_cannot_trigger_or_read_a_classification(client, ready_character_id, parse_sse, routing):
    from datetime import datetime, timedelta
    from app.models.models import Session, User
    from app.core.security import hash_token
    home(client, ready_character_id)
    key = str(uuid4()); send(client, ready_character_id, parse_sse, key=key)
    token = 'isolated-routing-other-owner'
    with SessionLocal() as db:
        owner = User(id=str(uuid4()), phone='13900000088'); db.add(owner); db.flush()
        db.add(Session(token_hash=hash_token(token), user_id=owner.id, expires_at=datetime.now() + timedelta(days=1)))
        db.commit()
    response = client.post(f'/api/v1/characters/{ready_character_id}/chat', json={'message': '你好', 'request_id': key}, headers={'Authorization': 'Bearer ' + token})
    assert response.status_code == 404 and len(routing['http']) == 1


@pytest.mark.parametrize('mode', ['shadow', 'active'])
def test_configured_timeout_falls_back_and_is_not_retried(client, ready_character_id, parse_sse, routing, monkeypatch, caplog, mode):
    import time
    monkeypatch.setattr(get_settings(), 'decisions_routing_mode', mode)
    monkeypatch.setattr(get_settings(), 'decisions_timeout_seconds', .025)
    routing['provider_delay'] = 2
    caplog.set_level(logging.INFO, logger='app.services.intent_routing')
    started = time.monotonic()
    assert send(client, ready_character_id, parse_sse)['message']['content'] == '本地预设陪伴回复'
    assert time.monotonic() - started < 1
    assert len(routing['http']) == 1
    record = next(r for r in caplog.records if getattr(r, 'routing_mode', None) == mode)
    assert record.routing_status == 'fallback' and record.confidence is None
    assert record.elapsed_ms >= 20 and record.actual_flow.endswith(':chat')


def test_concurrent_reservations_only_issue_one_classification(client, ready_character_id, routing):
    from concurrent.futures import ThreadPoolExecutor
    snap = home(client, ready_character_id)
    with SessionLocal() as db:
        origin = Message(character_id=ready_character_id, role='user', content='并发分类验证')
        db.add(origin); db.commit(); mid = origin.id
    arguments = dict(owner_id=TEST_USER_ID, character_id=ready_character_id, source_message_id=mid,
                     request_id=str(uuid4()), message='并发分类验证', history=[],
                     residence={'kind': 'home', 'elements': {}}, actions={}, binding={'space_id': snap['id'], 'epoch': 1})
    routing['provider_delay'] = .05
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: intent_routing.route_request(**arguments), range(2)))
    assert len(routing['http']) == 1
    assert any(r.cached for r in results) and any(r.decision and r.decision.intent == 'chat' for r in results)


def test_cached_classification_survives_process_restart_without_a_provider_call(client, ready_character_id, parse_sse, routing):
    import os
    import subprocess
    import sys
    key = str(uuid4()); send(client, ready_character_id, parse_sse, key=key)
    with SessionLocal() as db:
        record = db.query(ChatIntentDecision).filter_by(request_id=key).one()
        arguments = dict(owner_id=TEST_USER_ID, character_id=ready_character_id, source_message_id=record.source_message_id,
                         request_id=key, message='今天好累', history=[], residence={}, actions={}, binding=json.loads(record.binding_json))
    script = '''
import json,sys
from app.services import intent_routing
def forbidden(): raise AssertionError('Cached classification must not construct a provider')
intent_routing.DecisionsAdapter=forbidden
result=intent_routing.route_request(**json.loads(sys.argv[1]))
assert result.cached and result.decision.intent=='chat'
print('cached-no-provider')
'''
    result = subprocess.run([sys.executable, '-c', script, json.dumps(arguments)], capture_output=True, text=True,
                            env={**os.environ, 'DECISIONS_ROUTING_MODE': 'active', 'DECISIONS_API_KEY': 'isolated-test-only'}, timeout=10)
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == 'cached-no-provider'


def test_invalid_response_falls_back_without_logging_private_body(client, ready_character_id, parse_sse, routing, caplog):
    routing['choice'] = 'private-invalid-provider-content'
    caplog.set_level(logging.INFO, logger='app.services.intent_routing')
    assert send(client, ready_character_id, parse_sse)['proposal'] is None
    assert 'private-invalid-provider-content' not in caplog.text
    assert any(getattr(r, 'routing_status', None) == 'fallback' for r in caplog.records)
