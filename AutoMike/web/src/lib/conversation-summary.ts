import { asc, eq } from "drizzle-orm";
import { db, runMigrations } from "./db";
import { intakeMessages, intakeSessions } from "./db/schema";
import { decodeUserContent } from "./chat-messages";
import { getOpenAI } from "./openai-client";

function getSummaryModel(): string {
  return process.env.OPENAI_SUMMARY_MODEL?.trim() || "gpt-4o-mini";
}

/** Plain-text lines for summarization (no base64). */
export function transcriptForSummary(sessionId: string): string {
  runMigrations();
  const rows = db
    .select()
    .from(intakeMessages)
    .where(eq(intakeMessages.sessionId, sessionId))
    .orderBy(asc(intakeMessages.createdAt))
    .all();

  const lines: string[] = [];
  for (const row of rows) {
    if (row.role === "assistant") {
      lines.push(`Morgan: ${row.content}`);
      continue;
    }
    if (row.role === "user") {
      const dec = decodeUserContent(row.content);
      if (dec.kind === "text") {
        lines.push(`Resident: ${dec.text}`);
      } else {
        const textParts = dec.parts
          .filter((p) => p.type === "text")
          .map((p) => (p.type === "text" ? p.text : ""))
          .join(" ");
        const hasImage = dec.parts.some((p) => p.type === "image_url");
        const base = textParts.trim() || "(message)";
        lines.push(
          `Resident: ${base}${hasImage ? " [photo attached]" : ""}`
        );
      }
    }
  }
  let t = lines.join("\n");
  if (t.length > 8000) {
    t = t.slice(-8000);
  }
  return t;
}

/**
 * Generates a one-sentence dashboard summary and saves it on the session.
 * No-op if OPENAI_API_KEY missing or transcript empty.
 */
export async function generateAndPersistSessionSummary(
  sessionId: string
): Promise<string | null> {
  if (!process.env.OPENAI_API_KEY) return null;

  const transcript = transcriptForSummary(sessionId);
  if (!transcript.trim()) return null;

  const openai = getOpenAI();
  const completion = await openai.chat.completions.create({
    model: getSummaryModel(),
    temperature: 0.3,
    max_tokens: 120,
    messages: [
      {
        role: "system",
        content: `You write a single clear sentence (max 40 words) for a resident maintenance app chat list. 
Summarize what the resident reported, what was tried or decided, and current status if obvious.
Use neutral, professional tone. Do not use quotation marks. Do not start with "The resident" every time—vary naturally.`,
      },
      {
        role: "user",
        content: `Conversation transcript:\n\n${transcript}`,
      },
    ],
  });

  const sentence = completion.choices[0]?.message?.content?.trim();
  if (!sentence) return null;

  const cleaned = sentence.replace(/^["']|["']$/g, "").trim();
  if (!cleaned) return null;

  runMigrations();
  db.update(intakeSessions)
    .set({
      conversationSummary: cleaned,
      updatedAt: new Date(),
    })
    .where(eq(intakeSessions.id, sessionId))
    .run();

  return cleaned;
}
