import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { getChatModel, getOpenAI } from "./openai-client";
import { buildSystemPrompt } from "./system-prompt";
import { handleToolCall, toolDefinitions } from "./intake-tools";
import type { DemoProperty } from "./properties";

const MAX_TOOL_ROUNDS = 14;

export type ResidentContact = {
  name: string;
  phone: string;
  email?: string;
};

export async function runIntakeCompletion(input: {
  sessionId: string;
  property: DemoProperty;
  resident: ResidentContact;
  /** Prior turns; last message should be the new user message */
  conversation: ChatCompletionMessageParam[];
}): Promise<{ messages: ChatCompletionMessageParam[]; assistantText: string }> {
  const system = buildSystemPrompt({
    propertyLabel: `${input.property.addressLine}, ${input.property.city}, ${input.property.state} ${input.property.zip}`,
    salesforcePropertyId: input.property.salesforcePropertyId,
    residentName: input.resident.name,
    residentPhone: input.resident.phone,
    residentEmail: input.resident.email,
  });

  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    ...input.conversation,
  ];

  const openai = getOpenAI();
  const model = getChatModel();
  const ctx = { sessionId: input.sessionId, propertyId: input.property.id };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const completion = await openai.chat.completions.create({
      model,
      messages,
      tools: toolDefinitions,
      tool_choice: "auto",
      temperature: 0.35,
    });

    const choice = completion.choices[0];
    if (!choice?.message) {
      throw new Error("No completion choice returned");
    }

    const msg = choice.message;
    messages.push(msg);

    if (choice.finish_reason === "tool_calls" && msg.tool_calls?.length) {
      for (const tc of msg.tool_calls) {
        if (tc.type !== "function") continue;
        const out = handleToolCall(
          tc.function.name,
          tc.function.arguments ?? "{}",
          ctx
        );
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: out,
        });
      }
      continue;
    }

    const text = (msg.content ?? "").trim();
    if (!text) {
      return {
        messages,
        assistantText:
          "I was not able to finish that response. Please try sending your message again.",
      };
    }

    return { messages, assistantText: msg.content ?? "" };
  }

  return {
    messages,
    assistantText:
      "This request took too many internal steps. Please send a shorter message and try again.",
  };
}
