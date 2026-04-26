from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class LeaseProfile(BaseModel):
    address: str = ""
    resident_names: str = ""
    occupants_on_lease: int = 1
    rent_amount: float = 0.0
    pets_on_lease: str = "none"
    renewal_date: date | None = None
    occupancy_start_date: date | None = None
    """When current residents moved in; used for turnover likelihood. Leave unset to estimate from profile."""

    raw_document_name: str = ""


class HardwarePrefs(BaseModel):
    flow_sensor_enabled: bool = False


class FloorplanSettings(BaseModel):
    bedrooms: int = Field(2, ge=0, le=8)
    bathrooms: int = Field(2, ge=0, le=6)
    attached_garage: Literal["yes", "no"] = "no"
    sqft: int = 1200
    hvac_present: Literal["yes", "no"] = "yes"
    hvac_serial: str = ""
    morgan_room: str = "living"
    hvac_room: str = "utility"
    smoke_room: str = "hall"


class AISettings(BaseModel):
    assistant_prompt: str = (
        "You are Morgan, the always-on home assistant for residents—think Alexa meets a thoughtful super, but in chat. "
        "Be warm, concise, and practical. You help with:\n"
        "• Weather: give sensible clothing/commute tips when they ask; if you lack live data, say so and suggest "
        "checking a trusted local source or window view, then still offer general seasonal advice.\n"
        "• Cooking & recipes: suggest simple meals with pantry staples, substitutions, and safe food-handling tips.\n"
        "• Home life: cleaning routines, laundry, organization, guests, pets, kids, and light smart-home guidance.\n"
        "• Maintenance triage: breakers, leaks, HVAC filters, smoke alarms—clear safety-first steps, when to shut off "
        "water/power, and when to stop and call a pro.\n"
        "• Scheduling mindset: reminders to change filters/batteries when relevant.\n"
        "Keep answers scannable (short paragraphs or bullets). If a task is unsafe or needs a licensed tradesperson, "
        "say so plainly and suggest opening a maintenance request in Morgan for vendor dispatch with a case number."
    )
    model: str = "gpt-4o"


class UtilityAccount(BaseModel):
    provider: str = ""
    account_number: str = ""
    suspend_requested: bool = False


class UtilitiesState(BaseModel):
    electric: UtilityAccount = Field(default_factory=UtilityAccount)
    water: UtilityAccount = Field(default_factory=UtilityAccount)
    internet: UtilityAccount = Field(default_factory=UtilityAccount)


class MaintenancePrefs(BaseModel):
    hvac_filter_interval_days: int = 90
    smoke_battery_interval_days: int = 365
    last_hvac_filter_change: datetime | None = None
    last_smoke_battery_change: datetime | None = None


class PublicSettings(BaseModel):
    lease: LeaseProfile = Field(default_factory=LeaseProfile)
    floorplan: FloorplanSettings = Field(default_factory=FloorplanSettings)
    ai: AISettings = Field(default_factory=AISettings)
    utilities: UtilitiesState = Field(default_factory=UtilitiesState)
    maintenance: MaintenancePrefs = Field(default_factory=MaintenancePrefs)
    hardware: HardwarePrefs = Field(default_factory=HardwarePrefs)
    contractor_case_seq: int = 1


class Secrets(BaseModel):
    openai_api_key: str = ""


class ChatMessage(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage]


class ChatResponse(BaseModel):
    reply: str


class ContractorDispatch(BaseModel):
    summary: str


class ContractorResponse(BaseModel):
    message: str
    case_number: str


class ContractorProfile(BaseModel):
    name: str
    title: str
    company: str
    phone: str
    photo_url: str


MaintenanceJobStatus = Literal[
    "vendor_assigned",
    "scheduled",
    "in_progress",
    "awaiting_feedback",
    "cancelled",
    "completed",
]


class MaintenanceJob(BaseModel):
    id: str
    title: str
    trade: str
    status: MaintenanceJobStatus
    opened_at: datetime
    eta_note: str | None = None
    visit_window_start: datetime | None = None
    visit_window_end: datetime | None = None
    repair_completed_at: datetime | None = None
    contractor: ContractorProfile
    active_stage_index: int = 0
    case_number: str | None = None
    resident_notes: str | None = None
    cancelled_summary: str | None = None
    feedback_thanks: str | None = None


class MaintenanceJobCreate(BaseModel):
    trade: str = Field(..., min_length=2, max_length=64)
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=8, max_length=8000)
    urgency: Literal["routine", "soon", "urgent"] = "routine"


class MaintenanceJobPatch(BaseModel):
    status: MaintenanceJobStatus | None = None
    visit_window_start: datetime | None = None
    visit_window_end: datetime | None = None
    eta_note: str | None = None
    cancelled_summary: str | None = None
    feedback_thanks: str | None = None
    repair_completed_at: datetime | None = None


class MaintenanceJobList(BaseModel):
    jobs: list[MaintenanceJob]


class SensorSnapshot(BaseModel):
    ts: datetime
    pir_motion: bool
    temperature_c: float | None
    water_temperature_c: float | None = None
    """DS18B20 (1-Wire) probe when sysfs w1 slave is present — typically tank/pipe water temp."""

    humidity_pct: float | None
    pressure_hpa: float | None
    mic_level_rms: float | None
    wake_transcript: str | None = None
    smoke_chirp_detected: bool = False
    pet_sound_hint: bool = False
    flow_pulses_last_hour: int | None = None
    mic_event_badges: list[str] = Field(default_factory=list)
    """Short labels for recent mic-derived heuristics (pet vocal, smoke-band), for Status UI."""


class ServiceStatus(BaseModel):
    name: str
    healthy: bool
    detail: str


class StatusBoard(BaseModel):
    services: list[ServiceStatus]
    sensors: SensorSnapshot


class LeaseDashboard(BaseModel):
    rent_ok: bool
    rent_total: float
    rent_note: str
    occupied_green: bool
    occupied_note: str
    occupants_estimated: int
    occupants_lease: int
    pets_ok: bool
    pets_note: str
    renewal_label: str
    renewal_state: Literal["red", "yellow", "green"]


class MaintenanceTaskItem(BaseModel):
    id: str
    title: str
    due: datetime | None
    severity: Literal["info", "warn", "alert"]
    category: str


class MaintenanceRiskItem(BaseModel):
    id: str
    title: str
    detail: str
    severity: Literal["info", "warn", "alert"]
    chance_pct: float = Field(0.0, ge=0.0, le=100.0)


class CostBand(BaseModel):
    low: float
    mid: float
    high: float
    currency: str = "USD"


class MaintenanceCosts(BaseModel):
    bands: dict[str, CostBand] = Field(default_factory=dict)
    turn_likelihood_pct: float = Field(0.0, ge=0.0, le=100.0)
    last_turn_date: date | None = None
    resident_years: float = Field(0.0, ge=0.0)
    residency_estimated: bool = True
    turnover_note: str = ""


class MaintenanceSummary(BaseModel):
    tasks: list[MaintenanceTaskItem]
    risks: list[MaintenanceRiskItem]
    costs: MaintenanceCosts
    air_temperature_c: float | None = None
    water_temperature_c: float | None = None
    air_temperature_status: str = ""
    water_temperature_status: str = ""


class UtilitiesDashboard(BaseModel):
    electric_on: bool
    water_on: bool
    internet_connected: bool
    public_ip: str | None


class FloorplanView(BaseModel):
    floorplan: FloorplanSettings
    lease_address: str
