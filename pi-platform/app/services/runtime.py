"""In-process runtime flags shared between workers and HTTP handlers."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from threading import Lock


@dataclass
class RuntimeSignals:
    lock: Lock = field(default_factory=Lock)
    last_wake_transcript: str | None = None
    last_wake_at: datetime | None = None
    last_assistant_reply: str | None = None
    mic_rms: float = 0.0
    smoke_chirp: bool = False
    pet_sound_hint: bool = False
    last_audio_note: str | None = None


runtime_signals = RuntimeSignals()
