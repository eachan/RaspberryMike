import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, runMigrations } from "@/lib/db";
import { dispatchJobs, intakeSessions } from "@/lib/db/schema";
import { getProperty } from "@/lib/properties";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  runMigrations();
  const { id } = await ctx.params;
  const job = db
    .select()
    .from(dispatchJobs)
    .where(eq(dispatchJobs.id, id))
    .get();
  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const session = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, job.sessionId))
    .get();
  const property = session ? getProperty(session.propertyId) : undefined;

  return NextResponse.json({ job, session, property });
}
