"""Local yard trial only. Bounded text streaming and authenticated real-time synthesis."""
import asyncio
import hashlib
from base64 import b64decode
from contextlib import AsyncExitStack, aclosing
from contextvars import ContextVar
import json
import re
import time
from uuid import uuid4

from app.services.model_client import ModelClient
from scripts.yard_group import lines
from scripts.yard_voices import STYLES
from scripts.real_web_budget import Budget, MODELS

TEXT = 'qwen3.8-flash'
TTS = 'qwen3-tts-flash-realtime'
URL = 'wss://dashscope.aliyuncs.com/api-ws/v1/realtime?model=' + TTS
LIMIT = 80
RATE = 24000
CAST_DIRECTORY = 'voice-p53-cast-01'
CAST_REFERENCE = 'yard-p53-cast-01'
GROUP_DIRECTORY = 'voice-p52-group-01'
GROUP_REFERENCE = 'yard-p52-group-01'
TRIAL_DIRECTORY = 'voice-p44-serena-05'
REFERENCE = 'yard-p44-serena-stream-05'
active_budget = ContextVar('active_yard_call', default=None)
TERMS = dict(model=TEXT, voice='Serena', speech_model=TTS, speech_endpoint=URL,
             calls_max=1, seconds_max=90, text_requests_max=3, speech_sessions_max=3,
             speech_characters_max=LIMIT, manual_start=True, speech_confirmed=True)


class CallBudget(Budget):
    """Reserve both legs atomically before either transport can send anything."""
    limits = (6, 3500000)
    expected_reference = REFERENCE
    required_terms = TERMS
    text_id = speech_id = None

    def approval(self):
        digest = super().approval()
        raw = (self.root/'authorization.json').read_bytes()
        grant = json.loads(raw)
        if (hashlib.sha256(raw).hexdigest() != digest or self.reference != self.expected_reference or
                (self.requests_max, self.budget_micro) != self.limits or
                any(grant.get(k) != v for k, v in self.required_terms.items())):
            raise ValueError('serena_not_authorized')
        return digest

    @staticmethod
    def blocked(db):
        return bool(db.execute("SELECT 1 FROM calls WHERE outcome NOT IN ('succeeded','interrupted') LIMIT 1").fetchone()
                    or db.execute('SELECT 1 FROM stops').fetchone())

    def status(self):
        status = super().status()
        if status['paused']:
            with self.db() as db:
                status['paused'] = self.blocked(db)
        return status

    def reserve(self):
        digest = self.approval()
        text_id, speech_id = uuid4().hex, uuid4().hex
        charges = [(text_id, 'text', TEXT, MODELS[TEXT][1]), (speech_id, 'speech', TTS, 20000)]
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            old = db.execute('SELECT digest FROM authorization WHERE id=1').fetchone()
            count, used = db.execute("SELECT count(*),coalesce(sum(reserved_micro),0) FROM calls").fetchone()
            if (old and old[0] != digest) or self.blocked(db):
                raise ValueError('call_paused')
            texts = db.execute("SELECT count(*) FROM calls WHERE kind='text'").fetchone()[0]
            if texts >= 3 or count - texts >= self.required_terms['speech_sessions_max']:
                raise ValueError('budget_exhausted')
            if count+2 > self.requests_max or used+sum(c[3] for c in charges)>self.budget_micro:
                raise ValueError('budget_exhausted')
            db.execute('INSERT OR IGNORE INTO authorization VALUES (1,?)', (digest,))
            db.executemany("INSERT INTO calls (id,kind,model,reserved_micro,outcome,started_at) "
                           "VALUES (?,?,?,?,'unknown',?)", [(*row,time.time()) for row in charges])
        self.text_id, self.speech_id = text_id, speech_id
        self.pair = (text_id, speech_id)
        self.sessions = 1

    def mark_interrupted(self):
        # Only a deliberate interruption of this active pair is resumable.
        # Keep both reservations, including any leg still being generated.
        with self.db() as db:
            now = time.time()
            db.execute("UPDATE calls SET outcome='interrupted',finished_at=?,elapsed_ms=(?-started_at)*1000 "
                       "WHERE id IN (?,?) AND outcome='unknown'", (now,now,*self.pair))

    def claim(self, model, *, purpose=None):
        if model != TEXT or purpose or not self.text_id:
            raise ValueError('call_text_only')
        claim, self.text_id = self.text_id, None
        return claim

    def claim_speech(self):
        if not self.speech_id:
            raise ValueError('call_speech_only')
        claim, self.speech_id = self.speech_id, None
        return claim

    def response_receipt(self, call_id, data):
        # No provider envelope, audio, or transcript in the yard ledger.
        pass


class GroupBudget(CallBudget):
    expected_reference = GROUP_REFERENCE
    required_terms = dict(TERMS, group_call=True, participants_max=3, rounds_max=3)


