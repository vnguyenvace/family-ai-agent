// deno test --no-config app/src/lib/tutor.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { tutorSuggestions } from './tutor.ts';

const hw = [
  { subject: 'Maths', description: 'Fractions, pages 40–45', due_date: '2026-12-24', who: 'Lily' },
  { subject: 'Spelling', description: "10 words for Friday's test", due_date: '2026-12-23', who: 'Max' },
];

Deno.test("children get help with their own homework first, soonest first", () => {
  assertEquals(tutorSuggestions(hw, false), [
    'Help me practise my spelling words',
    'Help me with Maths: Fractions, pages 40–45',
    "Quiz me on what I'm learning",
    'Why is the sky blue?',
  ]);
});

Deno.test('parents get "how do I explain" for each child', () => {
  assertEquals(tutorSuggestions(hw, true).slice(0, 2), [
    "How do I explain Max's spelling homework?",
    "How do I explain Lily's maths homework?",
  ]);
});

Deno.test('no homework: just the general ones', () => {
  assertEquals(tutorSuggestions([], false), ["Quiz me on what I'm learning", 'Why is the sky blue?']);
});
