import json
import asyncio
import threading
import pytest
from scripts import yard_serena as serena
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.services.model_client import ModelClient
from scripts import yard_call
from scripts.run_real_web import ENDPOINT


def test_pond_hint(client, ready_character_id, monkeypatch, parse_sse):
    monkeypatch.setattr(get_settings(), "scene_agent_enabled", False)
    seen = []
    def stream(self, messages):
        seen.append(messages)
        yield "我也觉得。"
    monkeypatch.setattr(ModelClient, "chat_stream", stream)
    url = f'/api/v1/characters/{ready_character_id}/chat'
    data = dict(message="会吧", request_id=str(uuid4()), garden=dict(place="pond", invited=True, season="winter"))
    for _ in range(2):
        assert parse_sse(client.post(url, json=data).text)[-1][0] == 'done'
    assert len(seen) == 1
    assert '鱼也在看我们吗' in seen[0][0]['content'] and '冬天' in seen[0][0]['content']
    assert seen[0][-1]['content'] == '会吧'
    assert client.post(url, json={**data, 'garden': {'place':'attack'}}).status_code == 422


@pytest.mark.parametrize('friend', [None, 'xiaoq', 'tao', 'coffee'])
def test_call_locked_and_ephemeral(client, ready_character_id, monkeypatch, tmp_path, friend):
    from fastapi import HTTPException
    app = FastAPI()
    app.mount('/', FastAPI(), name='static')
    yard_call.attach_call(app, tmp_path, ENDPOINT, tmp_path, True)
    path = f'/api/v1/characters/{friend or ready_character_id}/yard-call'
    chat = f'/api/v1/characters/{ready_character_id}/messages'
    before = client.get(chat).json()
    local = TestClient(app, headers={'authorization':client.headers['authorization']})
    assert TestClient(app).get(path).status_code == 401
    assert local.get(path).json() == {'available': False}
    monkeypatch.setattr(yard_call, 'api_error', lambda status,*_: HTTPException(status))
    assert local.post(path+'/start').status_code == 403
    yard_call.CallBudget(tmp_path,ENDPOINT)
    (tmp_path/'authorization.json').write_text('{}')
    monkeypatch.setattr(yard_call,'transcription_status',lambda _: 'configured')
    assert not local.get(path).json()['available']
    monkeypatch.setattr(yard_call.CallBudget,'status',lambda _: dict(authorized=True, paused=False, requests=0))
    from unittest.mock import Mock
    listener = Mock()
    lines = iter(['等等','你好','我今天有些累','还没吃饭'])
    def transcribe(data):
        line = next(lines)
        expected = line == '等等'
        assert local.post(url+'/interrupt/1').json() == {'interrupted':expected}
        return line
    listener.transcribe.side_effect = transcribe
    factory = Mock(return_value=listener)
    monkeypatch.setattr(yard_call,'CallListener',factory)
    seen = []
    monkeypatch.setattr(yard_call,'project_tts_key',lambda:'fixture')
    async def stream(messages,budget,key,stopped,answer,interrupt):
        assert not interrupt.is_set()
        assert key=='fixture' and isinstance(budget, yard_call.CallBudget)
        seen.append(messages)
        answer.append('在呢')
        yield serena.frame(pcm='ZAU=')
    monkeypatch.setattr(yard_call,'stream_reply',stream)
    url=path+'/'+local.post(path+'/start').json()['call']
    sequence=0
    def turn(prefix, continuation=False, place='pond'):
        nonlocal sequence
        if prefix==url:
            sequence+=1
        return local.post(prefix+'/turn', data={'sequence':sequence or 1,'moment':json.dumps({'place':place}), 'continuation':continuation}, files={'recording':b'RIFF'})
    assert local.get('/api/v1/characters/madeup/yard-call').status_code==422
    other='coffee' if friend!='coffee' else 'xiaoq'
    assert turn(url.replace(path, f'/api/v1/characters/{other}/yard-call')).status_code==409
    assert turn(path+'/other').status_code==409
    assert local.post(path+'/other/listen', files={'recording':b'RIFF'}).status_code==409
    assert local.post(url+'/listen', files={'recording':b'RIFF'}).json()=={'received':True}
    listener.prelisten.assert_called_once_with(b'RIFF')
    assert local.post(path+'/other/interrupt/1').status_code==409
    assert turn(url).json()=={'done':True,'skipped':True}
    assert not seen
    assert turn(url).text == '{"pcm":"ZAU="}\n{"done":true,"final":false}\n'
    if friend:
        assert yard_call.FRIENDS[friend][0] in seen[0][0]['content']
    assert seen[0][-1]['content']=='等等，你好'
    assert not json.loads(turn(url, place='kitchen').text.splitlines()[-1])['final']
    assert '池边' in seen[0][0]['content'] and '在厨房' in seen[1][0]['content']
    assert '做早餐' not in seen[1][0]['content']
    assert seen[1][1:3]==[seen[0][-1],{'role':'assistant','content':'在呢'}]
    assert [len(r) for r in seen]==[2,4]
    assert json.loads(turn(url,True).text.splitlines()[-1])['final']
    assert seen[-1][-1]=={'role':'user','content':'我今天有些累，还没吃饭'}
    assert len(seen[-1])==4
    assert turn(url).status_code==403
    assert local.post(url+'/end').status_code==200
    factory.assert_called_once_with(tmp_path)
    listener.close.assert_called_once()
    assert turn(url).status_code==409
    assert local.post(path+'/start').status_code==409
    assert client.get(chat).json()==before


