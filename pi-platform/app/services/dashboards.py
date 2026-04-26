"""Aggregate dashboard views from persisted settings and live signals."""

from __future__ import annotations

import hashlib
import subprocess
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import httpx

from app.config import get_settings
from app.schemas import (
    CostBand,
    LeaseDashboard,
    MaintenanceCosts,
    MaintenanceRiskItem,
    MaintenanceTaskItem,
    PublicSettings,
    UtilitiesDashboard,
)
from app.services.hardware import hardware_hub, load_motion_events
from app.services.openai_service import estimate_maintenance_costs
from app.services.runtime import runtime_signals


def motion_recent(path: Path) -> bool:
    events = load_motion_events(path)
    cutoff = datetime.now(timezone.utc).timestamp() - 86400
    return any(e >= cutoff for e in events)


def renewal_state(renewal: date | None) -> tuple[Literal["red", "yellow", "green"], str]:
    if renewal is None:
        return "green", "Renewal date not set"
    today = date.today()
    delta = (renewal - today).days
    if delta < 0:
        return "red", "Lease expired"
    if delta <= 30:
        return "red", f"Renewal in {delta} days"
    if delta <= 60:
        return "yellow", f"Renewal in {delta} days"
    return "green", f"Renewal on {renewal.isoformat()}"


def pets_alignment(lease_pets: str, pet_hint: bool) -> tuple[bool, str]:
    lp = lease_pets.lower()
    expects_animals = any(word in lp for word in ("dog", "cat", "bird", "pet", "reptile", "animal"))
    if not expects_animals:
        if pet_hint:
            return False, "Lease lists no pets but pet-like sounds were inferred recently."
        return True, "No pets on lease; no pet sounds inferred."
    if pet_hint:
        return True, "Pets on lease and activity consistent with animals present."
    return True, "Pets on lease; no recent pet-like sounds captured (absence is not proof)."


def build_lease_dashboard(public: PublicSettings, motion_path: Path) -> LeaseDashboard:
    lease = public.lease
    motion = motion_recent(motion_path)
    occupants_est = lease.occupants_on_lease if motion else 0
    pets_ok, pets_note = pets_alignment(lease.pets_on_lease, runtime_signals.pet_sound_hint)
    renewal_color, renewal_label = renewal_state(lease.renewal_date)
    return LeaseDashboard(
        rent_ok=True,
        rent_total=lease.rent_amount,
        rent_note="Assumed current — rent system integration planned.",
        occupied_green=motion,
        occupied_note="Green when motion was detected in the last 24 hours.",
        occupants_estimated=occupants_est,
        occupants_lease=lease.occupants_on_lease,
        pets_ok=pets_ok,
        pets_note=pets_note,
        renewal_label=renewal_label,
        renewal_state=renewal_color,
    )


def _clamp_pct(x: float) -> float:
    return max(0.0, min(100.0, round(x, 1)))


def _days_overdue(due: datetime, now: datetime) -> float:
    if due >= now:
        return 0.0
    return (now - due).total_seconds() / 86400.0


def _severity_from_pct(p: float) -> Literal["info", "warn", "alert"]:
    if p >= 65.0:
        return "alert"
    if p >= 35.0:
        return "warn"
    return "info"


def build_temperature_status_lines(frame) -> dict[str, Any]:
    air = frame.temperature_c
    water = getattr(frame, "water_temperature_c", None)
    if air is not None:
        air_status = f"Air (BME280): {air:.1f} °C"
    else:
        air_status = "Air temperature: no reading (climate sensor offline or not configured)."
    if water is not None:
        water_status = f"Water / probe (DS18B20 1-Wire): {water:.1f} °C"
    else:
        water_status = (
            "Water / probe (DS18B20): no reading — enable 1-Wire on GPIO4 "
            "(dtoverlay=w1-gpio,gpiopin=4 in /boot/firmware/config.txt), reboot, and check /sys/bus/w1/devices/28-*."
        )
    return {
        "air_temperature_c": air,
        "water_temperature_c": water,
        "air_temperature_status": air_status,
        "water_temperature_status": water_status,
    }


