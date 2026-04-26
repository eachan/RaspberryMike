"""Typed JSON blobs in KVStore."""

from __future__ import annotations

import json
from typing import Any, TypeVar

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import KVStore

T = TypeVar("T")


async def kv_get(session: AsyncSession, key: str, default: T) -> T:
    row = await session.get(KVStore, key)
    if row is None:
        return default
    raw = row.value
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return default
    try:
        return json.loads(raw)  # type: ignore[no-any-return]
    except json.JSONDecodeError:
        return default


async def kv_set(session: AsyncSession, key: str, value: Any) -> None:
    row = await session.get(KVStore, key)
    blob = json.dumps(value)
    if row is None:
        session.add(KVStore(key=key, value=blob))
    else:
        row.value = blob
    await session.commit()
