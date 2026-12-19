"""Single-process, local yard trial only. No voice/message database writes."""
import asyncio
from contextlib import aclosing
from pathlib import Path
import threading
import time
from uuid import uuid4
from typing import Literal

from fastapi import Depends, File, Form, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import Field, ValidationError, model_validator

from app.services.cloud_speech import project_tts_key
from app.services.voice import MAX_BYTES
from scripts.yard_voices import lineup
from scripts.yard_serena import CAST_REFERENCE, CastBudget
from scripts.yard_group import Roster, GroupMoment, dialogue
from scripts.yard_serena import GroupBudget, GROUP_REFERENCE, CallBudget, REFERENCE, TurnInterrupted, frame, stream_reply
from app.api.deps import get_current_user
from app.core.database import SessionLocal
from app.core.errors import api_error
from app.models.models import Character
from app.schemas.schemas import GardenMoment
from scripts.yard_listener import CallListener
from app.services.transcription_config import transcription_status

Caller = int | Literal['xiaoq', 'tao', 'coffee']
# Fixed scene friends never borrow a resident's persona, chat history or ID.
FRIENDS = {
    'xiaoq': ('小缺', '喜欢散步和看鱼，细心，乐意陪朋友慢慢聊，也懂得留白'),
    'tao': ('陶陶', '好奇，常从日常小事里发现有趣的问题，说话轻快'),
    'coffee': ('咖啡杯', '在窗边书桌听树叶声，温和耐心，隔着电话陪伴，不会离开书桌走动'),
}
SECONDS = 90
STREAM_HEADERS = {'Cache-Control':'no-store, no-transform', 'X-Accel-Buffering':'no'}


class CallMoment(GardenMoment):
    """Speech-only cues, never a write request or a chat history field."""
    mahjong: Literal['walking', 'playing', 'watching', 'ended'] | None = None
    focus: Literal['desk', 'overview'] | None = None
    desk: int | None = Field(None, strict=True, ge=0, le=2)
    team: Literal['waiting', 'mine', 'theirs', 'together', 'other'] | None = None

    @model_validator(mode='after')
    def consistent(self):
        if self.mahjong and (self.place != 'yard' or self.focus or self.team or self.invited):
            raise ValueError('inconsistent mahjong location')
        if self.desk is not None and self.focus != 'desk':
            raise ValueError('desk not visible')
        if self.team and (self.focus or self.place in ('yard','pond') or
                          (self.team != 'other' and self.done != (self.team == 'together'))):
            raise ValueError('inconsistent teamwork')
        return self

    def prompt(self):
        if self.mahjong:
            action = {'walking': '正在去麻将桌', 'playing': '正在和伙伴打麻将',
                      'watching': '正在旁观伙伴打麻将', 'ended': '刚看完麻将结算'}[self.mahjong]
            return f'对方在小院，{action}。像朋友一样聊，别猜手牌、输赢或你是否入座，不替人操作。'
        if self.focus:
            if self.focus == 'overview':
                return '对方正在看房屋总览图，尚未去新的地点。'
            info = {
                None: '没有确认整理进度。',
                0: '一起整理书桌，散纸和书还没归位。先请对方点散纸，再点文件夹。',
                1: '散纸已收进文件夹，下一步点书，再点桌角。',
                2: '散纸已收好，书也放在桌角。两件都归位了，可以聊聊整理后的感受。',
            }
            return '对方在虚拟小院的窗边书桌。' + info[self.desk] + '只陪伴和提示，不声称自己操作或保存。'
        context = self.hint(call=True)
        if not self.team:
            return context
        if self.team == 'other':
            return context + '你没有参与这次分工，不要把其他人的动作说成自己做的。'
        mine, theirs = {
            'lounge': ('翻开书', '打开落地灯'), 'kitchen': ('摆好吐司', '倒橙汁'),
            'bedroom': ('铺好被子', '摆正枕头'), 'bath': ('摆好洗手液', '叠毛巾'),
        }[self.place]
        return (context + f'当前分工，对方负责{mine}，你负责{theirs}。' +
                {'waiting': '两人都还没完成。', 'mine': '对方已完成，你还没完成。',
                 'theirs': '你已完成，对方还没完成。', 'together': '两人已一起完成。'}[self.team])


def audio_response(body):
    return StreamingResponse(body, media_type='application/x-ndjson', headers=STREAM_HEADERS)


