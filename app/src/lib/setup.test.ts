// deno test --no-config app/src/lib/setup.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { isAttachment, setupSteps, showSetup } from './setup.ts';

const fresh = { members: 1, snapped: false, calendar: false, asked: false };

Deno.test('a brand-new parent has four steps to do', () => {
  const steps = setupSteps(fresh);
  assertEquals(steps.map((s) => [s.id, s.done]), [['family', false], ['snap', false], ['calendar', false], ['ask', false]]);
  assertEquals(showSetup(steps, false), true);
});

Deno.test('steps tick off from the family data', () => {
  const steps = setupSteps({ members: 3, snapped: true, calendar: false, asked: true });
  assertEquals(steps.filter((s) => !s.done).map((s) => s.id), ['calendar']);
});

Deno.test('gone once everything is done, or when hidden', () => {
  assertEquals(showSetup(setupSteps({ members: 2, snapped: true, calendar: true, asked: true }), false), false);
  assertEquals(showSetup(setupSteps(fresh), true), false);
});

Deno.test('photos and files are recognised in the chat history', () => {
  assertEquals(isAttachment('📷 Photo\nAdd the dates'), true);
  assertEquals(isAttachment('📎 term-dates.pdf'), true);
  assertEquals(isAttachment('What is on this week?'), false);
  assertEquals(isAttachment(undefined), false);
});
