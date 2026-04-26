export type SlotOption = {
  id: string;
  start: Date;
  end: Date;
};

export function formatVisitWindow(start: Date, end: Date): string {
  const sameDay =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate();
  if (!sameDay) {
    return `${start.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })} – ${end.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    })}`;
  }
  return `${start.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  })}, ${start.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })} – ${end.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/**
 * Demo-only: upcoming 3-hour windows on weekdays, seeded by job id so options stay stable per card.
 */
export function generateRescheduleOptions(params: {
  jobId: string;
  /** Skip a window that matches this (same local start time). */
  avoid?: { start: Date; end: Date } | null;
}): SlotOption[] {
  const { jobId, avoid } = params;
  let seed = 0;
  for (let i = 0; i < jobId.length; i++) {
    seed = (seed * 33 + jobId.charCodeAt(i)) >>> 0;
  }

  const out: SlotOption[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let dayOffset = 1; dayOffset <= 21 && out.length < 6; dayOffset++) {
    const day = new Date(today);
    day.setDate(day.getDate() + dayOffset);
    const dow = day.getDay();
    if (dow === 0 || dow === 6) continue;

    const slotsPerDay = 2;
    for (let s = 0; s < slotsPerDay && out.length < 6; s++) {
      const startHour = s === 0 ? 8 + (seed % 2) : 13;
      const start = new Date(day);
      start.setHours(startHour, (seed + out.length * 7) % 4 === 0 ? 0 : 30, 0, 0);
      const end = new Date(start);
      end.setHours(start.getHours() + 3, start.getMinutes(), 0, 0);

      if (avoid) {
        const sameStart =
          Math.abs(start.getTime() - avoid.start.getTime()) < 120000;
        if (sameStart) continue;
      }

      out.push({
        id: `slot-${jobId}-${out.length}`,
        start,
        end,
      });
    }
  }

  return out.slice(0, 5);
}
