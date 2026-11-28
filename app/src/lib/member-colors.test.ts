// deno test --no-config app/src/lib/member-colors.test.ts
import { assertEquals, assertNotEquals } from 'jsr:@std/assert@1';

import { assignMissingColors, colorOf, FAMILY_COLOR, fallbackColor, MEMBER_PALETTE } from './member-colors.ts';

Deno.test('new members get distinct colours, oldest first, skipping colours in use', () => {
  const out = assignMissingColors([
    { id: 'mia', color: null, created_at: '2026-11-28T10:00:00Z' },
    { id: 'dad', color: MEMBER_PALETTE[0], created_at: '2026-11-28T09:00:00Z' },
    { id: 'leo', color: null, created_at: '2026-11-28T11:00:00Z' },
  ]);
  assertEquals(out, [{ id: 'mia', color: MEMBER_PALETTE[1] }, { id: 'leo', color: MEMBER_PALETTE[2] }]);
});

Deno.test('five family members all get different colours', () => {
  const fam = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, color: null, created_at: `2026-11-28T0${i}:00:00Z` }));
  const colors = assignMissingColors(fam).map((x) => x.color);
  assertEquals(new Set(colors).size, 5);
});

Deno.test('stored colours are kept; fallbacks are stable; no member means family grey', () => {
  assertEquals(assignMissingColors([{ id: 'x', color: '#123456' }]), []);
  assertEquals(colorOf({ id: 'x', color: '#123456' }), '#123456');
  assertEquals(colorOf({ id: 'x', color: null }), fallbackColor('x'));
  assertEquals(fallbackColor('x'), fallbackColor('x'));
  assertNotEquals(colorOf(undefined), MEMBER_PALETTE[0]);
  assertEquals(colorOf(null), FAMILY_COLOR);
});
