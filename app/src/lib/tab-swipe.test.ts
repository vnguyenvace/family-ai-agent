// deno test --no-config app/src/lib/tab-swipe.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { swipeTarget } from './tab-swipe.ts';

Deno.test('swiping left moves one tab right, swiping right moves one tab left', () => {
  assertEquals(swipeTarget('/', -100, 0), '/chat');
  assertEquals(swipeTarget('/chat', -100, 0), '/family');
  assertEquals(swipeTarget('/chat', 100, 0), '/');
  assertEquals(swipeTarget('/family', 100, 0), '/chat');
});

Deno.test('nothing beyond the first and last tab', () => {
  assertEquals(swipeTarget('/', 100, 0), null);
  assertEquals(swipeTarget('/family', -100, 0), null);
});

Deno.test('a short drag stays; a quick flick goes', () => {
  assertEquals(swipeTarget('/', -40, -100), null);
  assertEquals(swipeTarget('/', -40, -900), '/chat');
  assertEquals(swipeTarget('/', -40, 900), null, 'a flick back the other way cancels');
  assertEquals(swipeTarget('/', -10, -2000), null, 'too small to be a swipe');
});

Deno.test('other screens are left alone', () => {
  assertEquals(swipeTarget('/calendar', -100, 0), null);
  assertEquals(swipeTarget('/planner', 100, 0), null);
});