def ledger(root):
    return serena.CallBudget(root, ENDPOINT, reference=serena.REFERENCE,
                             budget_micro=3500000, requests_max=6)


def authorize(root):
    grant = dict(authorization_ref=serena.REFERENCE,target_root=str(root.resolve()),
                 endpoint=ENDPOINT,automatic_retries=0,confirmed=True,user_reply='test fixture',
                 budget_cny=3.5,requests_max=6)
    path = root/'authorization.json'
    budget = ledger(root)
    path.write_text(json.dumps(grant))
    assert not budget.status()['authorized']
    path.write_text(json.dumps({**grant,**serena.TERMS}))
    assert budget.status()['authorized']
    return budget


def test_voice_grant_is_independent_and_limits_real_reservations(tmp_path):
    budget=authorize(tmp_path)
    assert yard_call.SECONDS==90
    with pytest.raises(ValueError):
        budget.claim_speech()
    for _ in range(3):
        budget.reserve()
        with pytest.raises(ValueError):
            ledger(tmp_path).reserve()
        with pytest.raises(ValueError):
            budget.claim('wan2.6-t2i')
        for method in (lambda:budget.claim(serena.TEXT),budget.claim_speech):
            call_id=method()
            with pytest.raises(ValueError):
                method()
            budget.settle(call_id,'succeeded',200)
    with pytest.raises(ValueError,match='budget_exhausted'):
        ledger(tmp_path).reserve()
    assert ledger(tmp_path).status()['reserved_cny']==3.4968
    assert ledger(tmp_path).status()['requests']==6


def test_preview_removed_and_spent_trial_stays_locked(client, ready_character_id, monkeypatch, tmp_path):
    app = FastAPI()
    yard_call.attach_call(app, tmp_path, ENDPOINT, tmp_path, True)
    path = f'/api/v1/characters/{ready_character_id}/yard-call'
    (tmp_path / 'started').touch()
    monkeypatch.setattr(serena,'open_socket',lambda *a:1/0)
    monkeypatch.setattr(ModelClient,'chat_stream',lambda *a,**kw:1/0)
    local = TestClient(app, headers={'authorization':client.headers['authorization']})
    assert local.get(path).json() == {'available':False,'used':True}
    assert local.post(path+'/preview').status_code == 404
    assert sorted(p.name for p in tmp_path.iterdir()) == ['started']


def test_spoken_options_are_scoped_to_call(monkeypatch):
    settings = get_settings()
    for k,v in dict(model_api_key='fixture', chat_model='qwen3.8-flash', model_base_url=ENDPOINT,
                    chat_enable_thinking=False).items():
        monkeypatch.setattr(settings,k,v)
    monkeypatch.setattr(ModelClient,'_post_chat_completions',lambda self,payload,cfg:payload)
    client = ModelClient()
    normal = client.chat([])
    assert 'enable_thinking' not in normal and 'max_tokens' not in normal
    spoken = client.chat([],spoken=True)
    assert spoken['max_tokens']==256 and spoken['enable_thinking'] is False


