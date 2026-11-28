// Delivering notifications: log first (so nothing is sent twice), then push via Expo.
import type { Notice } from "./notify-plan.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

// deno-lint-ignore no-explicit-any
type Admin = any;

type PushResult = { ok: boolean; error?: string; deviceGone?: boolean };

async function expoPush(messages: { to: string; title: string; body: string; data: Record<string, unknown> }[]): Promise<PushResult[]> {
  const results: PushResult[] = [];
  const token = Deno.env.get("EXPO_ACCESS_TOKEN"); // only needed if push security is enabled on the Expo project
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(chunk.map((m) => ({ ...m, sound: "default" }))),
      });
      const json = await res.json().catch(() => null);
      const tickets: { status: string; message?: string; details?: { error?: string } }[] = json?.data ?? [];
      if (!res.ok || tickets.length !== chunk.length) {
        const err = json?.errors?.[0]?.message ?? `Expo push failed (${res.status})`;
        chunk.forEach(() => results.push({ ok: false, error: err }));
        continue;
      }
      for (const t of tickets) {
        results.push(
          t.status === "ok"
            ? { ok: true }
            : { ok: false, error: t.message ?? t.details?.error ?? "error", deviceGone: t.details?.error === "DeviceNotRegistered" },
        );
      }
    } catch (e) {
      chunk.forEach(() => results.push({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    }
  }
  return results;
}

/**
 * Send notices to household members. Each one is first claimed in notification_log
 * (unique per member/kind/ref), so overlapping runs can never double-send.
 * Returns the notices that were actually claimed (sent or attempted).
 */
export async function deliver(
  admin: Admin,
  householdId: string,
  notices: Notice[],
  opts: { dryRun?: boolean } = {},
): Promise<(Notice & { delivered: boolean | null; error?: string })[]> {
  if (!notices.length) return [];

  const { data: claimed, error } = await admin
    .from("notification_log")
    .upsert(
      notices.map((n) => ({ household_id: householdId, member_id: n.member_id, kind: n.kind, ref: n.ref, title: n.title, body: n.body })),
      { onConflict: "member_id,kind,ref", ignoreDuplicates: true },
    )
    .select("id, member_id, kind, ref");
  if (error) throw new Error(`notification_log: ${error.message}`);
  if (!claimed?.length) return [];

  const ids = [...new Set(claimed.map((c: { member_id: string }) => c.member_id))];
  const { data: devices } = await admin.from("family_members").select("id, push_token").in("id", ids);
  const tokenOf = new Map<string, string | null>((devices ?? []).map((d: { id: string; push_token: string | null }) => [d.id, d.push_token]));

  const out: (Notice & { delivered: boolean | null; error?: string })[] = [];
  const toSend: { row: { id: number; member_id: string }; notice: Notice; token: string }[] = [];
  for (const row of claimed) {
    const notice = notices.find((n) => n.member_id === row.member_id && n.kind === row.kind && n.ref === row.ref)!;
    const token = tokenOf.get(row.member_id);
    if (!token) {
      await admin.from("notification_log").update({ delivered: null, error: "no device registered" }).eq("id", row.id);
      out.push({ ...notice, delivered: null, error: "no device registered" });
    } else toSend.push({ row, notice, token });
  }

  const results: PushResult[] = opts.dryRun
    ? toSend.map(() => ({ ok: true }))
    : await expoPush(toSend.map((s) => ({ to: s.token, title: s.notice.title, body: s.notice.body, data: { url: s.notice.url } })));

  for (const [i, s] of toSend.entries()) {
    const r = results[i];
    await admin.from("notification_log").update({ delivered: r.ok, error: r.error ?? (opts.dryRun ? "dry run" : null) }).eq("id", s.row.id);
    if (r.deviceGone) await admin.from("family_members").update({ push_token: null }).eq("id", s.row.member_id);
    out.push({ ...s.notice, delivered: r.ok, error: r.error });
  }
  return out;
}
