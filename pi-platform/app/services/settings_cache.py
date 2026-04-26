"""Thread-safe snapshot of persisted settings for workers and HTTP layer."""

from __future__ import annotations

from threading import Lock

from app.schemas import PublicSettings, Secrets

_lock = Lock()
_public = PublicSettings()
_secrets = Secrets()


def update_cache(public: PublicSettings, secrets: Secrets) -> None:
    global _public, _secrets
    with _lock:
        _public = public.model_copy(deep=True)
        _secrets = secrets.model_copy(deep=True)


def get_public() -> PublicSettings:
    with _lock:
        return _public.model_copy(deep=True)


def get_secrets() -> Secrets:
    with _lock:
        return _secrets.model_copy(deep=True)
