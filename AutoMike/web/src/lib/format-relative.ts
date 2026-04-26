export function formatRelativeTime(date: Date): string {
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const diffSec = (date.getTime() - Date.now()) / 1000;
  const absSec = Math.abs(diffSec);
  if (absSec < 60) return rtf.format(Math.round(diffSec), "second");
  const diffMin = diffSec / 60;
  if (Math.abs(diffMin) < 60) return rtf.format(Math.round(diffMin), "minute");
  const diffHour = diffMin / 60;
  if (Math.abs(diffHour) < 24) return rtf.format(Math.round(diffHour), "hour");
  const diffDay = diffHour / 24;
  if (Math.abs(diffDay) < 7) return rtf.format(Math.round(diffDay), "day");
  const diffWeek = diffDay / 7;
  if (Math.abs(diffWeek) < 5) return rtf.format(Math.round(diffWeek), "week");
  const diffMonth = diffDay / 30;
  if (Math.abs(diffMonth) < 12) return rtf.format(Math.round(diffMonth), "month");
  return rtf.format(Math.round(diffDay / 365), "year");
}

export function formatSessionStatus(status: string): string {
  const map: Record<string, string> = {
    active: "In progress",
    dispatched: "Dispatched",
    resolved_self_help: "Resolved (self-help)",
    resolved_tenant_responsibility: "Resolved (your task)",
  };
  return map[status] ?? status.replace(/_/g, " ");
}
