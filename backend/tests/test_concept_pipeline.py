"""Two model calls on fresh photos; no live provider calls in this suite."""
import base64
import json
import os
import subprocess
import sys
from uuid import uuid4
from pathlib import Path

import httpx
import pytest

from app.core.config import Settings
from app.core.database import SessionLocal
from app.models.models import Object
from app.services import model_client
from app.services.character_concept import matching_concept
from app.services.appearance_style import STYLE_GUIDANCE
from app.services.parsers import ParseError, parse_recognize

CONCEPT = {'name': '点点', 'persona': '安静害羞', 'opening_line': '你好，我是点点。', 'appearance_description': '粉色圆杯身体，白色圆点，弯把手当小耳朵，害羞地挥手。'}


def setup_provider(monkeypatch, tmp_path, png_header, *, missing=False, fail_image=False, candidates=None):
    settings = Settings(_env_file=None, model_api_key='synthetic-concept-key', model_base_url='https://local.invalid/v1', model_max_retries=0, upload_dir=str(tmp_path))
    calls = []
    pending_failure = [fail_image]
    def handle(request):
        payload = json.loads(request.content)
        if request.url.path.endswith('/images/generations'):
            calls.append(('image', payload))
            assert 'data:image' not in request.content.decode()
            if pending_failure[0]:
                pending_failure[0] = False
                return httpx.Response(503, json={'error': {'message': 'synthetic outage'}})
            return httpx.Response(200, json={'data': [{'b64_json': base64.b64encode(png_header).decode()}]})
        if isinstance(payload['messages'][0]['content'], list):
            calls.append(('vision', payload))
            assert payload['messages'][0]['content'][1]['image_url']['url'].startswith('data:image/')
            obj = {'label': '杯子', 'visual_features': '粉色杯身与白色圆点'}
            if not missing: obj['concept'] = CONCEPT
            content = json.dumps(candidates if candidates is not None else [obj])
        elif payload['messages'][0]['content'].startswith('为角色写一句开场白'):
            calls.append(('opening', payload))
            content = '你好，我是点点。'
        else:
            calls.append(('concept', payload))
            content = json.dumps({**CONCEPT, 'name': '新构思', 'appearance_description': '根据用户纠正后的特征设计的小生物'})
        return httpx.Response(200, json={'choices': [{'message': {'content': content}}]})
    original = httpx.Client
    monkeypatch.setattr(model_client, 'get_settings', lambda: settings)
    monkeypatch.setattr(model_client.httpx, 'Client', lambda **kw: original(transport=httpx.MockTransport(handle), **kw))
    return calls


def upload(client, png_header):
    r = client.post('/api/v1/photos', files={'file': ('cup.png', png_header, 'image/png')})
    assert r.status_code == 201
    return r.json()['objects'][0]['id']


def generate(client, oid, parse_sse, **fields):
    events = parse_sse(client.post('/api/v1/characters', json={'object_id': oid, **fields}).text)
    return events[-1]


