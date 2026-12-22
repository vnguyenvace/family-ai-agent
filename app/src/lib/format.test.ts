// deno test --no-config app/src/lib/format.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { hideNextLine, parseFormatted } from './format.ts';

Deno.test('bold spans and lists', () => {
  const lines = parseFormatted('Swimming is at **4pm** at the **pool**.\n- Towel\n2. Goggles\nplain');
  assertEquals(lines[0].spans, [
    { text: 'Swimming is at ', bold: false },
    { text: '4pm', bold: true },
    { text: ' at the ', bold: false },
    { text: 'pool', bold: true },
    { text: '.', bold: false },
  ]);
  assertEquals([lines[1].kind, lines[1].marker, lines[1].spans[0].text], ['bullet', '•', 'Towel']);
  assertEquals([lines[2].kind, lines[2].marker], ['number', '2.']);
  assertEquals(lines[3], { kind: 'text', spans: [{ text: 'plain', bold: false }] });
});

Deno.test('unfinished bold stays as typed', () => {
  assertEquals(parseFormatted('a **b')[0].spans, [{ text: 'a **b', bold: false }]);
});

Deno.test('the follow-up line is hidden while streaming, at every stage', () => {
  const full = 'Done.\n[[next: Add a list | Remind me]]';
  for (let n = 'Done.\n'.length; n <= full.length; n++) {
    assertEquals(hideNextLine(full.slice(0, n)), 'Done.', `at ${n} chars`);
  }
  assertEquals(hideNextLine('An [example] in text'), 'An [example] in text');
  assertEquals(hideNextLine('No brackets'), 'No brackets');
});