class CastBudget(CallBudget):
    """One shared trial across solo/group routes. Charge additional speakers lazily."""
    limits = (12, 3620000)
    expected_reference = CAST_REFERENCE
    required_terms = {**GroupBudget.required_terms, 'voice': 'per_participant',
                      'voices': list(STYLES), 'speech_sessions_max': 9,
                      'sessions_per_turn': 3, 'shared_solo_group': True}

    def next_speech(self):
        digest = self.approval()
        if self.speech_id or self.sessions >= 3:
            raise ValueError('turn_limit')
        speech_id = uuid4().hex
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            old = db.execute('SELECT digest FROM authorization WHERE id=1').fetchone()
            last = db.execute("SELECT outcome FROM calls WHERE id=?", (self.pair[1],)).fetchone()
            if (not old or old[0] != digest or not last or last[0] != 'succeeded'
                    or db.execute("SELECT 1 FROM stops").fetchone()
                    or db.execute("SELECT 1 FROM calls WHERE id!=? AND outcome NOT IN "
                                  "('interrupted','succeeded')", (self.pair[0],)).fetchone()
                    or db.execute("SELECT 1 FROM calls WHERE id=? AND outcome NOT IN "
                                  "('unknown','succeeded')", (self.pair[0],)).fetchone()):
                raise ValueError('call_paused')
            count, used, speech = db.execute(
                "SELECT count(*),sum(reserved_micro),sum(kind='speech') FROM calls").fetchone()
            if count >= self.requests_max or speech >= 9 or used + 20000 > self.budget_micro:
                raise ValueError('budget_exhausted')
            db.execute("INSERT INTO calls (id,kind,model,reserved_micro,outcome,started_at) "
                       "VALUES (?,'speech',?,20000,'unknown',?)", (speech_id,TTS,time.time()))
        self.pair = (self.pair[0], speech_id)
        self.sessions += 1
        return speech_id


def frame(**fields):
    return (json.dumps(fields, separators=(',', ':'))+'\n').encode()


def speech_parts(chunks):
    # Keep control marks and stage directions out even across model token splits.
    closing = {'（':'）', '(' :')', '【':'】', '*':'*'}
    skip = None
    length = 0
    for chunk in chunks:
        part = ''
        for c in chunk:
            if length >= LIMIT:
                continue  # still drain the text stream for its final usage state
            if skip:
                if c == skip:
                    skip = None
            elif c in closing:
                skip = closing[c]
            elif not re.match(r'[\U0001f000-\U0001faff\ufe0f\u200d#_~“”"]', c):
                part += ' ' if c.isspace() else c
                length += 1
        if part.strip():
            yield part


def open_socket(key):
    from websockets.asyncio.client import connect

    class FixedEndpoint(connect):
        def process_redirect(self, exc):
            return exc

    return FixedEndpoint(URL, additional_headers={'Authorization':'Bearer '+key},
                         proxy=None, open_timeout=5, close_timeout=.4, max_size=1048576)


class TurnInterrupted(Exception):
    pass


