// Adds up Claude token usage across every step of a reply and saves it to ai_usage.
// The chat agent can call Claude several times per reply (once per tool round),
// and each call is billed, so every step counts, not just the last one.

// deno-lint-ignore no-explicit-any
type Admin = any;

/** The usage fields Claude returns on every message. */
export type ApiUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
};

export type Tally = {
  model: string;
  steps: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_5m_tokens: number;
  cache_write_1h_tokens: number;
};

export const newTally = (model: string): Tally => ({
  model,
  steps: 0,
  input_tokens: 0,
  output_tokens: 0,
  cache_read_tokens: 0,
  cache_write_5m_tokens: 0,
  cache_write_1h_tokens: 0,
});

/** Add one Claude response to the tally (the model is the one that actually answered). */
export function addStep(t: Tally, message: { model?: string | null; usage?: ApiUsage | null }) {
  const u = message.usage ?? {};
  const split = u.cache_creation;
  const write1h = split?.ephemeral_1h_input_tokens ?? 0;
  // Older responses report only the total; count it as the default 5-minute cache.
  const write5m = split ? (split.ephemeral_5m_input_tokens ?? 0) : (u.cache_creation_input_tokens ?? 0);
  t.steps += 1;
  if (message.model) t.model = message.model;
  t.input_tokens += u.input_tokens ?? 0;
  t.output_tokens += u.output_tokens ?? 0;
  t.cache_read_tokens += u.cache_read_input_tokens ?? 0;
  t.cache_write_5m_tokens += write5m;
  t.cache_write_1h_tokens += write1h;
}

/** Save a tally. Never throws: measuring cost must not break a reply. */
export async function recordUsage(
  admin: Admin,
  row: Tally & { household_id: string; member_id: string | null; kind: "chat" | "summary"; had_image?: boolean; failed?: boolean },
) {
  if (!row.steps) return; // nothing was billed
  try {
    const { error } = await admin.from("ai_usage").insert(row);
    if (error) console.error("record usage failed", error.message);
  } catch (e) {
    console.error("record usage failed", e);
  }
}