def build_fixed_maintenance_risks(
    public: PublicSettings, frame, now: datetime
) -> list[MaintenanceRiskItem]:
    """Six fixed risk categories with heuristic likelihoods (0–100%) from sensors and maintenance prefs."""
    prefs = public.maintenance
    hum = frame.humidity_pct
    temp = frame.temperature_c
    flow = frame.flow_pulses_last_hour

    last_hvac = prefs.last_hvac_filter_change
    if last_hvac is None:
        hv_over = 45.0
    else:
        hv_due = last_hvac + timedelta(days=prefs.hvac_filter_interval_days)
        hv_over = _days_overdue(hv_due, now)

    last_smoke = prefs.last_smoke_battery_change
    if runtime_signals.smoke_chirp:
        sm_over = 120.0
    elif last_smoke is None:
        sm_over = 40.0
    else:
        sm_due = last_smoke + timedelta(days=prefs.smoke_battery_interval_days)
        sm_over = _days_overdue(sm_due, now)

    sensors_missing = hum is None and temp is None

    # Air quality (comfort / particulate proxy — no VOC chip)
    air_q = 14.0
    if sensors_missing:
        air_q += 28.0
    if hum is not None:
        air_q += max(0.0, (hum - 42.0) * 1.15)
    if temp is not None and (temp > 28.0 or temp < 17.0):
        air_q += 10.0
    air_q = _clamp_pct(air_q)

    # Freeze
    if temp is None:
        freeze = 22.0 if sensors_missing else 18.0
    else:
        freeze = max(0.0, min(95.0, (3.5 - temp) * 22.0))
    freeze = _clamp_pct(freeze)

    # Mold formation
    if hum is None:
        mold = 22.0 if sensors_missing else 16.0
    else:
        mold = max(5.0, min(95.0, (hum - 56.0) * 2.85))
    mold = _clamp_pct(mold)

    # Water escape (humidity + stagnation hint when flow meter enabled but idle)
    water_esc = 10.0
    if hum is not None:
        if hum > 82.0:
            water_esc += 38.0
        elif hum > 78.0:
            water_esc += 28.0
        elif hum > 72.0:
            water_esc += 14.0
    if public.hardware.flow_sensor_enabled and (flow is None or flow == 0):
        water_esc += 6.0
    wt = getattr(frame, "water_temperature_c", None)
    if wt is not None and wt >= 58.0:
        water_esc += min(18.0, (wt - 55.0) * 4.0)
    water_esc = _clamp_pct(water_esc)

    # Appliance failure (filters, batteries, humidity stress on equipment)
    appliance = _clamp_pct(
        16.0 + min(36.0, hv_over * 1.05) + min(32.0, sm_over * 0.75) + (10.0 if hum is not None and hum > 74.0 else 0.0)
    )

    # Mechanical (HVAC wear, high thermal load, extended filter neglect)
    mechanical = _clamp_pct(
        12.0 + min(42.0, hv_over * 1.35) + (12.0 if temp is not None and temp > 29.0 else 0.0)
    )

    rows: list[tuple[str, str, float, str]] = [
        (
            "air_quality",
            "Air quality",
            air_q,
            "Heuristic from humidity and temperature; add ventilation or filtration if elevated.",
        ),
        ("freeze", "Freeze", freeze, "Pipe and slab risk when indoor air approaches freezing."),
        ("mold", "Mold formation", mold, "Damp surfaces and sustained high humidity promote microbial growth."),
        ("water_escape", "Water escape", water_esc, "Hidden leaks often raise humidity before visible damage."),
        (
            "appliance_failure",
            "Appliance failure",
            appliance,
            "Higher when HVAC filter or smoke maintenance is overdue or humidity stresses equipment.",
        ),
        (
            "mechanical_failure",
            "Mechanical failure",
            mechanical,
            "Wear on HVAC and moving systems; rises when scheduled mechanical care is overdue.",
        ),
    ]

    out: list[MaintenanceRiskItem] = []
    for rid, title, pct, detail in rows:
        out.append(
            MaintenanceRiskItem(
                id=rid,
                title=title,
                detail=detail,
                severity=_severity_from_pct(pct),
                chance_pct=pct,
            )
        )
    return out


