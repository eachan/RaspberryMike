"""Work-order helpers for resident maintenance dispatch (AutoMike-style flow)."""

from __future__ import annotations

from datetime import datetime, timezone

from app.schemas import ContractorProfile, MaintenanceJob, MaintenanceJobCreate, MaintenanceJobPatch


def contractor_for_trade(trade: str) -> ContractorProfile:
    t = trade.lower()
    if "plumb" in t or "water" in t or "drain" in t:
        return ContractorProfile(
            name="Marcus Delgado",
            title="Lead plumber",
            company="Blue Ridge Plumbing Co.",
            phone="(512) 555-0142",
            photo_url="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=256&h=256&fit=crop&crop=faces",
        )
    if "hvac" in t or "cool" in t or "heat" in t or "furnace" in t:
        return ContractorProfile(
            name="Elena Voss",
            title="HVAC technician",
            company="Capitol HVAC Services",
            phone="(512) 555-0198",
            photo_url="https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=256&h=256&fit=crop&crop=faces",
        )
    if "electric" in t:
        return ContractorProfile(
            name="James Okonkwo",
            title="Licensed electrician",
            company="Lone Star Electric",
            phone="(512) 555-0167",
            photo_url="https://images.unsplash.com/photo-1560250097-0b93528c311a?w=256&h=256&fit=crop&crop=faces",
        )
    return ContractorProfile(
        name="Chris Patel",
        title="Maintenance specialist",
        company="Preferred Home Maintenance",
        phone="(512) 555-0100",
        photo_url="https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=256&h=256&fit=crop&crop=faces",
    )


def stage_index_for_status(status: str) -> int:
    match status:
        case "vendor_assigned":
            return 2
        case "scheduled":
            return 3
        case "in_progress":
            return 4
        case "awaiting_feedback" | "completed":
            return 6
        case "cancelled":
            return 2
        case _:
            return 2


def _urgency_note(urgency: str) -> str:
    match urgency:
        case "urgent":
            return "Urgent — dispatch notified to prioritize scheduling and callbacks."
        case "soon":
            return "Soon — vendor should reach out within 1–2 business days."
        case _:
            return "Routine priority — coordination in progress."


def build_maintenance_job(payload: MaintenanceJobCreate, case_number: str, work_order_id: str) -> MaintenanceJob:
    trade = payload.trade.strip() or "General"
    contractor = contractor_for_trade(trade)
    status = "vendor_assigned"
    now = datetime.now(timezone.utc)
    title = payload.title.strip()
    desc = payload.description.strip()
    notes = desc if desc else None
    return MaintenanceJob(
        id=work_order_id,
        title=title,
        trade=trade,
        status=status,
        opened_at=now,
        eta_note=_urgency_note(payload.urgency) + " Case " + case_number + " is open.",
        visit_window_start=None,
        visit_window_end=None,
        repair_completed_at=None,
        contractor=contractor,
        active_stage_index=stage_index_for_status(status),
        case_number=case_number,
        resident_notes=notes,
        cancelled_summary=None,
        feedback_thanks=None,
    )


def apply_job_patch(job: MaintenanceJob, patch: MaintenanceJobPatch) -> MaintenanceJob:
    base = job.model_dump()
    for key, value in patch.model_dump(exclude_unset=True).items():
        base[key] = value
    st = base.get("status", job.status)
    base["active_stage_index"] = stage_index_for_status(str(st))
    return MaintenanceJob.model_validate(base)