def test_speech_parts_filter_across_tokens_and_bound_text():
    assert ''.join(serena.speech_parts(['（轻','声）嗯，我','在呢。🙂']))=='嗯，我在呢。'
    assert len(''.join(serena.speech_parts(['你好'*100])))==serena.LIMIT


class Socket:
    def __init__(self,broken=False):
        self.events=asyncio.Queue()
        self.events.put_nowait(dict(type='session.created'))
        self.broken=broken
        self.parts=[]
        self.closed=False

    async def __aenter__(self):
        return self

    async def __aexit__(self,*exc):
        self.closed=True

    async def recv(self):
        return json.dumps(await self.events.get())

    async def send(self,payload):
        event=json.loads(payload)
        if event['type']=='session.update':
            config=event['session']
            assert config['voice']=='Serena' and config['mode']=='commit'
            await self.events.put(dict(type='session.updated',session=config))
        elif event['type']=='input_text_buffer.append':
            self.parts.append(event['text'])
        elif event['type']=='input_text_buffer.commit':
            assert self.parts and self.parts[-1].strip()
            await self.events.put(dict(type='response.audio.delta',delta='bad' if self.broken else 'ZAU='))
            await self.events.put(dict(type='response.done',response={'status':'completed'}))
        else:
            assert event['type']=='session.finish'
            await self.events.put(dict(type='session.finished'))


@pytest.mark.parametrize('broken',[False,True])
def test_pcm_arrives_before_model_finishes_and_bad_frames_pause(tmp_path,monkeypatch,broken):
    budget=authorize(tmp_path)
    socket=Socket(broken)
    heard=threading.Event()
    monkeypatch.setattr(serena,'open_socket',lambda k:socket)
    def text(self,messages,*,spoken):
        assert spoken and serena.active_budget.get() is budget
        cid=budget.claim(serena.TEXT)
        yield '我在呢。'
        if not broken:
            assert heard.wait(3)
        yield '我听着呢。'
        budget.settle(cid,'succeeded',200)
    monkeypatch.setattr(ModelClient,'chat_stream',text)
    async def receive():
        frames=[]
        async for chunk in serena.stream_reply([],budget,'fixture',threading.Event(),[]):
            assert json.loads(chunk)=={'pcm':'ZAU='}
            frames.append(chunk)
            heard.set()
        return frames
    if broken:
        with pytest.raises(ValueError):
            asyncio.run(receive())
        assert budget.status()['paused'] and not heard.is_set()
    else:
        assert len(asyncio.run(receive()))==2
        assert socket.parts==['我在呢。','我听着呢。']
        assert not budget.status()['paused']
    assert socket.closed


def test_serena_with_guarded_text_stream_and_no_live_services(tmp_path,monkeypatch):
    import httpx
    from app.services import model_client
    from scripts.real_web_budget import install
    cfg=get_settings()
    for k,v in dict(model_api_key='fixture',chat_model=serena.TEXT,model_base_url=ENDPOINT,
                    chat_enable_thinking=False,model_max_retries=0).items():
        monkeypatch.setattr(cfg,k,v)
    budget=authorize(tmp_path)
    requests=[]
    def complete(req):
        payload=json.loads(req.content)
        assert payload['stream'] and payload['max_tokens']==128 and not payload['enable_thinking']
        requests.append(req.url.path)
        return httpx.Response(200,stream=httpx.ByteStream(
            b'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'))
    monkeypatch.setattr(model_client,'model_http_client',lambda *a:httpx.Client(transport=httpx.MockTransport(complete)))
    socket=Socket()
    monkeypatch.setattr(serena,'open_socket',lambda key:socket)
    class Transport:
        def __getattr__(self,key):
            return getattr(serena.active_budget.get(),key)
    original=install(Transport())
    async def run():
        return [chunk async for chunk in serena.stream_reply(
            [{'role':'user','content':'问候'}],budget,'fixture',threading.Event(),[])]
    try:
        assert len(asyncio.run(run()))==1
        assert requests==['/v1/chat/completions'] and socket.parts==['hi']
        assert budget.status()['requests']==2 and not budget.status()['paused']
        assert not (tmp_path/'provider-responses').exists()
    finally:
        httpx.Client.send=original