async def stream_reply(messages, budget, key, stopped, answer, interrupt=None, *, speakers=(), voices=()):
    """Overlap the handshake with text generation. No HTTP retries or WS reconnect."""
    if voices:
        if (not isinstance(budget, CastBudget) or len(voices) != (len(speakers) or 1)
                or len(set(voices)) != len(voices) or len(voices) > 3
                or any(v not in STYLES for v in voices)):
            raise ValueError('invalid_voice_cast')
    elif isinstance(budget, CastBudget):
        raise ValueError('missing_voice_cast')
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()
    budget.reserve()
    speech_id = budget.claim_speech()
    spoken = asyncio.Event()
    speaker = None
    received = False

    def check_active():
        if stopped.is_set():
            raise RuntimeError('ended')
        if interrupt is not None and interrupt.is_set():
            raise TurnInterrupted()

    def generate():
        token = active_budget.set(budget)
        try:
            if stopped.is_set() or (interrupt and interrupt.is_set()):
                return
            chunks = ModelClient().chat_stream(messages, spoken=True)
            parts = (lines(speech_parts(c.replace('\n', '|') for c in chunks), speakers)
                     if speakers else speech_parts(chunks))
            for text in parts:
                if stopped.is_set() or (interrupt and interrupt.is_set()):
                    return
                loop.call_soon_threadsafe(queue.put_nowait, text)
            loop.call_soon_threadsafe(queue.put_nowait, None)
        except Exception:
            loop.call_soon_threadsafe(queue.put_nowait, False)
        finally:
            active_budget.reset(token)

    async def send(ws, kind, **values):
        check_active()
        await ws.send(json.dumps(dict(event_id=uuid4().hex, type=kind, **values), ensure_ascii=False))

    async def feed(ws, queued):
        nonlocal speaker, received
        # Start the first complete phrase as soon as it exists. Never commit
        # an empty tail, split a number, or issue overlapping syntheses.
        first = True
        pending = ''
        async def commit():
            spoken.clear()
            await send(ws, 'input_text_buffer.commit')
            await spoken.wait()

        while True:
            part = queued if queued is not None else await queue.get()
            if part is False:
                raise RuntimeError('text_failed')
            if part is None:
                if not any(c.isalnum() for c in ''.join(answer)):
                    raise RuntimeError('empty_text')
                if any(c.isalnum() for c in pending):
                    await send(ws, 'input_text_buffer.append', text=pending)
                    await commit()
                await send(ws, 'session.finish')
                return
            if speakers:
                speaker, name = speakers[len(answer)]
                received = False
                await send(ws, 'input_text_buffer.append', text=part)
                await commit()
                answer.append(f'{name}：{part}\n')
                if voices:
                    await send(ws, 'session.finish')
                    return
                continue
            answer.append(part)
            pending += part
            if first:
                for i, c in enumerate(pending):
                    if c not in '。！？；，!?':
                        continue
                    start = pending[:i+1]
                    if sum(ch.isalnum() for ch in start) < (4 if c == '，' else 2):
                        continue
                    await send(ws, 'input_text_buffer.append', text=start)
                    first = False
                    pending = pending[i+1:]
                    await commit()
                    break

    feeder = None
    async def synthesize(voice, queued):
        nonlocal feeder, received
        feeder = None
        received = False
        check_active()
        async with AsyncExitStack() as stack:
            # Interrupt a slow handshake too, before the first audio frame.
            opening = asyncio.create_task(stack.enter_async_context(open_socket(key)))
            try:
                while not opening.done():
                    check_active()
                    await asyncio.wait({opening}, timeout=.05)
                ws = opening.result()
            finally:
                if not opening.done():
                    opening.cancel()
                    await asyncio.gather(opening, return_exceptions=True)

            async def receive():
                while True:
                    check_active()
                    if feeder and feeder.done():
                        feeder.result()
                    try:
                        event = json.loads(await asyncio.wait_for(ws.recv(), .05))
                        break
                    except asyncio.TimeoutError:
                        continue
                check_active()
                if stopped.is_set() or event.get('type') == 'error':
                    raise RuntimeError('speech_failed')
                return event
            if (await receive()).get('type') != 'session.created':
                raise RuntimeError('invalid_session')
            await send(ws, 'session.update', session=dict(mode='commit',voice=voice,
                       language_type='Chinese',response_format='pcm',sample_rate=RATE))
            updated = await receive()
            config = updated.get('session', {})
            if (updated.get('type') != 'session.updated' or config.get('voice') != voice
                    or config.get('response_format','pcm') != 'pcm' or config.get('sample_rate', RATE) != RATE):
                raise RuntimeError('invalid_voice')
            feeder = asyncio.create_task(feed(ws, queued))
            size = 0
            while True:
                if feeder.done():
                    feeder.result()
                event = await receive()
                kind = event.get('type')
                if kind == 'response.audio.delta':
                    pcm = b64decode(event['delta'], validate=True)
                    size += len(pcm)
                    if not pcm or len(pcm)%2 or size > RATE*2*30:
                        raise RuntimeError('invalid_pcm')
                    received = True
                    yield frame(pcm=event['delta'], **({'speaker': speaker} if speakers else {}))
                elif kind == 'response.done':
                    if event.get('response',{}).get('status') != 'completed':
                        raise RuntimeError('speech_incomplete')
                    if speakers and not received:
                        raise RuntimeError('missing_speaker_audio')
                    spoken.set()
                elif kind == 'session.finished':
                    if not size or not feeder.done():
                        raise RuntimeError('truncated')
                    await feeder
                    return

    producer = asyncio.create_task(asyncio.to_thread(generate))
    success = interrupted = False
    try:
        queued = None
        while True:
            voice = voices[len(answer)] if voices else 'Serena'
            async with aclosing(synthesize(voice, queued)) as stream:
                async for packet in stream:
                    yield packet
            budget.settle(speech_id, 'succeeded', 101)
            speech_id = None
            if not (voices and speakers):
                break
            # Wait for an actual second/third contribution before reserving
            # or opening another socket. Only its own text goes to that socket.
            while True:
                check_active()
                try:
                    queued = await asyncio.wait_for(queue.get(), .05)
                    break
                except asyncio.TimeoutError:
                    continue
            if queued is None:
                break
            if queued is False or len(answer) >= len(voices):
                raise RuntimeError('text_failed')
            check_active()
            speech_id = budget.next_speech()
        await producer
        success = True
    except TurnInterrupted:
        interrupted = True
        budget.mark_interrupted()
        raise
    finally:
        if not success and not interrupted:
            stopped.set()
        for task in (feeder, producer):
            if task:
                task.cancel()
        await asyncio.gather(*(t for t in (feeder,producer) if t), return_exceptions=True)
        if not interrupted and speech_id:
            budget.settle(speech_id, 'failed', None)
