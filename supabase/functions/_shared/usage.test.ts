// deno test --no-config supabase/functions/_shared/usage.test.ts
import { assertEquals } from "jsr:@std/assert@1";

import { addStep, newTally } from "./usage.ts";

Deno.test("every step of a reply is added up, with the model that answered", () => {
  const t = newTally("claude-sonnet-5-5");
  // Step 1: looks something up (cache written for the first time).
  addStep(t, {
    model: "claude-sonnet-5-5",
    usage: {
      input_tokens: 400, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 9800,
      cache_creation: { ephemeral_5m_input_tokens: 9800, ephemeral_1h_input_tokens: 0 },
    },
  });
  // Step 2: answers, reading the cache.
  addStep(t, {
    model: "claude-sonnet-5-5",
    usage: { input_tokens: 427, output_tokens: 328, cache_read_input_tokens: 10329, cache_creation_input_tokens: 0 },
  });
  assertEquals(t, {
    model: "claude-sonnet-5-5",
    steps: 2,
    input_tokens: 827,
    output_tokens: 388,
    cache_read_tokens: 10329,
    cache_write_5m_tokens: 9800,
    cache_write_1h_tokens: 0,
  });
});

Deno.test("missing fields count as zero; a fallback model is recorded", () => {
  const t = newTally("claude-sonnet-5-5");
  addStep(t, { model: "claude-opus-5-5", usage: { output_tokens: 5 } });
  addStep(t, { usage: null });
  assertEquals(t.model, "claude-opus-5-5");
  assertEquals(t.steps, 2);
  assertEquals(t.output_tokens, 5);
  assertEquals(t.input_tokens, 0);
});

Deno.test("1-hour cache writes are kept apart from 5-minute ones", () => {
  const t = newTally("m");
  addStep(t, {
    usage: { cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 200 } },
  });
  assertEquals([t.cache_write_5m_tokens, t.cache_write_1h_tokens], [100, 200]);
});