def test_cancel_stream_invalidates_socket_and_locks_unsettled_reservation(tmp_path,monkeypatch):
    budget=authorize(tmp_path)
    socket=Socket()
    monkeypatch.setattr(serena,'open_socket',lambda key:socket)
    monkeypatch.setattr(ModelClient,'chat_stream',lambda *a,**k:iter(['嗯，','我听到了。']))
    stopped=threading.Event()
    async def play():
        stream=serena.stream_reply([],budget,'fixture',stopped,[])
        await anext(stream)
        await stream.aclose()
    asyncio.run(play())
    assert socket.closed and stopped.is_set()
    with pytest.raises(ValueError,match='call_paused'):
        ledger(tmp_path).reserve()


def test_local_draft_is_single_use_and_requires_identical_audio(monkeypatch,tmp_path):
    from unittest.mock import Mock
    from scripts import yard_listener
    listener = yard_listener.CallListener.__new__(yard_listener.CallListener)
    listener.closed = threading.Event()
    listener._lock = threading.Lock()
    listener._draft = None
    listener._recognize = Mock(side_effect=lambda data:data.decode())
    listener.prelisten(b'first')
    assert listener.transcribe(b'first')=='first'
    listener._recognize.assert_called_once()
    assert listener.transcribe(b'first')=='first'
    listener.prelisten(b'partial')
    assert listener.transcribe(b'partial with more words')=='partial with more words'
    assert listener._recognize.call_count==4
    listener.prelisten(b'old')
    clock=yard_listener.time.monotonic()
    monkeypatch.setattr(yard_listener.time,'monotonic',lambda:clock+4)
    listener.transcribe(b'old')
    assert listener._recognize.call_count==6


def test_no_early_commit_on_numbers_or_short_pause(tmp_path,monkeypatch):
    budget=authorize(tmp_path)
    socket=Socket()
    monkeypatch.setattr(serena,'open_socket',lambda key:socket)
    monkeypatch.setattr(ModelClient,'chat_stream',lambda *a,**k:iter(['嗯，','是3.', '5元。好','呀。']))
    async def run():
        return [c async for c in serena.stream_reply([],budget,'fixture',threading.Event(),[])]
    assert len(asyncio.run(run()))==2
    assert socket.parts==['嗯，是3.5元。','好呀。']


@pytest.mark.parametrize('phase',['opening','receiving'])
def test_interrupt_releases_stalled_turn_without_refund(tmp_path,monkeypatch,phase):
    budget=authorize(tmp_path)
    cut=threading.Event()
    stopped=threading.Event()
    class SlowSocket(Socket):
        async def __aenter__(self):
            if phase=='opening':
                cut.set()
                await asyncio.Event().wait()
            return self

        async def send(self,payload):
            if json.loads(payload)['type']=='input_text_buffer.commit':
                asyncio.get_running_loop().call_later(.01,cut.set)
                return
            await super().send(payload)
    socket=SlowSocket()
    monkeypatch.setattr(serena,'open_socket',lambda key:socket)
    monkeypatch.setattr(ModelClient,'chat_stream',lambda *a,**k:iter(['我在听呢，','你继续。']))
    async def run():
        async with asyncio.timeout(1):
            async for _ in serena.stream_reply([],budget,'fixture',stopped,[],cut):
                pytest.fail('unexpected audio')
    with pytest.raises(serena.TurnInterrupted):
        asyncio.run(run())
    if phase=='receiving':
        assert socket.closed and socket.parts==['我在听呢，']
    assert not stopped.is_set()
    status=budget.status()
    assert not status['paused'] and status['requests']==2 and status['reserved_cny']==1.1656
    ledger(tmp_path).reserve()
    assert budget.status()['requests']==4


