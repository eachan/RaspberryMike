from __future__ import annotations

import json
import os
import shutil
import subprocess
from datetime import datetime, timezone
from uuid import uuid4
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, Depends, File, HTTPException, UploadFile
from openai import OpenAI
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.kv import kv_get, kv_set
from app.models import LeaseChunk
from app.schemas import (
    ChatRequest,
    ChatResponse,
    ContractorDispatch,
    ContractorResponse,
    LeaseDashboard,
    MaintenanceJob,
    MaintenanceJobCreate,
    MaintenanceJobList,
    MaintenanceJobPatch,
    MaintenanceSummary,
    PublicSettings,
    Secrets,
    SensorSnapshot,
    ServiceStatus,
    StatusBoard,
    UtilitiesDashboard,
)
from app.services.maintenance_dispatch import apply_job_patch, build_maintenance_job
from app.services.dashboards import (
    build_lease_dashboard,
    build_maintenance_costs,
    build_maintenance_view,
    build_temperature_status_lines,
    build_utilities_dashboard,
    fetch_public_ip,
)
from app.services.hardware import hardware_hub
from app.services.lease_document import clip_text_for_llm, document_to_text
from app.services.openai_service import chat_with_morgan, embed_texts, extract_lease_profile
from app.services.runtime import runtime_signals
from app.services.settings_cache import update_cache

router = APIRouter(prefix="/api")


