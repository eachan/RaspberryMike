import type { ChatCompletionContentPart, ChatCompletionMessageParam } from "openai/resources/chat/completions";

export type StoredUserContent =
  | { kind: "text"; text: string }
  | {
      kind: "multimodal";
      parts: ChatCompletionContentPart[];
    };

export function encodeUserContent(s: StoredUserContent): string {
  return JSON.stringify(s);
}

export function decodeUserContent(raw: string): StoredUserContent {
  try {
    const v = JSON.parse(raw) as StoredUserContent;
    if (v && typeof v === "object" && "kind" in v) return v;
  } catch {
    /* fall through */
  }
  return { kind: "text", text: raw };
}

export function toOpenAIUserMessage(
  content: StoredUserContent
): ChatCompletionMessageParam {
  if (content.kind === "text") {
    return { role: "user", content: content.text };
  }
  return { role: "user", content: content.parts };
}

export function buildUserContent(
  text: string,
  images: { base64: string; mediaType: string }[]
): StoredUserContent {
  const trimmed = text.trim();
  if (images.length === 0) {
    return { kind: "text", text: trimmed };
  }
  const parts: ChatCompletionContentPart[] = [];
  if (trimmed.length > 0) {
    parts.push({ type: "text", text: trimmed });
  }
  for (const img of images) {
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${img.mediaType};base64,${img.base64}`,
        detail: "auto",
      },
    });
  }
  return { kind: "multimodal", parts };
}
