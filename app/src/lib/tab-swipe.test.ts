// deno test --no-config app/src/lib/tab-swipe.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { swipeTarget } from './tab-swipe.ts';

const W = 393; // iPhone 15 Pro width in points

Deno.test('swiping left moves one tab right, swiping right moves one tab left', () => {
  assertEquals(swipeTarget('/', -200, 0, W), '/chat');
  assertEquals(swipeTarget('/chat', -200, 0, W), '/family');
  assertEquals(swipeTarget('/chat', 200, 0, W), '/');
  assertEquals(swipeTarget('/family', 200, 0, W), '/chat');
});

Deno.test('nothing beyond the first and last tab', () => {
  assertEquals(swipeTarget('/', 300, 0, W), null);
  assertEquals(swipeTarget('/family', -300, 0, W), null);
});

Deno.test('a quarter of the screen is not enough; 40% is', () => {
  assertEquals(swipeTarget('/', -W / 4, 0, W), null);
  assertEquals(swipeTarget('/', -W / 4, -2000, W), null, 'not even as a fast flick');
  assertEquals(swipeTarget('/', -W * 0.35, 0, W), null, 'a slow third stays');
  assertEquals(swipeTarget('/', -W * 0.4, 0, W), '/chat');
});

Deno.test('a quick flick of a third of the screen goes', () => {
  assertEquals(swipeTarget('/', -W * 0.34, -900, W), '/chat');
  assertEquals(swipeTarget('/', -W * 0.34, 900, W), null, 'a flick back the other way cancels');
});

Deno.test('other screens are left alone', () => {
  assertEquals(swipeTarget('/calendar', -300, 0, W), null);
  assertEquals(swipeTarget('/planner', 300, 0, W), null);
});