def build_maintenance_view(public: PublicSettings, frame) -> tuple[list[MaintenanceTaskItem], list[MaintenanceRiskItem]]:
    tasks: list[MaintenanceTaskItem] = []
    prefs = public.maintenance
    now = datetime.now(timezone.utc)
    last_hvac = prefs.last_hvac_filter_change
    if last_hvac is None:
        tasks.append(
            MaintenanceTaskItem(
                id="hvac_filter",
                title="Replace HVAC filter",
                due=now + timedelta(days=7),
                severity="warn",
                category="HVAC",
            )
        )
    else:
        due = last_hvac + timedelta(days=prefs.hvac_filter_interval_days)
        severity: Literal["info", "warn", "alert"] = "info"
        if due < now:
            severity = "alert"
        elif due < now + timedelta(days=14):
            severity = "warn"
        tasks.append(
            MaintenanceTaskItem(
                id="hvac_filter",
                title="Replace HVAC filter",
                due=due,
                severity=severity,
                category="HVAC",
            )
        )

    last_smoke = prefs.last_smoke_battery_change
    if runtime_signals.smoke_chirp:
        tasks.append(
            MaintenanceTaskItem(
                id="smoke_battery",
                title="Replace smoke alarm batteries",
                due=now,
                severity="alert",
                category="Safety",
            )
        )
    elif last_smoke is None:
        tasks.append(
            MaintenanceTaskItem(
                id="smoke_battery",
                title="Replace smoke alarm batteries",
                due=now + timedelta(days=30),
                severity="info",
                category="Safety",
            )
        )
    else:
        due = last_smoke + timedelta(days=prefs.smoke_battery_interval_days)
        severity = "info"
        if due < now:
            severity = "alert"
        elif due < now + timedelta(days=30):
            severity = "warn"
        tasks.append(
            MaintenanceTaskItem(
                id="smoke_battery",
                title="Replace smoke alarm batteries",
                due=due,
                severity=severity,
                category="Safety",
            )
        )

    proactive: list[tuple[str, str, int, str]] = [
        ("gutters", "Clear gutters and downspouts", 180, "Exterior"),
        ("dryer_vent", "Clean dryer exhaust duct", 365, "Safety"),
        ("gfci_test", "Test GFCI / AFCI protective devices", 180, "Electrical"),
        ("supply_lines", "Inspect visible toilet and sink supply lines", 90, "Plumbing"),
        ("water_heater", "Flush water heater sediment (or per manufacturer)", 365, "Plumbing"),
        ("attic_peek", "Peek in attic / crawl for daylight, stains, or pests", 120, "Structure"),
    ]
    for pid, title, interval_days, cat in proactive:
        yday = now.timetuple().tm_yday
        rem = max(7, interval_days - (yday % interval_days))
        p_due = now + timedelta(days=rem)
        tasks.append(
            MaintenanceTaskItem(
                id=pid,
                title=title,
                due=p_due,
                severity="info",
                category=cat,
            )
        )

    risks = build_fixed_maintenance_risks(public, frame, now)
    return tasks, risks


