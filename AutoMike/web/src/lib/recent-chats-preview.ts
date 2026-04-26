/**
 * Pure display helpers for recent chat rows — safe to import from Client Components.
 * (Do not import `recent-chats.ts` from clients — it loads SQLite.)
 */

export type RecentChatRow = {
  id: string;
  status: string;
  updatedAt: Date;
  createdAt: Date;
  intakeRecord: string | null;
  conversationSummary: string | null;
};

export function previewFromIntakeRecord(raw: string | null): string {
  if (!raw) return "Maintenance conversation";
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (typeof o.issue_title === "string" && o.issue_title.trim())
      return o.issue_title.trim();
    if (
      Array.isArray(o.issues) &&
      o.issues[0] &&
      typeof o.issues[0] === "object"
    ) {
      const first = o.issues[0] as { title?: string };
      if (first.title) return first.title;
    }
    if (typeof o.topic === "string") return o.topic;
  } catch {
    /* ignore */
  }
  return "Maintenance conversation";
}

/** Prefer AI summary; fall back to structured intake preview. */
export function chatListPreview(chat: RecentChatRow): string {
  const s = chat.conversationSummary?.trim();
  if (s) return s;
  return previewFromIntakeRecord(chat.intakeRecord);
}
