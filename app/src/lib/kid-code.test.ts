// deno test --no-config app/src/lib/kid-code.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { codeInput, formatKidCode, isPin, kidSignInLink, plainCode, readScannedCode } from './kid-code.ts';

Deno.test('PINs are 4 to 6 digits', () => {
  assertEquals(['1234', '123456'].map(isPin), [true, true]);
  assertEquals(['123', '1234567', '12a4', ' 1234', ''].map(isPin), [false, false, false, false, false]);
});

Deno.test('sign-in codes show with a dash in the middle', () => {
  assertEquals(formatKidCode('SG5528NR'), 'SG55-28NR');
});

Deno.test('code boxes add the dash while typing and tidy pasted codes', () => {
  assertEquals(['a', 'abcd', 'abcde', 'ABCD-EFGH', 'abcd efgh', ' ab-cd-ef-gh ', 'ABCDEFGHIJ'].map(codeInput), [
    'A', 'ABCD', 'ABCD-E', 'ABCD-EFGH', 'ABCD-EFGH', 'ABCD-EFGH', 'ABCD-EFGH',
  ]);
  // Backspace over the dash: "ABCD-" becomes "ABCD", not stuck on the dash.
  assertEquals(codeInput('ABCD-'), 'ABCD');
  assertEquals(plainCode('ab12-cd34'), 'AB12CD34');
});

Deno.test('QR link carries the plain code', () => {
  assertEquals(kidSignInLink('tfst-wcj7'), 'familyagent://kid-sign-in?code=TFSTWCJ7');
});

Deno.test('readScannedCode reads nBOT QR codes and ignores others', () => {
  assertEquals(readScannedCode('https://vnguyenvace.github.io/family-ai-agent/join.html?code=AB12CD34'), { kind: 'invite', code: 'AB12CD34' });
  assertEquals(readScannedCode('familyagent://join?code=ab12cd34'), { kind: 'invite', code: 'AB12CD34' });
  assertEquals(readScannedCode(kidSignInLink('WXYZ-2345')), { kind: 'kid', code: 'WXYZ2345' });
  assertEquals(readScannedCode(' wxyz-2345 '), { kind: 'code', code: 'WXYZ2345' });
  assertEquals(readScannedCode('https://example.com/join.html?code=AB12CD34'), null);
  assertEquals(readScannedCode('familyagent://join?code=SHORT'), null);
  assertEquals(readScannedCode('hello world'), null);
});
