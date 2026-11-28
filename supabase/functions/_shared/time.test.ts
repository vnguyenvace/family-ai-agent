import { assertEquals, assertThrows } from "jsr:@std/assert@1";

import { addDays, describeRepeat, fmtSpan, isoDays, localDate, localToUtc } from "./time.ts";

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
  assertEquals(describeRepeat([6], 2, "2027-03-27"), "every Sat (every 2 weeks) until Sat 27 Mar");
});
