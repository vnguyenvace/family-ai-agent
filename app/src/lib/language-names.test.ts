// deno test --no-config app/src/lib/language-names.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { localeName } from './language-names.ts';

Deno.test('locale codes become readable names', () => {
  assertEquals(localeName('en-AU'), 'English (Australia)');
  assertEquals(localeName('en-US'), 'English (US)');
  assertEquals(localeName('vi-VN'), 'Vietnamese (Vietnam)');
  assertEquals(localeName('zh-CN'), 'Chinese (China)');
  assertEquals(localeName('zh-Hans-CN'), 'Chinese (China)');
  assertEquals(localeName('yue-CN'), 'Cantonese (China)');
  assertEquals(localeName('en_GB'), 'English (UK)');
  assertEquals(localeName('fr'), 'French');
  assertEquals(localeName('xx-QQ'), 'xx (QQ)', 'unknown parts fall back to the code');
});
