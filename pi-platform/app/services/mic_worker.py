"""USB microphone processing: RMS metering, wake phrase via Whisper, heuristics."""

from __future__ import annotations

import re
import threading
import time
from datetime import datetime, timezone

import numpy as np

from app.services.openai_service import chat_with_morgan, transcribe_whisper
from app.services.runtime import runtime_signals

PET_RE = re.compile(r"\b(bark|barking|woof|dog|puppy|meow|cat|kitten|hiss)\b", re.I)
WAKE_RE = re.compile(r"hey\s+morgan", re.I)


def _smoke_band_ratio(block: np.ndarray, sr: int) -> float:
    if block.size < 1024:
        return 0.0
    window = np.hanning(block.size) * block
    spec = np.abs(np.fft.rfft(window))
    freqs = np.fft.rfftfreq(block.size, d=1.0 / sr)
    band = (freqs >= 3000) & (freqs <= 5000)
    if not np.any(band):
        return 0.0
    peak_band = float(spec[band].max())
    peak_all = float(spec.max()) + 1e-9
    return peak_band / peak_all


class MicWorker(threading.Thread):
    def __init__(self) -> None:
        super().__init__(daemon=True)
        self._stop = threading.Event()

    def stop(self) -> None:
        self._stop.set()

    def run(self) -> None:  # pragma: no cover - hardware
        try:
            import sounddevice as sd
        except Exception as exc:
            msg = str(exc)
            hint = ""
            if "portaudio" in msg.lower():
                hint = " — install system library: sudo apt install libportaudio2"
            runtime_signals.last_audio_note = f"sounddevice unavailable: {msg}{hint}"
            return

        sr = 16000
        hop = int(sr * 0.5)
        history = np.zeros(sr * 8, dtype=np.float32)
        cooldown = 0.0
        runtime_signals.last_audio_note = "mic polling"
        while not self._stop.is_set():
            try:
                chunk = sd.rec(hop, samplerate=sr, channels=1, dtype="float32")
                sd.wait()
                mono = chunk[:, 0].astype(np.float32, copy=False)
                rms = float(np.sqrt(np.mean(np.square(mono))) + 1e-9)
                runtime_signals.mic_rms = rms
                ratio = _smoke_band_ratio(mono, sr)
                if ratio > 0.45 and rms > 0.01:
                    runtime_signals.smoke_chirp = True
                elif ratio < 0.2:
                    runtime_signals.smoke_chirp = False
                history = np.roll(history, -hop)
                history[-hop:] = mono
                now = time.time()
                if now < cooldown:
                    continue
                if rms > 0.03:
                    clip = history[-sr * 4 :].copy()
                    if np.max(np.abs(clip)) < 1e-4:
                        continue
                    text = transcribe_whisper(clip, sr)
                    if text:
                        if WAKE_RE.search(text):
                            runtime_signals.last_wake_transcript = text
                            runtime_signals.last_wake_at = datetime.now(timezone.utc)
                            tail = WAKE_RE.sub("", text).strip(" ,.:;")
                            if tail:
                                reply = chat_with_morgan([{"role": "user", "content": tail}])
                                runtime_signals.last_assistant_reply = reply
                        runtime_signals.pet_sound_hint = bool(PET_RE.search(text))
                    else:
                        runtime_signals.pet_sound_hint = False
                    cooldown = now + 6.0
            except Exception as exc:
                runtime_signals.last_audio_note = f"listen error: {exc}"
                time.sleep(1.0)
