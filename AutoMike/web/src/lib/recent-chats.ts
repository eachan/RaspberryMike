import { and, desc, eq } from "drizzle-orm";
import { db, runMigrations } from "./db";
import { intakeSessions } from "./db/schema";
import type { RecentChatRow } from "./recent-chats-preview";

export type { RecentChatRow } from "./recent-chats-preview";

export function getRecentChatsForResident(
  propertyId: string,
  residentName: string,
  limit = 8
): RecentChatRow[] {
  runMigrations();
  const rows = db
    .select({
      id: intakeSessions.id,
      status: intakeSessions.status,
      updatedAt: intakeSessions.updatedAt,
      createdAt: intakeSessions.createdAt,
      intakeRecord: intakeSessions.intakeRecord,
      conversationSummary: intakeSessions.conversationSummary,
    })
    .from(intakeSessions)
    .where(
      and(
        eq(intakeSessions.propertyId, propertyId),
        eq(intakeSessions.residentName, residentName)
      )
    )
    .orderBy(desc(intakeSessions.updatedAt))
    .limit(limit)
    .all();

  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    updatedAt: r.updatedAt,
    createdAt: r.createdAt,
    intakeRecord: r.intakeRecord,
    conversationSummary: r.conversationSummary,
  }));
}
