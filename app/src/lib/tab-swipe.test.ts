// deno test --no-config app/src/lib/tab-swipe.test.ts
import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';

import { dragPosition, pageLook, pageTarget, tabIndex } from './tab-swipe.ts';

const W = 393; // iPhone 15 Pro width in points

Deno.test('tabs by path; other screens are not tabs', () => {
  assertEquals(tabIndex('/'), 0);
  assertEquals(tabIndex('/chat'), 1);
  assertEquals(tabIndex('/family'), 2);
  assertEquals(tabIndex('/calendar'), -1);
});

Deno.test('swiping left moves one page right, swiping right moves one page left', () => {
  assertEquals(pageTarget(0, -200, 0, W), 1);
  assertEquals(pageTarget(1, -200, 0, W), 2);
  assertEquals(pageTarget(1, 200, 0, W), 0);
  assertEquals(pageTarget(2, 200, 0, W), 1);
});

Deno.test('nothing beyond the first and last page', () => {
  assertEquals(pageTarget(0, 300, 0, W), 0);
  assertEquals(pageTarget(2, -300, 0, W), 2);
});

Deno.test('a quarter of the screen is not enough; 40% is', () => {
  assertEquals(pageTarget(0, -W / 4, 0, W), 0);
  assertEquals(pageTarget(0, -W / 4, -2000, W), 0, 'not even as a fast flick');
  assertEquals(pageTarget(0, -W * 0.35, 0, W), 0, 'a slow third stays');
  assertEquals(pageTarget(0, -W * 0.4, 0, W), 1);
});

Deno.test('a quick flick of a third of the screen goes', () => {
  assertEquals(pageTarget(0, -W * 0.34, -900, W), 1);
  assertEquals(pageTarget(0, -W * 0.34, 900, W), 0, 'a flick back the other way cancels');
});

Deno.test('pages follow the finger one-to-one, and stretch past the ends', () => {
  assertAlmostEquals(dragPosition(1, -W / 2, W), 1.5);
  assertAlmostEquals(dragPosition(1, W / 2, W), 0.5);
  assertAlmostEquals(dragPosition(0, W, W), -0.25, 1e-9, 'a full pull before Today moves a quarter');
  assertAlmostEquals(dragPosition(2, -W, W), 2.25);
});

Deno.test('the page being left shrinks and dims a little; the current one is untouched', () => {
  assertEquals(pageLook(1, 1, W), { translateX: 0, scale: 1, opacity: 1 });
  const leaving = pageLook(0, 0.5, W);
  assertAlmostEquals(leaving.translateX, -W / 2);
  assertAlmostEquals(leaving.scale, 0.985);
  assertAlmostEquals(leaving.opacity, 0.925);
  assertEquals(pageLook(2, 0, W).scale, 0.97, 'no smaller than 97%, however far away');
});
