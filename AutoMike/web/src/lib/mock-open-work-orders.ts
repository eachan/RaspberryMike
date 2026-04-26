import type { DemoProperty } from "./properties";

/** Stages left-to-right: work finishes, then resident feedback. */
export const DEFAULT_TRACKER_STAGES = [
  { id: "received", label: "Received", short: "In" },
  { id: "triaged", label: "Triaged", short: "Review" },
  { id: "assigned", label: "Assigned", short: "Vendor" },
  { id: "scheduled", label: "Scheduled", short: "Window" },
  { id: "in_progress", label: "In progress", short: "Work" },
  { id: "repair_done", label: "Repair done", short: "Done" },
  { id: "feedback", label: "Your feedback", short: "Rate" },
] as const;

export type ContractorProfile = {
  name: string;
  title: string;
  company: string;
  phone: string;
  photoUrl: string;
};

export type JobStatus =
  | "vendor_assigned"
  | "scheduled"
  | "in_progress"
  | "awaiting_feedback";

export type DashboardOpenJob = {
  id: string;
  propertyId: string;
  title: string;
  trade: string;
  status: JobStatus;
  openedAt: string;
  etaNote?: string;
  visitWindowStart?: string;
  visitWindowEnd?: string;
  /** When the on-site repair was completed (for feedback-stage jobs). */
  repairCompletedAt?: string;
  contractor: ContractorProfile;
  activeStageIndex: number;
};

export type MockOpenWO = {
  id: string;
  propertyId: string;
  title: string;
  trade: string;
  status: JobStatus;
  openedAt: string;
  etaNote?: string;
  visitWindowStart?: string;
  visitWindowEnd?: string;
  repairCompletedAt?: string;
};

function contractorsForTrade(trade: string): ContractorProfile {
  const t = trade.toLowerCase();
  if (t.includes("plumb") || t.includes("water")) {
    return {
      name: "Marcus Delgado",
      title: "Lead plumber",
      company: "Blue Ridge Plumbing Co.",
      phone: "(512) 555-0142",
      photoUrl:
        "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=256&h=256&fit=crop&crop=faces",
    };
  }
  if (t.includes("hvac") || t.includes("cool") || t.includes("heat")) {
    return {
      name: "Elena Voss",
      title: "HVAC technician",
      company: "Capitol HVAC Services",
      phone: "(512) 555-0198",
      photoUrl:
        "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=256&h=256&fit=crop&crop=faces",
    };
  }
  if (t.includes("electric")) {
    return {
      name: "James Okonkwo",
      title: "Licensed electrician",
      company: "Lone Star Electric",
      phone: "(512) 555-0167",
      photoUrl:
        "https://images.unsplash.com/photo-1560250097-0b93528c311a?w=256&h=256&fit=crop&crop=faces",
    };
  }
  return {
    name: "Chris Patel",
    title: "Maintenance specialist",
    company: "HVH In-House Maintenance",
    phone: "(512) 555-0100",
    photoUrl:
      "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=256&h=256&fit=crop&crop=faces",
  };
}

function stageIndexForStatus(status: JobStatus): number {
  switch (status) {
    case "vendor_assigned":
      return 2;
    case "scheduled":
      return 3;
    case "in_progress":
      return 4;
    case "awaiting_feedback":
      return 6;
    default:
      return 2;
  }
}

/** Full dashboard rows: progress + contractor profile. */
export function getDashboardOpenJobsForProperty(
  propertyId: string
): DashboardOpenJob[] {
  const now = Date.now();
  const day = 86400000;
  const repairDone = new Date(now - 3 * day);
  repairDone.setHours(11, 30, 0, 0);

  const base: Record<string, Omit<DashboardOpenJob, "contractor" | "activeStageIndex">[]> = {
    "prop-maple-4421": [
      {
        id: "WO-2026-10482",
        propertyId: "prop-maple-4421",
        title: "Primary bath: slow drain / possible clog (guest)",
        trade: "Plumbing",
        status: "vendor_assigned",
        openedAt: new Date(now - 2 * day).toISOString(),
        etaNote: "Vendor reviewing photos; visit window not yet confirmed.",
      },
      {
        id: "WO-2026-10490",
        propertyId: "prop-maple-4421",
        title: "Kitchen GFCI outlet tripping intermittently",
        trade: "Electrical",
        status: "awaiting_feedback",
        openedAt: new Date(now - 5 * day).toISOString(),
        repairCompletedAt: repairDone.toISOString(),
        etaNote:
          "Next step: your quick rating below helps your contractor and Hazel Valley Homes improve service.",
      },
    ],
    "prop-cedar-118": [
      {
        id: "WO-2026-11201",
        propertyId: "prop-cedar-118",
        title: "HVAC: upstairs zone not cooling adequately",
        trade: "HVAC",
        status: "in_progress",
        openedAt: new Date(now - 1 * day).toISOString(),
        etaNote: "Technician on site today.",
      },
    ],
    "prop-oak-903": [],
  };
  const rows = base[propertyId] ?? [];
  return rows.map((row) => ({
    ...row,
    contractor: contractorsForTrade(row.trade),
    activeStageIndex: stageIndexForStatus(row.status),
  }));
}

export function getMockOpenWorkOrdersForProperty(
  propertyId: string
): MockOpenWO[] {
  return getDashboardOpenJobsForProperty(propertyId).map((j) => ({
    id: j.id,
    propertyId: j.propertyId,
    title: j.title,
    trade: j.trade,
    status: j.status,
    openedAt: j.openedAt,
    etaNote: j.etaNote,
    visitWindowStart: j.visitWindowStart,
    visitWindowEnd: j.visitWindowEnd,
    repairCompletedAt: j.repairCompletedAt,
  }));
}

export function searchOpenWOs(
  property: DemoProperty,
  query: string
): MockOpenWO[] {
  const q = query.toLowerCase();
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  return getMockOpenWorkOrdersForProperty(property.id).filter((wo) => {
    const blob = `${wo.title} ${wo.trade}`.toLowerCase();
    return words.some((w) => blob.includes(w));
  });
}
