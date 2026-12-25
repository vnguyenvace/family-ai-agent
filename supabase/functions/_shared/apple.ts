// Cancelling nBOT's access to someone's Apple ID when they delete their account (Apple requires
// it for apps with Sign in with Apple). The app sends a fresh one-time code from Apple; we swap
// it for a token and revoke that token. Needs three function secrets from the Sign in with
// Apple key: APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY (the .p8 file's text).

const APPLE = "https://appleid.apple.com";
export const APPLE_CLIENT_ID = "com.vnguyen.family-ai-agent";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

/** The short-lived signed "client secret" Apple asks for, made from the .p8 key. */
export async function appleClientSecret(
  key: { teamId: string; keyId: string; privateKey: string },
  clientId = APPLE_CLIENT_ID,
  now = Math.floor(Date.now() / 1000),
): Promise<string> {
  const pem = key.privateKey.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const signingKey = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64urlJson({ alg: "ES256", kid: key.keyId, typ: "JWT" });
  const body = b64urlJson({ iss: key.teamId, iat: now, exp: now + 300, aud: APPLE, sub: clientId });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
}

/**
 * Swap the one-time code for a token and revoke it. Returns what happened, for the log; never
 * throws, so a problem with Apple never stops an account being deleted.
 */
export async function revokeAppleSignIn(code: string, fetcher: typeof fetch = fetch): Promise<string> {
  const teamId = Deno.env.get("APPLE_TEAM_ID");
  const keyId = Deno.env.get("APPLE_KEY_ID");
  const privateKey = Deno.env.get("APPLE_PRIVATE_KEY");
  if (!teamId || !keyId || !privateKey) return "skipped: Apple key not set";
  try {
    const secret = await appleClientSecret({ teamId, keyId, privateKey });
    const form = (fields: Record<string, string>) => ({
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: APPLE_CLIENT_ID, client_secret: secret, ...fields }),
    });
    const tokenRes = await fetcher(`${APPLE}/auth/token`, form({ grant_type: "authorization_code", code }));
    const tokens = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok) return `failed: token ${tokenRes.status} ${tokens.error ?? ""}`.trim();
    const [token, hint] = tokens.refresh_token ? [tokens.refresh_token, "refresh_token"] : [tokens.access_token, "access_token"];
    if (!token) return "failed: no token from Apple";
    const revokeRes = await fetcher(`${APPLE}/auth/revoke`, form({ token, token_type_hint: hint }));
    return revokeRes.ok ? "revoked" : `failed: revoke ${revokeRes.status}`;
  } catch (e) {
    return `failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}
