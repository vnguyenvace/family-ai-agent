// What comes back from a web sign-in (Google) to familyagent://auth-callback.
// Pure, for Deno tests.

export const AUTH_REDIRECT = 'familyagent://auth-callback';

export type AuthRedirect =
  | { kind: 'tokens'; access_token: string; refresh_token: string }
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string };

/** Tokens arrive after "#" (or a code after "?"); an error can arrive in either. */
export function readAuthRedirect(url: string): AuthRedirect | null {
  const [beforeHash, hash = ''] = url.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  new URLSearchParams(hash).forEach((v, k) => params.set(k, v));
  const error = params.get('error_description') ?? params.get('error');
  if (error) return { kind: 'error', message: error.replace(/\+/g, ' ') };
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (access_token && refresh_token) return { kind: 'tokens', access_token, refresh_token };
  const code = params.get('code');
  if (code) return { kind: 'code', code };
  return null;
}

/** A first name to suggest as the nickname, from what Apple or Google told us. */
export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? '';
}
