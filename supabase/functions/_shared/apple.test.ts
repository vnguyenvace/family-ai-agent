// deno test --allow-all apple.test.ts   (from supabase/functions/_shared)
import { assert, assertEquals } from "jsr:@std/assert@1";

import { appleClientSecret, revokeAppleSignIn } from "./apple.ts";

// A throwaway P-256 key, made here, in the same .p8 (PKCS#8 PEM) form Apple gives.
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
const p8 = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der)).match(/.{1,64}/g)!.join("\n")}\n-----END PRIVATE KEY-----`;
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));

Deno.test("the client secret is a valid ES256 token Apple will accept", async () => {
  const jwt = await appleClientSecret({ teamId: "TEAM123", keyId: "KEY456", privateKey: p8 }, "com.example.app", 1_800_000_000);
  const [h, b, sig] = jwt.split(".");
  assertEquals(JSON.parse(new TextDecoder().decode(fromB64url(h))), { alg: "ES256", kid: "KEY456", typ: "JWT" });
  assertEquals(JSON.parse(new TextDecoder().decode(fromB64url(b))), {
    iss: "TEAM123", iat: 1_800_000_000, exp: 1_800_000_300, aud: "https://appleid.apple.com", sub: "com.example.app",
  });
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, fromB64url(sig), new TextEncoder().encode(`${h}.${b}`));
  assert(ok, "signature verifies with the public key");
});

Deno.test("revoking: swaps the code for a token, then revokes the refresh token", async () => {
  Deno.env.set("APPLE_TEAM_ID", "TEAM123");
  Deno.env.set("APPLE_KEY_ID", "KEY456");
  Deno.env.set("APPLE_PRIVATE_KEY", p8);
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body as URLSearchParams });
    return url.endsWith("/auth/token")
      ? Response.json({ access_token: "a", refresh_token: "r" })
      : new Response("", { status: 200 });
  }) as typeof fetch;
  assertEquals(await revokeAppleSignIn("one-time-code", fake), "revoked");
  assertEquals(calls.map((c) => c.url), ["https://appleid.apple.com/auth/token", "https://appleid.apple.com/auth/revoke"]);
  assertEquals(calls[0].body.get("code"), "one-time-code");
  assertEquals(calls[1].body.get("token"), "r");
  assertEquals(calls[1].body.get("token_type_hint"), "refresh_token");
});

Deno.test("a problem with Apple is reported, never thrown", async () => {
  const failing = (async () => Response.json({ error: "invalid_grant" }, { status: 400 })) as unknown as typeof fetch;
  assertEquals(await revokeAppleSignIn("old-code", failing), "failed: token 400 invalid_grant");
  Deno.env.delete("APPLE_PRIVATE_KEY");
  assertEquals(await revokeAppleSignIn("code", failing), "skipped: Apple key not set");
});
