"""OpenAI helpers shared by chat, lease parsing, and audio."""

from __future__ import annotations

import io
import json
import os
import re
from datetime import date
from typing import Any

import numpy as np
import soundfile as sf
from openai import OpenAI

from app.schemas import LeaseProfile
from app.services.settings_cache import get_public, get_secrets


def transcribe_whisper(mono: np.ndarray, sr: int) -> str:
    key = get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")
    if not key or mono.size == 0:
        return ""
    buf = io.BytesIO()
    sf.write(buf, mono, sr, format="WAV", subtype="PCM_16")
    buf.seek(0)
    buf.name = "clip.wav"
    client = OpenAI(api_key=key)
    result = client.audio.transcriptions.create(model="whisper-1", file=buf)
    return (result.text or "").strip()


def chat_with_morgan(messages: list[dict[str, str]]) -> str:
    key = get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")
    if not key:
        return "Add an OpenAI API key in Settings → AI to enable Morgan."
    public = get_public()
    client = OpenAI(api_key=key)
    sys_msg = public.ai.assistant_prompt
    chat_messages = [{"role": "system", "content": sys_msg}, *messages]
    resp = client.chat.completions.create(
        model=public.ai.model,
        messages=chat_messages,
        temperature=0.4,
    )
    return (resp.choices[0].message.content or "").strip()


def _parse_llm_json_object(raw: str) -> dict[str, Any]:
    s = (raw or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s, flags=re.IGNORECASE)
        s = re.sub(r"\s*```\s*$", "", s)
    data = json.loads(s or "{}")
    return data if isinstance(data, dict) else {}


def _coerce_lease_float(v: Any) -> float:
    if v is None:
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        cleaned = re.sub(r"[^\d.]", "", v.replace(",", ""))
        try:
            return float(cleaned) if cleaned else 0.0
        except ValueError:
            return 0.0
    return 0.0


def _coerce_lease_int(v: Any, default: int = 1) -> int:
    if v is None:
        return default
    if isinstance(v, bool):
        return default
    if isinstance(v, int):
        return max(1, v)
    if isinstance(v, float):
        return max(1, int(round(v)))
    if isinstance(v, str):
        m = re.search(r"\d+", v)
        if m:
            return max(1, int(m.group(0)))
    return default


def extract_lease_profile(
    document_text: str,
    *,
    api_key: str | None = None,
    model: str | None = None,
) -> LeaseProfile:
    key = api_key or get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")
    if not key:
        raise RuntimeError("OpenAI API key missing — add it under Settings → AI, then try again.")
    client = OpenAI(api_key=key)
    public = get_public()
    use_model = model or public.ai.model
    user_content = document_text.strip()
    if not user_content:
        raise RuntimeError(
            "No readable text in the file. Scanned/image-only PDFs need OCR. Try exporting a text PDF or DOCX."
        )
    resp = client.chat.completions.create(
        model=use_model,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    "You extract residential lease metadata for a tenant app. "
                    "Return a single JSON object with exactly these keys:\n"
                    "- address: full premises / property address (string)\n"
                    "- resident_names: lessee(s) / tenant names, comma-separated if multiple (string)\n"
                    "- occupants_on_lease: number of people on the lease if stated, else 1 (integer)\n"
                    "- rent_amount: monthly rent in USD as a number only (no currency symbol). "
                    "If only annual rent is given, divide by 12 and round to two decimals.\n"
                    "- pets_on_lease: short summary, e.g. 'none', 'one cat', 'dogs allowed per addendum' (string)\n"
                    "- renewal_date: lease end date, renewal option deadline, or expiration as YYYY-MM-DD if found, "
                    "else null\n"
                    "- occupancy_start_date: lease commencement / move-in as YYYY-MM-DD if stated, else null\n"
                    "Do not include raw_document_name. Use null for unknown dates. "
                    "If a field is not in the document, use occupants1, rent 0, pets 'unknown'."
                ),
            },
            {"role": "user", "content": user_content[:32000]},
        ],
        temperature=0,
    )
    raw = resp.choices[0].message.content or "{}"
    data = _parse_llm_json_object(raw)
    def _parse_iso_date(val: Any) -> date | None:
        if not isinstance(val, str) or not val.strip():
            return None
        m = re.search(r"(\d{4}-\d{2}-\d{2})", val)
        if not m:
            return None
        try:
            return date.fromisoformat(m.group(1))
        except ValueError:
            return None

    renewal_date = _parse_iso_date(data.get("renewal_date"))
    occupancy_start_date = _parse_iso_date(data.get("occupancy_start_date"))
    pets = data.get("pets_on_lease", "none")
    if pets is None or str(pets).strip() == "":
        pets = "none"
    return LeaseProfile(
        address=str(data.get("address", "")).strip(),
        resident_names=str(data.get("resident_names", "")).strip(),
        occupants_on_lease=_coerce_lease_int(data.get("occupants_on_lease"), 1),
        rent_amount=_coerce_lease_float(data.get("rent_amount")),
        pets_on_lease=str(pets).strip(),
        renewal_date=renewal_date,
        occupancy_start_date=occupancy_start_date,
        raw_document_name="",
    )


