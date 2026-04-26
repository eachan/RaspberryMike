import { NextResponse } from "next/server";
import { v4 as uuid } from "uuid";
import { z } from "zod";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { asc, eq } from "drizzle-orm";
import { db, runMigrations } from "@/lib/db";
import { intakeMessages, intakeSessions } from "@/lib/db/schema";
import {
  buildUserContent,
  decodeUserContent,
  encodeUserContent,
  toOpenAIUserMessage,
} from "@/lib/chat-messages";
import { getProperty } from "@/lib/properties";
import { generateAndPersistSessionSummary } from "@/lib/conversation-summary";
import { runIntakeCompletion } from "@/lib/run-intake-model";

export const maxDuration = 120;
export const runtime = "nodejs";

const Body = z.object({
  sessionId: z.string().min(8),
  text: z.string(),
  images: z
    .array(
      z.object({
        base64: z.string(),
        mediaType: z.string(),
      })
    )
    .optional(),
});

export async function POST(req: Request) {
  runMigrations();
  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "Server missing OPENAI_API_KEY" },
      { status: 500 }
    );
  }

  const json = await req.json();
  const body = Body.parse(json);

  const session = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, body.sessionId))
    .get();
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const terminal = new Set([
    "resolved_self_help",
    "resolved_tenant_responsibility",
    "dispatched",
  ]);
  if (terminal.has(session.status)) {
    return NextResponse.json(
      {
        error:
          "This intake is already closed. Start a new session for additional issues.",
      },
      { status: 409 }
    );
  }

  const property = getProperty(session.propertyId);
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 400 });
  }

  const priorRows = db
    .select()
    .from(intakeMessages)
    .where(eq(intakeMessages.sessionId, body.sessionId))
    .orderBy(asc(intakeMessages.createdAt))
    .all();

  const conversation: ChatCompletionMessageParam[] = [];
  for (const row of priorRows) {
    if (row.role === "user") {
      const dec = decodeUserContent(row.content);
      conversation.push(toOpenAIUserMessage(dec));
    } else if (row.role === "assistant") {
      conversation.push({ role: "assistant", content: row.content });
    }
  }

  const userStored = buildUserContent(
    body.text,
    body.images?.slice(0, 8) ?? []
  );
  const userMessageEncoded = encodeUserContent(userStored);

  const userId = uuid();
  const now = new Date();
  db.insert(intakeMessages)
    .values({
      id: userId,
      sessionId: body.sessionId,
      role: "user",
      content: userMessageEncoded,
      createdAt: now,
    })
    .run();

  conversation.push(toOpenAIUserMessage(userStored));

  const { assistantText } = await runIntakeCompletion({
    sessionId: body.sessionId,
    property,
    resident: {
      name: session.residentName,
      phone: session.residentPhone,
      email: session.residentEmail ?? undefined,
    },
    conversation,
  });

  const assistantId = uuid();
  db.insert(intakeMessages)
    .values({
      id: assistantId,
      sessionId: body.sessionId,
      role: "assistant",
      content: assistantText,
      createdAt: new Date(),
    })
    .run();

  try {
    await generateAndPersistSessionSummary(body.sessionId);
  } catch {
    /* summary is best-effort */
  }

  const refreshed = db
    .select()
    .from(intakeSessions)
    .where(eq(intakeSessions.id, body.sessionId))
    .get();

  return NextResponse.json({
    reply: assistantText,
    session: refreshed,
  });
}
