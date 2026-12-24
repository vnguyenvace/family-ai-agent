// deno test supabase/functions/_shared/agent.test.ts
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";

import { buildContextNote, conversationTitle, extractReply, plainText, splitSuggestions, type StoredMessage, toApiHistory } from "./agent.ts";

const msg = (role: "user" | "assistant", text: string): StoredMessage => ({ role, content: [{ type: "text", text }] });

Deno.test("history keeps the most recent turns and starts with a user turn", () => {
  const rows = [msg("user", "1"), msg("assistant", "2"), msg("user", "3"), msg("assistant", "4"), msg("user", "5")];
  const out = toApiHistory(rows, 4); // last 4 starts with an assistant turn -> dropped
  assertEquals(out.map((m) => m.role), ["user", "assistant", "user"]);
  assertEquals(out[0].content, [{ type: "text", text: "3" }]);
});

Deno.test("history drops non-text and empty blocks", () => {
  const rows = [
    { role: "user", content: [{ type: "text", text: "hi" }] },
    // deno-lint-ignore no-explicit-any
    { role: "assistant", content: [{ type: "thinking", thinking: "x" } as any, { type: "text", text: " " }] },
  ] as StoredMessage[];
  assertEquals(toApiHistory(rows).length, 1);
});

Deno.test("app notes are replayed as marked notices, not as the agent's words", () => {
  const rows: StoredMessage[] = [
    msg("user", "Add swimming"),
    msg("assistant", "Tap Confirm to add it."),
    { role: "assistant", content: [{ type: "text", text: "Done: Add Swimming", source: "app" }] },
    msg("user", "Thanks"),
  ];
  const out = toApiHistory(rows);
  assertEquals(out[2], { role: "user", content: [{ type: "text", text: "[App notice: Done: Add Swimming]" }] });
});

Deno.test("empty history", () => {
  assertEquals(toApiHistory([]), []);
  assertEquals(toApiHistory([msg("assistant", "orphan")]), []);
});

Deno.test("context note lists items in the household timezone", () => {
  const note = buildContextNote({
    nickname: "Mia",
    role: "child",
    parents: ["Dad"],
    timezone: "Australia/Sydney",
    now: new Date("2026-11-28T08:00:00Z"), // 7pm Sat in Sydney (AEDT)
    events: [{
      title: "Swimming",
      starts_at: "2026-11-29T06:00:00Z", // 5pm Sun Sydney
      ends_at: null,
      all_day: false,
      location_label: "pool",
      status: "pending",
      who: ["Mia"],
    }],
    homework: [{ subject: "Maths", description: "p.12", due_date: "2026-11-30", status: "todo", who: "Mia" }],
    tasks: [],
  });
  assertStringIncludes(note, "Talking with: Mia (child)");
  assertStringIncludes(note, "Parents in this family: Dad");
  assertStringIncludes(note, "Today: Saturday, 28 November 2026, 19:00 (Australia/Sydney)");
  assertStringIncludes(note, "Sun 29 Nov, 17:00: Swimming at pool (Mia) [awaiting parent approval]");
  assertStringIncludes(note, "- Mia: Maths – p.12 (due Mon 30 Nov, todo)");
  assertStringIncludes(note, "Open tasks:\n- none");
});

Deno.test("reply extraction handles refusals and empty output", () => {
  assertEquals(extractReply({ stop_reason: "refusal", content: [] }), "Sorry, I can't help with that one. Try asking a parent.");
  assertEquals(
    extractReply({ stop_reason: "end_turn", content: [{ type: "text", text: "Hello ", citations: null }, { type: "text", text: "there", citations: null }] }),
    "Hello there",
  );
  assertStringIncludes(extractReply({ stop_reason: "end_turn", content: [] }), "didn't catch");
});

Deno.test("follow-up chips are split off the end of a reply", () => {
  assertEquals(splitSuggestions("Swimming is at **4pm**.\n[[next: Add a packing list | Remind me on Friday]]"), {
    text: "Swimming is at **4pm**.",
    suggestions: ["Add a packing list", "Remind me on Friday"],
  });
  assertEquals(splitSuggestions("No follow-ups here."), { text: "No follow-ups here.", suggestions: [] });
  // Only the last line counts, empty options are dropped, at most three.
  assertEquals(splitSuggestions("Hi\n[[next: a | | b | c | d]]  ").suggestions, ["a", "b", "c"]);
  assertEquals(splitSuggestions("[[next: x]] in the middle stays").suggestions, []);
});

Deno.test("conversation titles come from the first message", () => {
  assertEquals(conversationTitle("What's on this week?", false), "What's on this week?");
  assertEquals(conversationTitle("Help me plan Lily's birthday party next Saturday afternoon please", false), "Help me plan Lily's birthday party next…");
  assertEquals(conversationTitle("Add these dates\nand more", true), "📷 Add these dates");
  assertEquals(conversationTitle("", true), "📷 Photo");
  assertEquals(conversationTitle("   ", false), "New chat");
});

Deno.test("plain text for older app versions drops the bold marks", () => {
  assertEquals(plainText("Swimming is at **4pm** at the **pool**.\n- Towel"), "Swimming is at 4pm at the pool.\n- Towel");
  assertEquals(plainText("A stray ** mark"), "A stray  mark");
});

Deno.test("buildContextNote: away from home uses local time and says repeats follow home time", () => {
  const base = { nickname: "Dad", role: "parent" as const, parents: ["Dad"], now: new Date("2026-12-22T16:00:00Z"), events: [], homework: [], tasks: [] };
  const away = buildContextNote({ ...base, timezone: "America/Los_Angeles", homeTimezone: "Asia/Bangkok" });
  assertStringIncludes(away, "Today: Tuesday, 22 December 2026, 08:00 (America/Los_Angeles)");
  assertStringIncludes(away, "home time zone is Asia/Bangkok");
  const home = buildContextNote({ ...base, timezone: "Asia/Bangkok", homeTimezone: "Asia/Bangkok" });
  assertEquals(home.includes("away from home"), false);
});

Deno.test("buildContextNote: lists family members in other time zones with their time now", () => {
  const note = buildContextNote({
    nickname: "Dad", role: "parent", parents: ["Dad"], timezone: "America/Los_Angeles", homeTimezone: "America/Los_Angeles",
    now: new Date("2026-12-24T16:00:00Z"), // 08:00 Thu in LA, 23:00 Thu in Bangkok
    events: [], homework: [], tasks: [],
    elsewhere: [{ nickname: "Mai", timezone: "Asia/Bangkok" }],
  });
  assertStringIncludes(note, "In other time zones: Mai is in Asia/Bangkok (Thu 23:00 there now).");
  const none = buildContextNote({
    nickname: "Dad", role: "parent", parents: ["Dad"], timezone: "America/Los_Angeles", now: new Date(), events: [], homework: [], tasks: [],
  });
  assertEquals(none.includes("other time zones"), false);
});
