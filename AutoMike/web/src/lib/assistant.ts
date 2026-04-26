/** Resident-facing intake assistant persona (system prompt + welcome copy). */
export const ASSISTANT_NAME = "Morgan";

export function buildWelcomeMessage(residentFirstName: string): string {
  const who = residentFirstName.trim() || "there";
  return `Hi ${who} — I’m ${ASSISTANT_NAME}, your maintenance guide at Hazel Valley Homes. I’m here to help you sort things out in plain language (one issue or several is fine). You can also send photos or a short video of what you’re seeing—like a leak, a nameplate, or your breaker panel—whenever that would help.

If something might be urgent—gas smell, a major water leak, sparks, or no heat in freezing weather—please tell me right away.`;
}
