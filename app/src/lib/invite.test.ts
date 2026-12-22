// deno test --no-config app/src/lib/invite.test.ts
import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { inviteLink, inviteMessage } from './invite.ts';

Deno.test('invite link carries the plain code', () => {
  assertEquals(inviteLink('3fdc-27d6'), 'https://vnguyenvace.github.io/family-ai-agent/join.html?code=3FDC27D6');
});

Deno.test('invite message has the link, the App Store and the formatted code', () => {
  const m = inviteMessage('Hannah', '3FDC27D6', 'helper');
  assertStringIncludes(m, 'Hi Hannah!');
  assertStringIncludes(m, 'to help with our family to-dos');
  assertStringIncludes(m, 'join.html?code=3FDC27D6');
  assertStringIncludes(m, 'apps.apple.com/app/id6840402481');
  assertStringIncludes(m, 'invite code 3FDC-27D6');
  assertStringIncludes(inviteMessage('Alison', 'C7744DA0', 'parent'), 'to join our family');
});
