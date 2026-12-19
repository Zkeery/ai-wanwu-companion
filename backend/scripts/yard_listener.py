"""One offline, disposable speech recognizer per manually started yard call."""
from hashlib import sha256
from io import BytesIO
import multiprocessing
import os
from pathlib import Path
import threading
import time


def _short_window(features):
    """Trim only all-zero padding added by faster-whisper after log-mel extraction."""
    import numpy as np
    if features.ndim != 2 or features.shape[1] != 3000:
        return features
    # Keep at least 14 seconds of context. Longer speech keeps all frames,
    # rounded up to whole seconds plus one second of trailing padding.
    active = np.flatnonzero(np.any(features != 0, axis=0))
    if not active.size:
        return features
    stop = max(1400, ((int(active[-1]) // 100) + 2) * 100)
    if stop >= features.shape[1]:
        return features
    return np.ascontiguousarray(features[:, :stop])


def _call_model(base):
    class ShortUtteranceModel(base):
        short_windows = True

        def encode(self, features):
            if self.short_windows:
                window = _short_window(features)
                if window is not features:
                    try:
                        return super().encode(window)
                    except (RuntimeError, ValueError):
                        # Fixed-shape runtimes continue with the original encoder.
                        self.short_windows = False
            return super().encode(features)

    return ShortUtteranceModel


def _listen(pipe, model_path):
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
    try:
        from faster_whisper import WhisperModel
        from opencc import OpenCC
        model = _call_model(WhisperModel)(
            model_path, device='cpu', compute_type='float32',
            cpu_threads=min(6, os.cpu_count() or 2), num_workers=1, local_files_only=True)
        converter = OpenCC('t2s')
        pipe.send_bytes(b'ready')
        while True:
            audio = pipe.recv_bytes()
            segments, _ = model.transcribe(BytesIO(audio), language='zh', beam_size=1,
                temperature=0, condition_on_previous_text=False)
            line = converter.convert(''.join(segment.text for segment in segments)).strip()
            pipe.send_bytes(line[:500].encode())
            del audio, segments, line
    except Exception:
        # Never print audio, transcripts or worker exceptions into the server log.
        return
    finally:
        pipe.close()


class CallListener:
    def __init__(self, model_path: Path):
        context = multiprocessing.get_context('spawn')
        self.pipe, child = context.Pipe()
        self.process = context.Process(target=_listen, args=(child, str(model_path.resolve())), daemon=True)
        self.ready = False
        self.closed = threading.Event()
        self._lock = threading.Lock()
        self._draft = None
        try:
            self.process.start()
        except Exception:
            self.pipe.close()
            raise
        finally:
            child.close()

    def close(self):
        if self.closed.is_set():
            return
        self.closed.set()
        self._draft = None
        self.pipe.close()
        self.process.join(timeout=1)
        if self.process.is_alive():
            self.process.terminate()
            self.process.join(timeout=.5)
            if self.process.is_alive():
                self.process.kill()
                self.process.join(timeout=.5)

    def prelisten(self, data: bytes):
        # Opportunistic local work only. Never queue a second draft behind
        # a running inference, or send the text to the browser.
        if not self._lock.acquire(blocking=False):
            return
        try:
            self._draft = None
            if not self.closed.is_set():
                line = self._recognize(data)
                if not self.closed.is_set():
                    self._draft = (sha256(data).digest(), time.monotonic(), line)
        finally:
            self._lock.release()

    def transcribe(self, data: bytes) -> str:
        with self._lock:
            draft, self._draft = self._draft, None
            if (draft and not self.closed.is_set() and time.monotonic()-draft[1] < 3
                    and sha256(data).digest() == draft[0]):
                return draft[2]
            return self._recognize(data)

    def _recognize(self, data: bytes) -> str:
        from app.core.errors import api_error
        from app.services.voice import validate_audio
        if validate_audio(data) != 'audio/wav':
            raise api_error(422, 'invalid_request', '请使用本机录音')
        try:
            if not self.ready:
                if not self.pipe.poll(10) or self.pipe.recv_bytes() != b'ready':
                    raise TimeoutError()
                self.ready = True
            self.pipe.send_bytes(data)
            if not self.pipe.poll(20):
                raise TimeoutError()
            line = self.pipe.recv_bytes().decode()
        except (EOFError, ValueError, OSError, TypeError):
            # A timed-out worker may still have a reply in the pipe. Never
            # misattribute that reply to a later recording.
            self.close()
            raise api_error(503, 'transcription_unavailable', '本地语音识别中断') from None
        if not any(c.isalnum() for c in line):
            raise api_error(422, 'no_speech', '没听清，请再说一次')
        return line