def test_local_call_encoder_preserves_all_speech_and_falls_back():
    import numpy as np
    from scripts.yard_listener import _short_window, _call_model

    features = np.zeros((80,3000),dtype=np.float32)
    assert _short_window(features) is features
    features[3,69] = .25
    assert _short_window(features).shape == (80,1400)
    features[5,1710] = -.001
    window = _short_window(features)
    assert window.shape == (80,1900) and window.flags.c_contiguous
    assert np.array_equal(window,features[:,:1900])
    assert _short_window(window) is window

    class FixedEncoder:
        def __init__(self):
            self.shapes = []
        def encode(self, features):
            self.shapes.append(features.shape[1])
            if features.shape[1]!=3000:
                raise ValueError('fixed shape')
            return features

    fixed = _call_model(FixedEncoder)()
    assert fixed.encode(features) is features
    assert fixed.encode(features) is features
    assert fixed.shapes == [1900,3000,3000]
    features[:,2999] = 1
    assert _short_window(features) is features


@pytest.mark.parametrize(('step','expected'), [(0,'先请对方点散纸'),(1,'下一步点书'),(2,'两件都归位')])
def test_call_desk_only_confirms_visible_step(step, expected):
    prompt = yard_call.CallMoment(place='kitchen', focus='desk', desk=step, done=True).prompt()
    assert expected in prompt and '厨房' not in prompt and '吐司' not in prompt
    assert '书桌' not in yard_call.CallMoment(place='yard').prompt()


@pytest.mark.parametrize('bad', [
    {'desk': 1}, {'focus':'desk','desk':True}, {'focus':'desk','desk':3},
    {'focus':'desk','desk':'0'}, {'focus':'desk','team':'mine'}, {'team':'together'},
    {'team':'mine','done':True}, {'team':'写入进度'}, {'focus':'desk','text':'hello'},
])
def test_call_rejects_impossible_activity(bad):
    with pytest.raises(ValueError):
        yard_call.CallMoment(place='bath', **bad)


def test_room_work_stays_with_the_right_friend():
    for room, action in [('lounge','落地灯'),('kitchen','橙汁'),('bedroom','枕头'),('bath','毛巾')]:
        for team, expected in [('waiting','都还没完成'),('mine','你还没完成'),
                               ('theirs','对方还没完成'),('together','已一起完成')]:
            prompt=yard_call.CallMoment(place=room,team=team,done=team=='together').prompt()
            assert expected in prompt and action in prompt
        assert '没有参与' in yard_call.CallMoment(place=room,team='other').prompt()


