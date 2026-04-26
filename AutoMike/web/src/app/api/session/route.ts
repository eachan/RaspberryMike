import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import { db, runMigrations } from "@/lib/db";
import { intakeMessages, intakeSessions } from "@/lib/db/schema";
import { buildWelcomeMessage } from "@/lib/assistant";
import { getProperty } from "@/lib/properties";

const Body = z.object({
  propertyId: z.string(),
  residentName: z.string().min(1),
  residentPhone: z.string().min(7),
  residentEmail: z
    .union([z.string().email(), z.literal("")])
    .optional(),
});

export async function POST(req: Request) {
  runMigrations();
  const json = await req.json();
  const body = Body.parse(json);
  const property = getProperty(body.propertyId);
  if (!property) {
    return NextResponse.json({ error: "Unknown property" }, { status: 400 });
  }

  const id = uuid();
  const now = new Date();
  db.insert(intakeSessions)
    .values({
      id,
      propertyId: property.id,
      residentName: body.residentName.trim(),
      residentPhone: body.residentPhone.trim(),
      residentEmail: body.residentEmail?.trim() || null,
      status: "active",
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const first = body.residentName.trim().split(/\s+/)[0] ?? "there";
  const welcome = buildWelcomeMessage(first);

  db.insert(intakeMessages)
    .values({
      id: uuid(),
      sessionId: id,
      role: "assistant",
      content: welcome,
      createdAt: now,
    })
    .run();

  return NextResponse.json({
    sessionId: id,
    property,
  });
}