def _deep_merge_dict(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    for key, value in patch.items():
        if isinstance(value, dict):
            existing = base.get(key)
            if isinstance(existing, dict):
                _deep_merge_dict(existing, value)
            else:
                base[key] = value
        else:
            base[key] = value
    return base


async def _load_public(session: AsyncSession) -> PublicSettings:
    raw = await kv_get(session, "public_settings", PublicSettings().model_dump())
    return PublicSettings.model_validate(raw)


async def _load_secrets(session: AsyncSession) -> Secrets:
    raw = await kv_get(session, "secrets", Secrets().model_dump())
    return Secrets.model_validate(raw)


async def _persist_public(session: AsyncSession, public: PublicSettings) -> None:
    await kv_set(session, "public_settings", public.model_dump(mode="json"))
    secrets = await _load_secrets(session)
    update_cache(public, secrets)


async def _persist_secrets(session: AsyncSession, secrets: Secrets) -> None:
    await kv_set(session, "secrets", secrets.model_dump(mode="json"))
    public = await _load_public(session)
    update_cache(public, secrets)


async def _load_maintenance_jobs(session: AsyncSession) -> list[MaintenanceJob]:
    raw = await kv_get(session, "maintenance_jobs", [])
    if not isinstance(raw, list):
        return []
    jobs: list[MaintenanceJob] = []
    for item in raw:
        try:
            jobs.append(MaintenanceJob.model_validate(item))
        except Exception:
            continue
    return jobs


async def _save_maintenance_jobs(session: AsyncSession, jobs: list[MaintenanceJob]) -> None:
    await kv_set(session, "maintenance_jobs", [j.model_dump(mode="json") for j in jobs])


@router.get("/settings", response_model=PublicSettings)
async def get_settings_api(session: AsyncSession = Depends(get_session)):
    return await _load_public(session)


@router.put("/settings", response_model=PublicSettings)
async def put_settings_api(payload: dict[str, Any], session: AsyncSession = Depends(get_session)):
    current = await _load_public(session)
    merged = _deep_merge_dict(current.model_dump(mode="json"), payload)
    public = PublicSettings.model_validate(merged)
    await _persist_public(session, public)
    return public


@router.put("/settings/secrets", response_model=dict)
async def put_secrets_api(
    body: dict[str, Any] = Body(default_factory=dict),
    session: AsyncSession = Depends(get_session),
):
    current = await _load_secrets(session)
    data = current.model_dump()
    if "openai_api_key" in body:
        v = body.get("openai_api_key")
        data["openai_api_key"] = "" if v is None else str(v).strip()
    secrets = Secrets.model_validate(data)
    await _persist_secrets(session, secrets)
    return {"ok": True, "openai_api_key_set": bool(secrets.openai_api_key)}


@router.get("/settings/secrets/masked")
async def get_secret_mask(session: AsyncSession = Depends(get_session)):
    sec = await _load_secrets(session)
    return {"openai_api_key_set": bool(sec.openai_api_key)}


@router.post("/lease/upload", response_model=PublicSettings)
async def upload_lease(
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_session),
):
    raw_name = file.filename or "lease.pdf"
    safe_name = Path(raw_name).name
    if not safe_name.lower().endswith((".pdf", ".docx")):
        raise HTTPException(status_code=400, detail="Upload a .pdf or .docx file.")

    settings = get_settings()
    upload_dir = settings.data_dir / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    dest = upload_dir / safe_name
    try:
        with dest.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        text = document_to_text(dest)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not read document: {exc}") from exc

    clipped = clip_text_for_llm(text)
    if len(clipped.strip()) < 40:
        raise HTTPException(
            status_code=422,
            detail=(
                "Very little text was extracted from this file. "
                "Scanned/image-only PDFs need OCR—export a text PDF or Word document, then try again."
            ),
        )

    secrets = await _load_secrets(session)
    public_preview = await _load_public(session)
    api_key = (secrets.openai_api_key or os.environ.get("OPENAI_API_KEY", "")).strip() or None
    try:
        profile = extract_lease_profile(
            clipped,
            api_key=api_key,
            model=public_preview.ai.model,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Lease parsing failed: {exc}") from exc

    profile.raw_document_name = safe_name
    public = await _load_public(session)
    public.lease = profile
    await _persist_public(session, public)

    try:
        await session.execute(delete(LeaseChunk))
        chunks = [c.strip() for c in text.split("\n\n") if len(c.strip()) > 40][:40]
        embeddings = embed_texts(chunks, api_key=api_key) if chunks else []
        for chunk, emb in zip(chunks, embeddings):
            session.add(LeaseChunk(text=chunk, embedding=json.dumps(emb)))
        await session.commit()
    except Exception:
        await session.rollback()

    return await _load_public(session)


@router.get("/lease/dashboard", response_model=LeaseDashboard)
async def lease_dashboard(session: AsyncSession = Depends(get_session)):
    public = await _load_public(session)
    motion_path = get_settings().data_dir / "motion_events.json"
    return build_lease_dashboard(public, motion_path)


@router.get("/maintenance/summary", response_model=MaintenanceSummary)
async def maintenance_summary(session: AsyncSession = Depends(get_session)):
    public = await _load_public(session)
    frame = hardware_hub.read_frame()
    tasks, risks = build_maintenance_view(public, frame)
    costs = build_maintenance_costs(risks, public)
    temps = build_temperature_status_lines(frame)
    return MaintenanceSummary(tasks=tasks, risks=risks, costs=costs, **temps)


@router.get("/utilities/dashboard", response_model=UtilitiesDashboard)
async def utilities_dashboard(session: AsyncSession = Depends(get_session)):
    public = await _load_public(session)
    board = build_utilities_dashboard(public)
    board.public_ip = await fetch_public_ip()
    return board


def _mic_event_badges() -> list[str]:
    badges: list[str] = []
    if runtime_signals.pet_sound_hint:
        badges.append("Dog / pet vocal detected")
    if runtime_signals.smoke_chirp:
        badges.append("Smoke-band audio pattern")
    return badges


@router.get("/sensors/live", response_model=SensorSnapshot)
async def sensors_live():
    frame = hardware_hub.read_frame()
    return SensorSnapshot(
        ts=datetime.now(timezone.utc),
        pir_motion=frame.pir_motion,
        temperature_c=frame.temperature_c,
        water_temperature_c=frame.water_temperature_c,
        humidity_pct=frame.humidity_pct,
        pressure_hpa=frame.pressure_hpa,
        mic_level_rms=runtime_signals.mic_rms,
        wake_transcript=runtime_signals.last_wake_transcript,
        smoke_chirp_detected=runtime_signals.smoke_chirp,
        pet_sound_hint=runtime_signals.pet_sound_hint,
        flow_pulses_last_hour=frame.flow_pulses_last_hour,
        mic_event_badges=_mic_event_badges(),
    )


@router.get("/status/services", response_model=StatusBoard)
async def status_services(session: AsyncSession = Depends(get_session)):
    frame = hardware_hub.read_frame()
    services: list[ServiceStatus] = []
    services.append(ServiceStatus(name="Web service", healthy=True, detail="FastAPI responding"))
    sec = await _load_secrets(session)
    llm_ok = False
    llm_detail = "API key missing"
    if sec.openai_api_key or os.environ.get("OPENAI_API_KEY"):
        try:
            client = OpenAI(api_key=sec.openai_api_key or os.environ.get("OPENAI_API_KEY"))
            client.models.list()
            llm_ok = True
            llm_detail = "Model online - inference available"
        except Exception as exc:
            llm_detail = str(exc)
    services.append(ServiceStatus(name="LLM connectivity", healthy=llm_ok, detail=llm_detail))
    db_path = get_settings().data_dir / "app.db"
    services.append(
        ServiceStatus(
            name="Database",
            healthy=db_path.exists(),
            detail=str(db_path),
        )
    )
    mic_base = runtime_signals.last_audio_note or "Mic worker idle"
    mic_detail = f"{mic_base} · RMS {runtime_signals.mic_rms:.4f}"
    mic_ok = "unavailable" not in (mic_base or "").lower()
    services.append(ServiceStatus(name="Microphone worker", healthy=mic_ok, detail=mic_detail))
    if hardware_hub.pir_ready:
        pir_read = "motion" if frame.pir_motion else "still"
        pir_detail = f"Motion sensor active · reading: {pir_read}"
    else:
        pir_detail = "Simulated / unavailable (no PIR on GPIO)"
    services.append(ServiceStatus(name="PIR sensor", healthy=True, detail=pir_detail))
    if hardware_hub.climate_ready:
        parts = ["BME280 active"]
        if frame.temperature_c is not None:
            parts.append(f"T {frame.temperature_c:.1f}°C")
        if frame.humidity_pct is not None:
            parts.append(f"RH {frame.humidity_pct:.0f}%")
        if frame.pressure_hpa is not None:
            parts.append(f"{frame.pressure_hpa:.0f} hPa")
        bme_detail = " · ".join(parts)
    else:
        bme_detail = hardware_hub.climate_init_error or "Simulated / unavailable (no BME280 on I2C)"
    services.append(
        ServiceStatus(name="Climate sensor", healthy=hardware_hub.climate_ready, detail=bme_detail)
    )
    sensors = SensorSnapshot(
        ts=datetime.now(timezone.utc),
        pir_motion=frame.pir_motion,
        temperature_c=frame.temperature_c,
        water_temperature_c=frame.water_temperature_c,
        humidity_pct=frame.humidity_pct,
        pressure_hpa=frame.pressure_hpa,
        mic_level_rms=runtime_signals.mic_rms,
        wake_transcript=runtime_signals.last_wake_transcript,
        smoke_chirp_detected=runtime_signals.smoke_chirp,
        pet_sound_hint=runtime_signals.pet_sound_hint,
        flow_pulses_last_hour=frame.flow_pulses_last_hour,
        mic_event_badges=_mic_event_badges(),
    )
    settings = get_settings()
    if settings.ds18b20_enabled:
        wu = frame.water_temperature_c
        slave = hardware_hub.ds18b20_slave_id
        ds_ok = wu is not None
        if ds_ok:
            ds_detail = f"DS18B20 @ {slave or '28-*'}: {wu:.2f} °C"
        else:
            ds_detail = (
                "No 1-Wire slave — GPIO4 data + GND + 3V3 with 4.7kΩ to 3V3; "
                "dtoverlay=w1-gpio,gpiopin=4; reboot; see /sys/bus/w1/devices/"
            )
        services.append(ServiceStatus(name="DS18B20 (water/probe)", healthy=ds_ok, detail=ds_detail))
    else:
        services.append(
            ServiceStatus(
                name="DS18B20 (water/probe)",
                healthy=True,
                detail="Disabled (set DS18B20_ENABLED=true to read 1-Wire probe).",
            )
        )
    return StatusBoard(services=services, sensors=sensors)


@router.post("/services/{unit}/restart")
async def restart_service(unit: str):
    try:
        proc = subprocess.run(
            ["sudo", "systemctl", "restart", unit],
            capture_output=True,
            text=True,
            timeout=30,
        )
        return {"code": proc.returncode, "stdout": proc.stdout, "stderr": proc.stderr}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/chat", response_model=ChatResponse)
async def chat_endpoint(payload: ChatRequest):
    messages = [m.model_dump() for m in payload.messages]
    reply = chat_with_morgan(messages)
    return ChatResponse(reply=reply)


@router.post("/contractor", response_model=ContractorResponse)
async def contractor_dispatch(payload: ContractorDispatch, session: AsyncSession = Depends(get_session)):
    public = await _load_public(session)
    case_number = f"MGC-{public.contractor_case_seq:05d}"
    public.contractor_case_seq += 1
    await _persist_public(session, public)
    message = (
        "A preferred vendor has been notified for: "
        f"{payload.summary}. Case {case_number} is open. "
        "You will receive scheduling details shortly."
    )
    return ContractorResponse(message=message, case_number=case_number)


@router.get("/maintenance/jobs", response_model=MaintenanceJobList)
async def list_maintenance_jobs(session: AsyncSession = Depends(get_session)):
    jobs = await _load_maintenance_jobs(session)

    def sort_key(j: MaintenanceJob) -> tuple[int, float]:
        terminal = j.status in ("completed", "cancelled")
        return (1 if terminal else 0, -j.opened_at.timestamp())

    return MaintenanceJobList(jobs=sorted(jobs, key=sort_key))


@router.post("/maintenance/jobs", response_model=MaintenanceJob)
async def create_maintenance_job(
    payload: MaintenanceJobCreate,
    session: AsyncSession = Depends(get_session),
):
    public = await _load_public(session)
    seq = public.contractor_case_seq
    case_number = f"MGC-{seq:05d}"
    work_order_id = f"WO-{datetime.now(timezone.utc).year}-{uuid4().hex[:6].upper()}"
    public.contractor_case_seq = seq + 1
    await _persist_public(session, public)
    job = build_maintenance_job(payload, case_number, work_order_id)
    jobs = await _load_maintenance_jobs(session)
    jobs.insert(0, job)
    await _save_maintenance_jobs(session, jobs)
    return job


@router.patch("/maintenance/jobs/{job_id}", response_model=MaintenanceJob)
async def patch_maintenance_job(
    job_id: str,
    patch: MaintenanceJobPatch,
    session: AsyncSession = Depends(get_session),
):
    jobs = await _load_maintenance_jobs(session)
    idx = next((i for i, j in enumerate(jobs) if j.id == job_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Work order not found")
    updated = apply_job_patch(jobs[idx], patch)
    jobs[idx] = updated
    await _save_maintenance_jobs(session, jobs)
    return updated


@router.get("/floorplan/view")
async def floorplan_view(session: AsyncSession = Depends(get_session)):
    public = await _load_public(session)
    return {"floorplan": public.floorplan, "lease_address": public.lease.address}


@router.get("/voice/last")
async def voice_last():
    return {
        "wake_transcript": runtime_signals.last_wake_transcript,
        "assistant_reply": runtime_signals.last_assistant_reply,
        "wake_at": runtime_signals.last_wake_at.isoformat() if runtime_signals.last_wake_at else None,
    }
