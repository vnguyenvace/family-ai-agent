// deno test --no-config app/src/lib/sign-in-extras.test.ts
import { assertEquals } from 'jsr:@std/assert@1';

import { firstName, readAuthRedirect } from './auth-redirect.ts';
import { shouldAskForRating } from './rating.ts';

Deno.test('Google sign-in: tokens after "#"', () => {
  assertEquals(
    readAuthRedirect('familyagent://auth-callback#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer'),
    { kind: 'tokens', access_token: 'abc', refresh_token: 'def' },
  );
});

Deno.test('a code after "?", an error, or nothing', () => {
  assertEquals(readAuthRedirect('familyagent://auth-callback?code=xyz'), { kind: 'code', code: 'xyz' });
  assertEquals(
    readAuthRedirect('familyagent://auth-callback?error=access_denied&error_description=The+user+cancelled'),
    { kind: 'error', message: 'The user cancelled' },
  );
  assertEquals(readAuthRedirect('familyagent://auth-callback#error=server_error'), { kind: 'error', message: 'server_error' });
  assertEquals(readAuthRedirect('familyagent://auth-callback'), null);
});

Deno.test('a first name for the nickname', () => {
  assertEquals(firstName('Mai Tran'), 'Mai');
  assertEquals(firstName('  Sam  '), 'Sam');
  assertEquals(firstName(null), '');
});

Deno.test('ask for a rating after the third confirmed change, then not again for 120 days', () => {
  const now = Date.parse('2027-01-10T00:00:00Z');
  assertEquals(shouldAskForRating(2, null, now), false);
  assertEquals(shouldAskForRating(3, null, now), true);
  assertEquals(shouldAskForRating(10, now - 30 * 86_400_000, now), false);
  assertEquals(shouldAskForRating(10, now - 121 * 86_400_000, now), true);
});