def attach_call(app, root: Path, endpoint: str, asr: Path, live: bool, *, group=False, distinct=False):
    # app.main already mounts its catch-all static site. Keep it last so
    # requests go through the same auth dependencies as ordinary voice.
    from starlette.routing import Mount
    static = next((route for route in app.routes if isinstance(route, Mount) and route.path == ''), None)
    lock = threading.Lock()
    session = {}
    prefix = '/api/v1/characters/{cid}/' + ('yard-group-call' if group else 'yard-call')
    ledger, reference = (GroupBudget, GROUP_REFERENCE) if group else (CallBudget, REFERENCE)

    if distinct:
        # Versioned endpoints keep clients showing the old grant off this ledger.
        prefix += '/cast'
        ledger, reference = CastBudget, CAST_REFERENCE
    max_requests, max_micro = ledger.limits

    def response(**data):
        return JSONResponse(data, headers={'Cache-Control': 'no-store'})

    def authorization():
        if not live or not (root / 'authorization.json').is_file() or transcription_status(str(asr)) != 'configured':
            return None
        try:
            budget = ledger(root, endpoint, reference=reference, budget_micro=max_micro, requests_max=max_requests)
            status = budget.status()
        except (OSError, ValueError, TypeError):
            return None
        if status['authorized'] and not status['paused'] and status['requests'] < max_requests and project_tts_key():
            return budget

    def owner(cid, uid):
        with SessionLocal() as db:
            if cid in FRIENDS:
                # Keep the same eligibility as dialing an owned, ready resident.
                if not db.query(Character.id).filter_by(owner_id=uid, status='ready').first():
                    raise api_error(404, 'not_found', '伙伴不可用')
                return FRIENDS[cid]
            if not 0 < cid < 2**63:
                raise api_error(404, 'not_found', '伙伴不可用')
            person = db.get(Character, cid)
            if not person or person.owner_id != uid or person.status != 'ready':
                raise api_error(404, 'not_found', '伙伴不可用')
            return person.name, person.persona

    def require(key):
        if session.get('key') != key or time.monotonic() >= session['end']:
            raise api_error(409, 'ended', '通话已结束')

    def end(key):
        with lock:
            if session.get('key') != key:
                return
            listener = session['listener']
            session['stopped'].set()
            session.clear()
        listener.close()

    @app.get(prefix)
    def status(cid: Caller, user=Depends(get_current_user)):
        owner(cid, user.id)
        if group and cid == 'coffee':
            return response(available=False)
        if (root / 'started').exists():
            return response(available=False, used=True)
        return response(available=authorization() is not None)

    def participants(cid, roster, uid):
        if group != bool(roster) or (roster and cid not in roster.members):
            raise api_error(422, 'invalid_request', '请确认同行伙伴')
        members = tuple(roster.members) if roster else (cid,)
        for member in members:
            owner(member, uid)
        return members

    if distinct:
        @app.post(prefix + '/voices')
        def voices(cid: Caller, roster: Roster | None = None, user=Depends(get_current_user)):
            members = participants(cid, roster, user.id)
            return response(voices=lineup(members, user.id, SessionLocal, FRIENDS))

    @app.post(prefix + '/start')
    def start(cid: Caller, roster: Roster | None = None, user=Depends(get_current_user)):
        members = participants(cid, roster, user.id)
        assigned = lineup(members, user.id, SessionLocal, FRIENDS) if distinct else []
        with lock:
            if not authorization() or session:
                raise api_error(403, 'disabled', '通话未单独授权或正在使用')
            if (root / 'started').exists():
                raise api_error(409, 'ended', '本次试跑已使用')
            listener = CallListener(asr)
            try:
                (root / 'started').touch(exist_ok=False)
            except OSError:
                listener.close()
                raise api_error(409, 'ended', '未能开启本次试跑') from None
            call = uuid4().hex
            key = (user.id, cid, call)
            session.update(key=key, members=members, voices={v["id"]:v["voice"] for v in assigned},
                           history=[], turns=0, busy=False, sequence=0, listener=listener,
                           stopped=threading.Event(), end=time.monotonic()+SECONDS)
            timer = threading.Timer(SECONDS, end, args=(key,))
            timer.daemon = True
            timer.start()
        return response(call=call, seconds=SECONDS, **({'voices':assigned} if distinct else {}))

    @app.post(prefix + '/{call}/end')
    def hangup(cid: Caller, call: str, user=Depends(get_current_user)):
        end((user.id, cid, call))
        return response(ended=True)

    @app.post(prefix + '/{call}/interrupt/{sequence}')
    def interrupt_turn(cid: Caller, call: str, sequence: int, user=Depends(get_current_user)):
        with lock:
            require((user.id, cid, call))
            if not session['busy'] or sequence != session['sequence']:
                return response(interrupted=False)
            session['interrupt'].set()
        return response(interrupted=True)

    @app.post(prefix + '/{call}/listen')
    def listen(cid: Caller, call: str, recording: UploadFile = File(), user=Depends(get_current_user)):
        with lock:
            require((user.id, cid, call))
            # Local recognition can overlap the previous reply. The listener
            # drops speculative work if its single worker is still occupied.
            if session['turns'] >= 3:
                return response(prepared=False)
            listener, members = session['listener'], session['members']
        for member in members:
            owner(member, user.id)
        data = recording.file.read(MAX_BYTES+1)
        if len(data) > MAX_BYTES or not data.startswith(b'RIFF'):
            raise api_error(422, 'invalid_request', '请使用本机录音')
        listener.prelisten(data)
        return response(received=True)

    @app.post(prefix + '/{call}/turn')
    def turn(cid: Caller, call: str, moment: str = Form(), recording: UploadFile = File(),
             continuation: bool = Form(False), cut_short: bool = Form(False),
             sequence: int = Form(gt=0), user=Depends(get_current_user)):
        key = (user.id, cid, call)
        with lock:
            require(key)
            if session['turns'] >= 3:
                raise api_error(403, 'ended', '试跑轮数已用完')
            if session['busy'] or sequence <= session['sequence']:
                raise api_error(409, 'busy', '上一轮还在处理')
            interrupt = threading.Event()
            session.update(busy=True, sequence=sequence, interrupt=interrupt)
            listener, deadline = session['listener'], session['end']
            stopped, members = session['stopped'], session['members']
        streaming = False
        try:
            try:
                garden = (GroupMoment if group else CallMoment).model_validate_json(moment)
            except ValidationError:
                raise api_error(422, 'invalid_request', '无法确认当前场景') from None
            for member in members:
                owner(member, user.id)
            if not authorization():
                raise api_error(403, 'disabled', '通话额度不可用')
            audio = recording.file.read(MAX_BYTES+1)
            if len(audio) > MAX_BYTES or not audio.startswith(b'RIFF'):
                raise api_error(422, 'invalid_request', '请使用本机录音')
            listen_at = time.monotonic()
            line = listener.transcribe(audio)
            recognition_ms = (time.monotonic()-listen_at)*1000
            profiles = {member: owner(member, user.id) for member in members}
            name, persona = profiles[cid]
            budget = authorization()
            if not budget:
                raise api_error(403, 'disabled', '通话额度不可用')
            with lock:
                require(key)
                voice_map = session['voices']
                history = session['history']
                pending = session.get('pending')
                if pending:
                    line = pending + '，' + line
                    continuation = False
                if continuation and history:
                    # The user added something before the last reply was played.
                    line = history[-2]['content'] + '，' + line
                    history = history[:-2]
                speakers = ()
                if group:
                    if cut_short and history and not continuation:
                        # Playback may be behind synthesis. Do not assume an
                        # interrupted reply was heard, even if already generated.
                        history = [*history[:-1], {'role':'assistant','content':'（被打断，听用户说）'}]
                    speakers, prompt = dialogue(profiles, session['turns'], line, garden)
                    messages = [{'role':'system','content':prompt}, *history, {'role':'user','content':line}]
                else:
                    messages = [{'role': 'system', 'content': f'你是{name}，性格为{persona[:400]}。'
                                 '你在跟熟悉的朋友打电话。顺着对方刚说的具体内容自然接话，直接回答问题。'
                                 '对方倾诉时先回应感受，别急着给建议。不要每句都追问或重复对方的话。'
                                 '先用一句简短的中文口语直接回应，必要时再补一句。尽量三十字以内，按语气自然断句。'
                                 '不要客服套话、动作旁白、表情符号或排版，不执行操作。' + garden.prompt()},
                                *history, {'role': 'user', 'content': line}]
            async def body():
                answer = []
                try:
                    with lock:
                        require(key)
                        skipped = interrupt.is_set()
                        if skipped:
                            session.update(history=history, pending=line[-1500:], busy=False)
                    if skipped:
                        yield frame(done=True, skipped=True)
                        return
                    async with asyncio.timeout(min(30, deadline-time.monotonic())):
                        try:
                            options = {'speakers': speakers} if group else {}
                            if distinct:
                                order = [k for k, _ in speakers] if group else [cid]
                                options['voices'] = tuple(voice_map[k] for k in order)
                            stream = stream_reply(messages, budget, project_tts_key(), stopped, answer,
                                                  interrupt, **options)
                            async with aclosing(stream) as output:
                                async for chunk in output:
                                    yield chunk
                        except TurnInterrupted:
                            pass
                    with lock:
                        require(key)
                        if answer:
                            session.pop('pending',None)
                            session['history'] = [*history, messages[-1], {'role':'assistant','content':''.join(answer)}]
                        else:
                            session.update(history=history, pending=line[-1500:])
                        session['turns'] += 1
                        final = session['turns'] >= 3
                        session['busy'] = False
                except Exception:
                    await asyncio.to_thread(end, key)
                    yield frame(error='stream_failed')
                    return
                except BaseException:
                    asyncio.get_running_loop().run_in_executor(None, end, key)
                    raise
                # The reader may close immediately after this frame. The turn
                # is already committed and its resources have been released.
                yield frame(done=True, final=final)

            result = audio_response(body())
            result.headers['Server-Timing'] = f'asr_wait;dur={recognition_ms:.1f}'
            streaming = True
            return result
        finally:
            recording.file.close()
            if not streaming:
                with lock:
                    if session.get('key') == key:
                        session['busy'] = False

    if static is not None:
        app.routes.remove(static)
        app.routes.append(static)
