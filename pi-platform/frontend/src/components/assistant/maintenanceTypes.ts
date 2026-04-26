export type MaintenanceJobStatus =
  | "vendor_assigned"
  | "scheduled"
  | "in_progress"
  | "awaiting_feedback"
  | "cancelled"
  | "completed";

export type ContractorProfile = {
  name: string;
  title: string;
  company: string;
  phone: string;
  photo_url: string;
};

export type MaintenanceJob = {
  id: string;
  title: string;
  trade: string;
  status: MaintenanceJobStatus;
  opened_at: string;
  eta_note: string | null;
  visit_window_start: string | null;
  visit_window_end: string | null;
  repair_completed_at: string | null;
  contractor: ContractorProfile;
  active_stage_index: number;
  case_number: string | null;
  resident_notes: string | null;
  cancelled_summary: string | null;
  feedback_thanks: string | null;
};

export const DEFAULT_TRACKER_STAGES = [
  { id: "received", label: "Received", short: "In" },
  { id: "triaged", label: "Triaged", short: "Review" },
  { id: "assigned", label: "Assigned", short: "Vendor" },
  { id: "scheduled", label: "Scheduled", short: "Window" },
  { id: "in_progress", label: "In progress", short: "Work" },
  { id: "repair_done", label: "Repair done", short: "Done" },
  { id: "feedback", label: "Your feedback", short: "Rate" },
] as const;