def _turnover_from_lease(
    lease,
    today: date,
    max_risk_pct: float,
) -> tuple[float, bool, date, float]:
    """Resident years, whether years are estimated, illustrative last turn date, turn likelihood %."""
    start = lease.occupancy_start_date
    if start is not None and start <= today:
        years = (today - start).days / 365.25
        estimated = False
    else:
        seed = int(hashlib.sha256(f"{lease.address}|{lease.resident_names}".encode("utf-8")).hexdigest()[:8], 16)
        years = 0.35 + (seed % 6200) / 1000.0
        estimated = True

    seed2 = int(hashlib.sha256(f"{lease.address}|unit_turn".encode("utf-8")).hexdigest()[:8], 16)
    days_ago = 480 + (seed2 % 720)
    last_turn = today - timedelta(days=days_ago)

    turn_pct = _clamp_pct(5.5 + min(78.0, years * 7.2) + min(14.0, max_risk_pct * 0.18))
    return round(years, 2), estimated, last_turn, turn_pct


def build_maintenance_costs(risks: list[MaintenanceRiskItem], public: PublicSettings) -> MaintenanceCosts:
    now = datetime.now(timezone.utc)
    today = now.date()
    max_pct = max((r.chance_pct for r in risks), default=0.0) if risks else 0.0
    resident_years, residency_estimated, last_turn, turn_pct = _turnover_from_lease(public.lease, today, max_pct)

    turnover_note = (
        "Last unit turnover date is illustrative (synthetic) for planning, not from public records. "
        + (
            "Resident tenure is estimated from your address and names until you set 'Occupancy since' on the lease."
            if residency_estimated
            else "Resident tenure uses your saved 'Occupancy since' date on the lease."
        )
    )

    if not risks:
        return MaintenanceCosts(
            bands={},
            turn_likelihood_pct=turn_pct,
            last_turn_date=last_turn,
            resident_years=resident_years,
            residency_estimated=residency_estimated,
            turnover_note=turnover_note,
        )

    risk_rows = [(r.id, r.title, float(r.chance_pct)) for r in risks]
    raw = estimate_maintenance_costs(
        risk_rows,
        resident_years=resident_years,
        illustrative_last_turn_date=last_turn.isoformat(),
    )
    bands: dict[str, CostBand] = {}
    for idx, risk in enumerate(risks):
        vals = raw.get(risk.id)
        if not isinstance(vals, dict):
            vals = raw.get(f"risk{idx}")
        if not isinstance(vals, dict):
            vals = {}
        low = float(vals.get("low", 0) or 0)
        mid = float(vals.get("mid", 0) or 0)
        high = float(vals.get("high", 0) or 0)
        if low <= 0 and mid <= 0 and high <= 0:
            low, mid, high = 150.0, 400.0, 900.0
        bands[risk.id] = CostBand(low=low, mid=mid, high=high, currency="USD")

    return MaintenanceCosts(
        bands=bands,
        turn_likelihood_pct=turn_pct,
        last_turn_date=last_turn,
        resident_years=resident_years,
        residency_estimated=residency_estimated,
        turnover_note=turnover_note,
    )


async def fetch_public_ip() -> str | None:
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get("https://api.ipify.org?format=json")
            data = resp.json()
            return str(data.get("ip"))
    except Exception:
        return None


def wifi_connected() -> bool:
    try:
        out = subprocess.check_output(["iwgetid", "-r"], stderr=subprocess.DEVNULL, timeout=2)
        return bool(out.strip())
    except Exception:
        try:
            out = subprocess.check_output(["nmcli", "-t", "-f", "STATE", "dev", "wifi"], timeout=2).decode()
            return "connected" in out.lower()
        except Exception:
            return True


def build_utilities_dashboard(public: PublicSettings) -> UtilitiesDashboard:
    settings = get_settings()
    last_flow = hardware_hub.last_flow_event_ts()
    water_on = True
    if public.hardware.flow_sensor_enabled and settings.flow_gpio_pin is not None:
        water_on = (time.time() - last_flow) <= 12 * 3600
    return UtilitiesDashboard(
        electric_on=True,
        water_on=water_on,
        internet_connected=wifi_connected(),
        public_ip=None,
    )