def test_group_call_locked_cast_stream_budget_and_history(client, ready_character_id, monkeypatch, tmp_path):
    from fastapi import HTTPException
    from unittest.mock import Mock
    cid = ready_character_id
    before = client.get(f'/api/v1/characters/{cid}/messages').json()
    budget = serena.GroupBudget(tmp_path, ENDPOINT, reference=serena.GROUP_REFERENCE,
                                budget_micro=3500000, requests_max=6)
    grant = dict(authorization_ref=serena.GROUP_REFERENCE, target_root=str(tmp_path.resolve()),
                 endpoint=ENDPOINT, automatic_retries=0, confirmed=True, user_reply='fixture',
                 budget_cny=3.5, requests_max=6, **serena.GroupBudget.required_terms)
    (tmp_path/'authorization.json').write_text(json.dumps(grant))
    assert budget.status()['authorized'] and not ledger(tmp_path).status()['authorized']
    monkeypatch.setattr(yard_call,'api_error',lambda status,*_: HTTPException(status))
    monkeypatch.setattr(yard_call,'transcription_status',lambda _: 'configured')
    monkeypatch.setattr(yard_call,'project_tts_key',lambda:'fixture')
    listener = Mock()
    listener.transcribe.side_effect = ['陶陶，你看见了吗','然后呢','只让小缺回答']
    monkeypatch.setattr(yard_call, 'CallListener', lambda _:listener)
    app = FastAPI()
    app.mount('/', FastAPI())
    yard_call.attach_call(app, tmp_path, ENDPOINT, tmp_path, True, group=True)
    local = TestClient(app, headers={'authorization':client.headers['authorization']})
    path = '/api/v1/characters/xiaoq/yard-group-call'
    assert TestClient(app).get(path).status_code == 401
    assert local.get(path).json()['available']
    for members in [['xiaoq'], ['tao','tao'], [cid,'tao'], ['xiaoq','coffee'], ['xiaoq',True],
                    ['xiaoq',-1], ['xiaoq',cid,'tao',77], ['xiaoq','tao',cid,cid]]:
        assert local.post(path+'/start',json=dict(members=members)).status_code == 422
    assert local.post(path+'/start',json=dict(members=['xiaoq',99999999])).status_code == 404
    assert local.post(path+'/start',json=dict(members=['xiaoq','tao'],persona='test')).status_code == 422
    assert not (tmp_path/'started').exists()
    roster = dict(members=['xiaoq','tao',cid])
    call = local.post(path+'/start',json=roster).json()
    assert call['seconds'] == 90
    url = path+'/'+call['call']
    sockets, requests = [], []
    def connect(key):
        assert key=='fixture'
        sockets.append(Socket())
        return sockets[-1]
    def generate(self, messages, *, spoken):
        assert spoken
        requests.append(messages)
        current = serena.active_budget.get()
        request_id = current.claim(serena.TEXT)
        yield from ['（笑）好像是', '金鱼。|我也看到了！', '｜就在那儿。','|多余']
        current.settle(request_id,'succeeded',200)
    monkeypatch.setattr(serena,'open_socket',connect)
    monkeypatch.setattr(ModelClient,'chat_stream',generate)
    def turn(n, *, cut=False, **changes):
        moment = dict(activity='tea', place='yard', stage='active', cue=2)
        return local.post(url+'/turn',data=dict(sequence=n,cut_short=cut,moment=json.dumps({**moment,**changes})),
                          files={'recording':b'RIFF'})
    for n, invalid in enumerate([dict(place='pond'),dict(stage='walking'),dict(members=['tao']),
                                 dict(mahjong='playing'),dict(cue=4),dict(activity='unknown')],1):
        assert turn(n,**invalid).status_code == 422
    assert budget.status()['requests']==0
    for n, speakers in enumerate([['tao','xiaoq',cid], ['tao',cid,'xiaoq'], ['xiaoq']]):
        result=turn(n+7,cut=n==2)
        frames=[json.loads(x) for x in result.iter_lines()]
        assert frames[-1]==dict(done=True,final=n==2)
        assert [x['speaker'] for x in frames[:-1]]==speakers
        assert all(set(x)=={'pcm','speaker'} for x in frames[:-1])
        assert sockets[-1].parts==['好像是金鱼。','我也看到了！','就在那儿。'][:len(speakers)]
        assert sockets[-1].closed
    assert '碰杯' in requests[0][0]['content']
    assert '陶陶：好像是金鱼' in requests[1][-2]['content']
    assert '被打断' in requests[2][-2]['content']
    assert len(requests)==len(sockets)==3
    assert budget.status()['requests']==6 and budget.status()['reserved_cny']==3.4968
    assert turn(10).status_code==403
    local.post(url+'/end')
    listener.close.assert_called_once()
    assert not local.get(path).json()['available']
    assert local.post(path+'/start',json=roster).status_code==403  # all six reservations spent
    assert client.get(f'/api/v1/characters/{cid}/messages').json()==before


def test_group_lines_order_and_scene_context():
    from scripts.yard_group import lines, GroupMoment
    parts = serena.speech_parts(['小缺：静静看。|','陶陶：','（笑）我也想去。|多余'])
    assert list(lines(parts,[('xiaoq','小缺'),('tao','陶陶')]))==['静静看。','我也想去。']
    for activity,place in [('rest','lounge'),('sleep','bedroom'),('walk','yard'),('observe','pond'),
                           ('talk','bath'),('tea','yard'),('television','lounge'),('bench','yard')]:
        assert '还在路上' in GroupMoment(activity=activity,stage='walking',place='yard').prompt()
        assert '大家一起' in GroupMoment(activity=activity,stage='active',place=place).prompt()
    assert '旁观' in GroupMoment(mahjong='watching',place='yard',stage='active',activity='mahjong').prompt()