@pytest.mark.parametrize('index,answer', [(0, '书'), (1, '热的')])
def test_pick_only_designs_confirmed_object(client, png_header, monkeypatch, tmp_path, parse_sse, index, answer):
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), 'generation_quota_enabled', True)
    options = [
        {'label': '台灯', 'visual_features': '浅黄色灯罩', 'concept': CONCEPT},
        {'label': '水杯', 'visual_features': '浅蓝色杯身'},
    ]
    calls = setup_provider(monkeypatch, tmp_path, png_header, candidates=options)
    files = {'file': ('desk.png', png_header, 'image/png')}
    headers = {'Idempotency-Key': str(uuid4())}
    data = {'choose_object': 'true'}
    photos = '/api/v1/photos'
    root = '/api/v1/characters'
    assert client.post(photos, data={**data, 'theme_id': 'fruit'}, files=files).status_code == 422
    photo = client.post(photos, data=data, files=files, headers=headers).json()
    assert client.post(photos, data=data, files=files, headers=headers).json() == photo
    assert client.post(photos, files=files, headers=headers).status_code == 409
    assert [kind for kind, _ in calls] == ['vision']
    prompt = calls[0][1]['messages'][0]['content'][0]['text']
    assert 'visual_features' in prompt and 'body_parts' not in prompt and STYLE_GUIDANCE not in prompt
    assert client.get(root + '/generation-credits').json()['available'] == 5
    selected = photo['objects'][index]
    with SessionLocal() as db:
        assert all(db.get(Object, o['id']).character_concept_json is None for o in photo['objects'])
    event, result = generate(client, selected['id'], parse_sse)
    assert event == 'done' and result['name'] == '新构思' and answer in result['opening_replies']
    assert [kind for kind, _ in calls] == ['vision', 'concept', 'image']
    for prompt in (calls[1][1]['messages'][0]['content'], calls[2][1]['prompt']):
        assert selected['label'] in prompt and selected['visual_features'] in prompt
        assert options[1 - index]['visual_features'] not in prompt
    assert client.get(f"{root}/by-object/{selected['id']}").json() == result
    assert client.post(root, json={'object_id': selected['id']}).status_code == 409
    assert client.get(root + '/generation-credits').json()['available'] == 4
    assert len(calls) == 3


def test_pick_retry_preserves_corrected_facts_and_charges_once(client, png_header, monkeypatch, tmp_path, parse_sse):
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), 'generation_quota_enabled', True)
    calls = setup_provider(monkeypatch, tmp_path, png_header, fail_image=True,
                           candidates=[{'label': '台灯'}, {'label': '花瓶'}])
    photo = client.post('/api/v1/photos', data={'choose_object': 'true'},
                        files={'file': ('desk.png', png_header, 'image/png')}).json()
    oid = photo['objects'][1]['id']
    facts = {'label': '水杯', 'visual_features': '蓝色杯身'}
    event, failure = generate(client, oid, parse_sse, **facts)
    assert event == 'error' and failure['status'] == 'failed'
    assert client.get('/api/v1/characters/generation-credits').json()['available'] == 5
    event, result = generate(client, oid, parse_sse, **facts)
    assert event == 'done' and '热的' in result['opening_replies']
    assert [kind for kind, _ in calls] == ['vision', 'concept', 'image', 'image']
    assert '蓝色杯身' in calls[-1][1]['prompt'] and '花瓶' not in calls[-1][1]['prompt']
    assert client.get('/api/v1/characters/generation-credits').json()['available'] == 4


def test_unedited_photo_is_two_calls_with_text_only_image_input(client, png_header, monkeypatch, tmp_path, parse_sse):
    calls = setup_provider(monkeypatch, tmp_path, png_header)
    oid = upload(client, png_header)
    event, result = generate(client, oid, parse_sse, label='杯子', visual_features='粉色杯身与白色圆点')
    assert event == 'done' and result['name'] == CONCEPT['name']
    assert [c[0] for c in calls] == ['vision', 'image']
    assert STYLE_GUIDANCE in calls[0][1]['messages'][0]['content'][0]['text']
    prompt = calls[-1][1]['prompt']
    assert '从「杯子」里诞生' in prompt
    assert '粉色杯身与白色圆点' in prompt and '不要给物件加五官' in prompt
    with SessionLocal() as db:
        saved = db.get(Object, oid).character_concept_json
        assert matching_concept(saved, '杯子', '粉色杯身与白色圆点').name == '点点'
    renamed = client.patch(f"/api/v1/characters/{result['id']}", json={'name': '用户命名'}).json()
    assert renamed['image_path'] == result['image_path']
    assert len(calls) == 2


