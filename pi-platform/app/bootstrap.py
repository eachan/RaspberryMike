"""Load persisted settings into the in-process cache used by workers."""

from __future__ import annotations

import os

from app.db import SessionLocal
from app.kv import kv_get
from app.schemas import PublicSettings, Secrets
from app.services.settings_cache import update_cache


async def initialize_app_state() -> None:
    async with SessionLocal() as session:
        public_raw = await kv_get(session, "public_settings", PublicSettings().model_dump())
        secrets_raw = await kv_get(session, "secrets", Secrets().model_dump())
        if not secrets_raw.get("openai_api_key") and os.environ.get("OPENAI_API_KEY"):
            secrets_raw["openai_api_key"] = os.environ.get("OPENAI_API_KEY", "")
        update_cache(
            PublicSettings.model_validate(public_raw),
            Secrets.model_validate(secrets_raw),
        )