def test_distinct_roles_preserve_identity_and_favor_matching_alternates():
    from scripts.yard_voices import Profile, cast
    cast_a = {6:Profile('细腻温柔','玻璃'), 5:Profile('安静','香水'), 4:Profile('安静','粉色')}
    assigned = cast(cast_a)
    assert set(assigned.values()) == {'Serena','Seren','Katerina'}
    assert cast(dict(reversed(list(cast_a.items())))) == assigned
    assert cast({4:Profile('调皮','毛绒玩具')})[4]=='Momo'
    assert cast({5:Profile('','机械 金属')})[5]=='Moon'
    assert cast({5:Profile('安静','机械 金属',saved='Cherry')})[5]=='Cherry'
    assert cast({5:Profile('沉稳','深色'), 'tao':Profile('','')})=={5:'Kai','tao':'Cherry'}


def cast_grant(root):
    budget = serena.CastBudget(root, ENDPOINT, reference=serena.CAST_REFERENCE,
                               budget_micro=3620000, requests_max=12)
    grant = dict(authorization_ref=serena.CAST_REFERENCE, target_root=str(root.resolve()),
                 endpoint=ENDPOINT, automatic_retries=0, confirmed=True, user_reply='fixture',
                 budget_cny=3.62, requests_max=12, **serena.CastBudget.required_terms)
    (root/'authorization.json').write_text(json.dumps(grant))
    assert budget.status()['authorized'] and not ledger(root).status()['authorized']
    return budget


def test_distinct_ledger_caps_each_leg_and_total(tmp_path):
    budget = cast_grant(tmp_path)
    for _ in range(3):
        budget.reserve()
        budget.settle(budget.claim(serena.TEXT),'succeeded',200)
        budget.settle(budget.claim_speech(),'succeeded',101)
        for _ in range(2):
            budget.settle(budget.next_speech(),'succeeded',101)
        with pytest.raises(ValueError,match='turn_limit'):
            budget.next_speech()
    assert budget.status()['requests']==12
    assert budget.status()['reserved_cny']==3.6168
    with pytest.raises(ValueError,match='budget_exhausted'):
        budget.reserve()


class CastSocket(Socket):
    def __init__(self, wrong=False):
        super().__init__()
        self.wrong=wrong
        self.voice=None

    async def send(self, payload):
        event=json.loads(payload)
        if event['type']=='session.update':
            config=event['session']
            self.voice=config['voice']
            if self.wrong:
                config['voice']='unexpected'
            await self.events.put(dict(type='session.updated',session=config))
        else:
            await super().send(payload)