@pytest.mark.parametrize('fields', [{'label': '茶壶'}, {'visual_features': '绿色方形'}, {'visual_features': ''}])
def test_corrections_rebuild_concept_using_confirmed_facts(client, png_header, monkeypatch, tmp_path, parse_sse, fields):
    calls = setup_provider(monkeypatch, tmp_path, png_header)
    oid = upload(client, png_header)
    event, result = generate(client, oid, parse_sse, **fields)
    assert event == 'done' and result['name'] == '新构思'
    assert [c[0] for c in calls] == ['vision', 'concept', 'image']
    prompt = calls[1][1]['messages'][0]['content']
    assert STYLE_GUIDANCE in prompt
    assert fields.get('label', '杯子') in prompt
    assert json.dumps({'visual_features': fields.get('visual_features', '粉色杯身与白色圆点')}, ensure_ascii=False) in prompt
    with SessionLocal() as db:
        obj = db.get(Object, oid)
        assert matching_concept(obj.character_concept_json, obj.label, obj.visual_features).name == '新构思'


@pytest.mark.parametrize('missing', [False, True])
def test_image_failure_retry_reuses_persisted_concept(client, png_header, monkeypatch, tmp_path, parse_sse, missing):
    calls = setup_provider(monkeypatch, tmp_path, png_header, missing=missing, fail_image=True)
    oid = upload(client, png_header)
    event, result = generate(client, oid, parse_sse)
    assert event == 'error' and result['status'] == 'failed'
    before = len(calls)
    event, result = generate(client, oid, parse_sse)
    assert event == 'done' and len(calls) == before + 1 and calls[-1][0] == 'image'
    assert len([c for c in calls if c[0] == 'concept']) == int(missing)


def test_missing_legacy_concept_is_built_once(client, png_header, monkeypatch, tmp_path, parse_sse):
    calls = setup_provider(monkeypatch, tmp_path, png_header, missing=True)
    event, result = generate(client, upload(client, png_header), parse_sse)
    assert event == 'done'
    assert [c[0] for c in calls] == ['vision', 'concept', 'image']
    assert STYLE_GUIDANCE in calls[1][1]['messages'][0]['content']


@pytest.mark.parametrize('field,value', [('name', ''), ('persona', 1), ('opening_line', None), ('appearance_description', ''), ('appearance_description', []), ('appearance_description', 'x' * 1001)])
def test_malformed_concept_is_rejected_before_persistence(field, value):
    obj = {'label': '杯子', 'concept': {**CONCEPT, field: value}}
    with pytest.raises(ParseError): parse_recognize(json.dumps([obj]))


def test_concepts_remain_bound_to_each_object(client, png_header, monkeypatch, tmp_path, parse_sse):
    calls = setup_provider(monkeypatch, tmp_path, png_header)
    results = [generate(client, upload(client, png_header), parse_sse)[1] for _ in range(2)]
    assert [c[0] for c in calls] == ['vision', 'image', 'vision', 'image']
    assert results[0]['id'] != results[1]['id'] and results[0]['image_path'] != results[1]['image_path']


def test_concept_recovers_after_new_process_without_original_photo(client, png_header, monkeypatch, tmp_path):
    setup_provider(monkeypatch, tmp_path, png_header)
    oid = upload(client, png_header)
    script = f'''from app.core.database import SessionLocal
from app.models.models import Object
from app.services.character_concept import matching_concept
with SessionLocal() as db:
    obj=db.get(Object,{oid})
    assert matching_concept(obj.character_concept_json,obj.label,obj.visual_features).name == '点点'
print('restored')
'''
    result = subprocess.run([sys.executable, '-c', script], cwd=Path(__file__).resolve().parents[1], env=os.environ.copy(), text=True, capture_output=True, check=True)
    assert result.stdout.strip() == 'restored'


def test_legacy_switch_ignores_a_previously_saved_combined_concept(client, png_header, monkeypatch, tmp_path, parse_sse):
    from app.api import characters
    calls = setup_provider(monkeypatch, tmp_path, png_header)
    oid = upload(client, png_header)
    settings = model_client.get_settings()
    settings.character_bundle_enabled = False
    monkeypatch.setattr(characters, 'get_settings', lambda: settings)
    event, result = generate(client, oid, parse_sse)
    assert event == 'done'
    assert sorted(c[0] for c in calls) == ['concept', 'image', 'opening', 'vision']
