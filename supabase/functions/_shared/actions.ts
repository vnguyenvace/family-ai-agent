// Carry out a confirmed proposal. `db` is the confirming person's RLS-scoped
// client, so the database has the final say on what they may change.
import type { ActionKind, Me } from "./tools.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Payload = Record<string, any>;

async function check<T>(p: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) {
    throw new Error(error.code === "42501" ? "You don't have permission to make that change." : error.message);
  }
  return data;
}

export async function executeAction(db: Db, me: Me, kind: ActionKind, p: Payload): Promise<void> {
  switch (kind) {
    case "create_event": {
      if (p.child) {
        await check(db.rpc("propose_event", {
          p_title: p.title,
          p_type: p.type,
          p_starts_at: p.starts_at,
          p_ends_at: p.ends_at,
          p_location_label: p.location_label,
          ...(p.member_ids?.length ? { p_member_ids: p.member_ids } : {}), // a helper's request for the children
        }));
        return;
      }
      const { member_ids, ...fields } = p;
      const ev = await check<{ id: string }>(
        db.from("events").insert({ ...fields, household_id: me.household_id, created_by: me.id }).select("id").single(),
      );
      if (member_ids?.length) {
        const { error } = await db.from("event_members").insert(
          member_ids.map((member_id: string) => ({ event_id: ev.id, member_id })),
        );
        if (error) {
          await db.from("events").delete().eq("id", ev.id); // keep it all-or-nothing
          throw new Error(error.message);
        }
      }
      return;
    }

    case "update_event": {
      if (p.occurrence_date) {
        const { data: existing } = await db.from("event_overrides").select("*")
          .eq("event_id", p.event_id).eq("occurrence_date", p.occurrence_date).maybeSingle();
        await check(db.from("event_overrides").upsert({
          event_id: p.event_id,
          occurrence_date: p.occurrence_date,
          cancelled: false,
          starts_at: p.starts_at ?? existing?.starts_at ?? null,
          ends_at: p.starts_at ? p.ends_at : existing?.ends_at ?? null,
          title: p.title ?? existing?.title ?? null,
          location_label: p.location_label ?? existing?.location_label ?? null,
        }));
        return;
      }
      if (Object.keys(p.fields ?? {}).length) {
        const rows = await check<unknown[]>(db.from("events").update(p.fields).eq("id", p.event_id).select("id"));
        if (!rows.length) throw new Error("That event no longer exists or you can't change it.");
      }
      if (p.member_ids) {
        await check(db.from("event_members").delete().eq("event_id", p.event_id));
        if (p.member_ids.length) {
          await check(db.from("event_members").insert(
            p.member_ids.map((member_id: string) => ({ event_id: p.event_id, member_id })),
          ));
        }
      }
      return;
    }

    case "delete_event": {
      if (p.occurrence_date) {
        await check(db.from("event_overrides").upsert({
          event_id: p.event_id,
          occurrence_date: p.occurrence_date,
          cancelled: true,
        }));
        return;
      }
      const rows = await check<unknown[]>(db.from("events").delete().eq("id", p.event_id).select("id"));
      if (!rows.length) throw new Error("That event no longer exists or you can't delete it.");
      return;
    }

    case "review_event": {
      const rows = await check<unknown[]>(
        db.from("events").update({ status: p.approve ? "approved" : "rejected" })
          .eq("id", p.event_id).eq("status", "pending").select("id"),
      );
      if (!rows.length) throw new Error("That event is no longer waiting for approval.");
      return;
    }

    case "add_homework":
      await check(db.from("homework").insert({ ...p, household_id: me.household_id, created_by: me.id }));
      return;

    case "update_homework": {
      const rows = await check<unknown[]>(db.from("homework").update(p.fields).eq("id", p.homework_id).select("id"));
      if (!rows.length) throw new Error("That homework no longer exists or you can't change it.");
      return;
    }

    case "add_task":
      await check(db.from("tasks").insert({ ...p, household_id: me.household_id }));
      return;

    case "complete_task": {
      const rows = await check<unknown[]>(db.from("tasks").update({ status: "done" }).eq("id", p.task_id).select("id"));
      if (!rows.length) throw new Error("That task no longer exists or you can't change it.");
      return;
    }

    case "set_meal":
      await check(db.from("meals").upsert({ ...p, household_id: me.household_id }, { onConflict: "household_id,date,meal_type" }));
      return;

    default:
      throw new Error(`Unknown action ${kind satisfies never}`);
  }
}
