// deno test --no-config app/src/lib/time-zone.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { placeName, sameClock } from './time-zone.ts';

Deno.test('placeName turns a zone into a place', () => {
  assertEquals(placeName('America/Los_Angeles'), 'Los Angeles');
  assertEquals(placeName('Asia/Bangkok'), 'Bangkok');
  assertEquals(placeName('UTC'), 'UTC');
});

Deno.test('sameClock compares the time shown now', () => {
  const at = new Date('2026-12-22T12:00:00Z');
  assertEquals(sameClock('Asia/Bangkok', 'Asia/Ho_Chi_Minh', at), true);
  assertEquals(sameClock('Asia/Bangkok', 'America/Los_Angeles', at), false);
  assertEquals(sameClock('Asia/Bangkok', 'Not/AZone', at), false);
});
