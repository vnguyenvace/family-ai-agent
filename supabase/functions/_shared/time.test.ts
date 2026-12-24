import { assertEquals, assertThrows } from "jsr:@std/assert@1";

import { addDays, describeMonthly, describeRepeat, fmtSpan, isoDays, localDate, localToUtc, sameClock, validTimeZone, zoneLabel } from "./time.ts";

const SYD = "Australia/Sydney";

Deno.test("local time to UTC across the Sydney DST change", () => {
  assertEquals(localToUtc("2026-09-24T17:00", SYD).toISOString(), "2026-09-24T07:00:00.000Z"); // AEST +10
  assertEquals(localToUtc("2026-10-08T17:00", SYD).toISOString(), "2026-10-08T06:00:00.000Z"); // AEDT +11
  assertEquals(localToUtc("2026-12-03", SYD).toISOString(), "2026-12-02T13:00:00.000Z"); // local midnight
});

Deno.test("invalid local times are rejected", () => {
  assertThrows(() => localToUtc("2026-02-30T10:00", SYD));
  assertThrows(() => localToUtc("next thursday", SYD));
  assertThrows(() => localToUtc("2026-12-03T25:00", SYD));
});

Deno.test("dates outside the current year show the year", () => {
  assertEquals(fmtSpan(new Date("2025-12-03T06:00:00Z"), null, SYD), "Wed, 3 Dec 2025, 17:00");
});

Deno.test("local date and formatting", () => {
  assertEquals(localDate(new Date("2026-12-02T14:00:00Z"), SYD), "2026-12-03");
  assertEquals(addDays("2026-12-31", 1), "2027-01-01");
  assertEquals(
    fmtSpan(new Date("2026-12-03T06:00:00Z"), new Date("2026-12-03T07:00:00Z"), SYD),
    "Thu 3 Dec, 17:00–18:00",
  );
  assertEquals(fmtSpan(new Date("2026-12-02T13:00:00Z"), null, SYD, true), "Thu 3 Dec (all day)");
});

Deno.test("repeat helpers", () => {
  assertEquals(isoDays(["TH", "TU", "TH"]), [2, 4]);
  assertEquals(describeRepeat([2, 4], 1, null), "every Tue, Thu");
  const nextYear = new Date().getUTCFullYear() + 1;
  assertEquals(describeRepeat([6], 2, `${nextYear}-03-27`).endsWith(` 27 Mar ${nextYear}`), true, "other years show the year");
});

Deno.test("monthly repeats read naturally", () => {
  assertEquals(describeMonthly(10, null), "every month on the 10th");
  assertEquals(describeMonthly(1, null), "every month on the 1st");
  assertEquals(describeMonthly(22, null), "every month on the 22nd");
  assertEquals(describeMonthly(13, null), "every month on the 13th");
});

Deno.test("time zone helpers", () => {
  assertEquals(validTimeZone("Asia/Bangkok"), "Asia/Bangkok");
  assertEquals(validTimeZone("Mars/Olympus"), null);
  assertEquals(validTimeZone(42), null);
  assertEquals(zoneLabel("America/Los_Angeles"), "Los Angeles time");
  assertEquals(sameClock("Asia/Bangkok", "Asia/Ho_Chi_Minh"), true);
  assertEquals(sameClock("Asia/Bangkok", "America/New_York"), false);
});
