// deno test --no-config app/src/lib/kid-code.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { formatKidCode, isPin } from './kid-code.ts';

Deno.test('PINs are 4 to 6 digits', () => {
  assertEquals(['1234', '123456'].map(isPin), [true, true]);
  assertEquals(['123', '1234567', '12a4', ' 1234', ''].map(isPin), [false, false, false, false, false]);
});

Deno.test('sign-in codes show with a dash in the middle', () => {
  assertEquals(formatKidCode('SG5528NR'), 'SG55-28NR');
});
