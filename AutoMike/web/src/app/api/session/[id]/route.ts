import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, runMigrations } from "@/lib/db";
import { dispatchJobs, intakeMessages, intakeSessions } from "@/lib/db/schema";
import { getDashboardOpenJobsForProperty } from "@/lib/mock-open-work-orders";
import { getProperty } from "@/lib/properties";

const DeleteBody = z.object({
  propertyId: z.string().min(1),
  residentName: z.string().min(1),
});

export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  runMigrations();
  const { id } = await ctx.params;
  const json = await req.json().catch(() => null);
  const body = DeleteBody.safeParse(json);
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const session = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, id))
    .get();
  if (!session) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (
    session.propertyId !== body.data.propertyId ||
    session.residentName !== body.data.residentName
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  db.delete(intakeSessions).where(eq(intakeSessions.id, id)).run();
  return NextResponse.json({ ok: true });
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  runMigrations();
  const { id } = await ctx.params;
  const session = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, id))
    .get();
  if (!session) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const property = getProperty(session.propertyId);
  const messages = db
    .select()
    .from(intakeMessages)
    .where(eq(intakeMessages.sessionId, id))
    .orderBy(asc(intakeMessages.createdAt))
    .all();
  let job = null;
  if (session.dispatchJobId) {
    job =
      db
        .select()
        .from(dispatchJobs)
        .where(eq(dispatchJobs.id, session.dispatchJobId))
        .get() ?? null;
  }

  const openMaintenanceJobs = property
    ? getDashboardOpenJobsForProperty(property.id)
    : [];

  return NextResponse.json({
    session,
    property,
    messages,
    job,
    openMaintenanceJobs,
  });
}
