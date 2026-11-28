// deno test --no-config app/src/lib/speech-locale.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { pickSpeechLocale } from './speech-locale.ts';

const IOS = ['en-AU', 'en-GB', 'en-US', 'en-IN', 'vi-VN', 'fr-FR', 'fr-CA', 'zh-CN'];

Deno.test('exact match wins, ignoring case, underscores and -u- extensions', () => {
  assertEquals(pickSpeechLocale('en-AU', IOS), 'en-AU');
  assertEquals(pickSpeechLocale('en_au', IOS), 'en-AU');
  assertEquals(pickSpeechLocale('vi-VN-u-ca-gregory', IOS), 'vi-VN');
});

Deno.test('English with an unsupported region falls back to US English', () => {
  assertEquals(pickSpeechLocale('en-VN', IOS), 'en-US');
  assertEquals(pickSpeechLocale('en-VN', ['en-GB', 'en-AU']), 'en-GB');
});

Deno.test('other languages fall back to the same language, then US English', () => {
  assertEquals(pickSpeechLocale('fr-BE', IOS), 'fr-FR');
  assertEquals(pickSpeechLocale('xx-YY', IOS), 'en-US');
  assertEquals(pickSpeechLocale('', IOS), 'en-US');
  assertEquals(pickSpeechLocale('en-VN', []), 'en-VN', 'if the list is unavailable, try the phone locale');
});
