import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { generateAndPersistSessionSummary } from "@/lib/conversation-summary";
import { db, runMigrations } from "@/lib/db";
import { intakeSessions } from "@/lib/db/schema";

const Body = z.object({
  sessionIds: z.array(z.string().min(8)).max(20),
  propertyId: z.string().min(1),
  residentName: z.string().min(1),
});

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  runMigrations();
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY not configured" },
      { status: 503 }
    );
  }

  const json = await req.json();
  const body = Body.parse(json);
  if (body.sessionIds.length === 0) {
    return NextResponse.json({ updated: [] as string[] });
  }

  const rows = db
    .select({
      id: intakeSessions.id,
      conversationSummary: intakeSessions.conversationSummary,
    })
    .from(intakeSessions)
    .where(
      and(
        eq(intakeSessions.propertyId, body.propertyId),
        eq(intakeSessions.residentName, body.residentName),
        inArray(intakeSessions.id, body.sessionIds)
      )
    )
    .all();

  const updated: string[] = [];
  for (const row of rows) {
    if (row.conversationSummary?.trim()) continue;
    try {
      const s = await generateAndPersistSessionSummary(row.id);
      if (s) updated.push(row.id);
    } catch {
      /* skip */
    }
  }

  return NextResponse.json({ updated });
}