@pytest.mark.parametrize('group',[True,False])
def test_distinct_call_cast_follows_identity_and_single_grant(client, ready_character_id, tmp_path, monkeypatch, group):
    from fastapi import HTTPException
    from unittest.mock import Mock
    from app.services.voice import preferences
    from sqlalchemy import select
    cid=ready_character_id
    with yard_call.SessionLocal() as db:
        char=db.get(yard_call.Character, cid)
        char.generation_brief_json=json.dumps({'persona':'安静细腻','object_label':'淡粉色的香水瓶'})
        char.persona='现在很活泼'
        uid=char.owner_id
        db.commit()
    budget=cast_grant(tmp_path)
    local_app=FastAPI()
    for multi in [True, False]:
        yard_call.attach_call(local_app,tmp_path,ENDPOINT,tmp_path,True,group=multi,distinct=True)
    monkeypatch.setattr(yard_call,'api_error',lambda status,*_: HTTPException(status))
    monkeypatch.setattr(yard_call,'project_tts_key',lambda:'fixture')
    monkeypatch.setattr(yard_call,'transcription_status',lambda _:'configured')
    listener=Mock()
    listener.transcribe.side_effect=['陶陶，大家觉得呢','小缺，你呢','只让小缺回答']
    factory=Mock(return_value=listener)
    monkeypatch.setattr(yard_call,'CallListener',factory)
    local=TestClient(local_app,headers={'authorization':client.headers['authorization']})
    prefix=f'/api/v1/characters/{cid}/'
    solo=prefix+'yard-call/cast'
    party=prefix+'yard-group-call/cast'
    roster={'members':[cid,'xiaoq','tao']}
    assert local.post(party+'/voices',json={**roster,'voice':'Cherry'}).status_code==422
    assert local.post(party+'/voices',json={'members':[cid,999999]}).status_code==404
    assert local.post(prefix+'yard-group-call/start',json=roster).status_code==404
    preview=local.post(party+'/voices',json=roster).json()['voices']
    assert [p['voice'] for p in preview]==['Serena','Ethan','Cherry']
    assert local.post(solo+'/voices').json()['voices']==preview[:1]
    factory.assert_not_called()
    assert not (tmp_path/'started').exists() and budget.status()['requests']==0
    with yard_call.SessionLocal() as db:
        assert not db.execute(select(preferences)).first()
        db.execute(preferences.insert().values(character_id=cid,owner_id=uid,voice='qwen:Cherry',
                                              mood_source='none',automatic=0))
        db.commit()
    preview=local.post(party+'/voices',json=roster).json()['voices']
    assert [p['voice'] for p in preview]==['Cherry','Ethan','Momo']
    path=party if group else solo
    started=local.post(path+'/start',json=roster if group else None).json()
    assert started['voices']==(preview if group else preview[:1])
    other=local.post(solo+'/start') if group else local.post(party+'/start',json=roster)
    assert other.status_code==409
    url=path+'/'+started['call']
    sockets=[]
    def connect(key):
        sockets.append(CastSocket())
        return sockets[-1]
    def generate(self,messages,*,spoken):
        current=serena.active_budget.get()
        text_id=current.claim(serena.TEXT)
        yield '我觉得不错。|真的呀！|要再来吗？' if group else '我觉得不错。'
        current.settle(text_id,'succeeded',200)
    monkeypatch.setattr(serena,'open_socket',connect)
    monkeypatch.setattr(ModelClient,'chat_stream',generate)
    with yard_call.SessionLocal() as db:
        db.execute(preferences.update().where(preferences.c.character_id==cid).values(voice='qwen:Serena'))
        db.commit()
    scene=dict(place='yard')
    if group:
        scene.update(activity='walk',stage='active')
    for i in range(1,4):
        r=local.post(url+'/turn',data={'sequence':i,'moment':json.dumps(scene)},files={'recording':b'RIFF'})
        frames=[json.loads(x) for x in r.iter_lines()]
        assert frames[-1]==dict(done=True,final=i==3)
        if group:
            order=[['tao',cid,'xiaoq'],['xiaoq','tao',cid],['xiaoq']][i-1]
            assert [p['speaker'] for p in frames[:-1]]==order
            assert [s.voice for s in sockets[-len(order):]]==[
                next(v['voice'] for v in preview if v['id']==x) for x in order]
    assert all(s.closed and len(s.parts)==1 for s in sockets)
    if group:
        assert [s.parts[0] for s in sockets[:3]]==['我觉得不错。','真的呀！','要再来吗？']
    else:
        assert [s.voice for s in sockets]==['Cherry']*3
    assert budget.status()['requests']==(10 if group else 6)
    with pytest.raises(ValueError,match='budget_exhausted'):
        budget.reserve()
    assert local.post(url+'/end').status_code==200
    assert local.get(solo).json()['used'] and local.get(party).json()['used']


@pytest.mark.parametrize('fault',['mismatch','cut','short'])
def test_cast_stops_before_another_paid_connection(tmp_path,monkeypatch,fault):
    budget=cast_grant(tmp_path)
    sockets=[]
    cut=threading.Event()
    def connect(key):
        sockets.append(CastSocket(wrong=fault=='mismatch'))
        return sockets[-1]
    def generate(self,messages,*,spoken):
        text_id=budget.claim(serena.TEXT)
        yield '好呀。' if fault=='short' else '好呀。|我也想去。'
        budget.settle(text_id,'succeeded',200)
    monkeypatch.setattr(serena,'open_socket',connect)
    monkeypatch.setattr(ModelClient,'chat_stream',generate)
    async def run():
        async for _ in serena.stream_reply([],budget,'fixture',threading.Event(),[],cut,
                speakers=[('tao','陶陶'),('xiaoq','小缺')],voices=['Cherry','Ethan']):
            if fault=='cut':
                cut.set()
    if fault=='mismatch':
        with pytest.raises(RuntimeError,match='invalid_voice'):
            asyncio.run(run())
        assert sockets[0].parts==[] and budget.status()['paused']
    elif fault=='cut':
        with pytest.raises(serena.TurnInterrupted):
            asyncio.run(run())
    else:
        asyncio.run(run())
    assert len(sockets)==1 and budget.status()['requests']==2