def embed_texts(chunks: list[str], *, api_key: str | None = None) -> list[list[float]]:
    key = (api_key or get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")).strip()
    if not key:
        return []
    client = OpenAI(api_key=key)
    resp = client.embeddings.create(model="text-embedding-3-small", input=chunks)
    return [list(d.embedding) for d in resp.data]


def estimate_maintenance_costs(
    risks: list[tuple[str, str, float]],
    *,
    resident_years: float | None = None,
    illustrative_last_turn_date: str | None = None,
) -> dict[str, dict[str, float]]:
    """Ask the model for USD low/mid/high remediation bands per risk id.

    ``risks`` items are ``(id, title, current_likelihood_pct)``.
    """
    key = get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")
    if not key:
        return {}
    client = OpenAI(api_key=key)
    public = get_public()
    payload = [
        {"id": rid, "title": title, "current_likelihood_percent": round(pct, 1)}
        for rid, title, pct in risks
    ]
    ctx: dict[str, Any] = {}
    if resident_years is not None:
        ctx["approx_resident_years_at_unit"] = round(resident_years, 2)
    if illustrative_last_turn_date:
        ctx["illustrative_last_unit_turnover_date"] = illustrative_last_turn_date

    user_obj: dict[str, Any] = {"risks": payload}
    if ctx:
        user_obj["context"] = ctx

    resp = client.chat.completions.create(
        model=public.ai.model,
        response_format={"type": "json_object"},
        messages=[
            {
                "role": "system",
                "content": (
                    "Return JSON {\"costs\":{RISK_ID:{\"low\":number,\"mid\":number,\"high\":number}}} only. "
                    "Each RISK_ID must match an input risk \"id\" exactly (e.g. air_quality, freeze). "
                    "Values are plausible USD remediation cost bands for a US single-family home or apartment; "
                    "use context.approx_resident_years_at_unit and illustrative_last_unit_turnover_date when present "
                    "to calibrate wear and turnover-related scope. No prose outside JSON."
                ),
            },
            {"role": "user", "content": json.dumps(user_obj)},
        ],
        temperature=0.2,
    )
    raw = resp.choices[0].message.content or "{}"
    data = _parse_llm_json_object(raw)
    costs = data.get("costs", {})
    out: dict[str, dict[str, float]] = {}
    if isinstance(costs, dict):
        for rid, v in costs.items():
            if isinstance(v, dict):
                out[str(rid)] = {
                    "low": float(v.get("low", 0)),
                    "mid": float(v.get("mid", 0)),
                    "high": float(v.get("high", 0)),
                }
    return out


def weather_snippet(city_hint: str | None) -> str:
    key = get_secrets().openai_api_key or os.environ.get("OPENAI_API_KEY", "")
    if not key:
        return ""
    client = OpenAI(api_key=key)
    public = get_public()
    resp = client.chat.completions.create(
        model=public.ai.model,
        messages=[
            {
                "role": "system",
                "content": (
                    "Give a one sentence weather outlook for the resident. "
                    "If location unknown, give general seasonal advice for a US home."
                ),
            },
            {"role": "user", "content": f"Location hint: {city_hint or 'unknown'}"},
        ],
        temperature=0.5,
    )
    return (resp.choices[0].message.content or "").strip()
