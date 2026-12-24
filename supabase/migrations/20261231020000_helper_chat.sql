-- Helpers can now chat with nBOT to ask for events and to-dos. Everything they add still
-- waits for a parent. Two additions:
--  * a helper's event request can be for the children too ("Max's swim class moved to 4pm"),
--    not only for the helper;
--  * at most 10 requests waiting at a time per helper (events and to-dos together), from
--    chat or the quick-add buttons, so nobody can flood the parents.

create function private.waiting_requests(p_member uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.events e where e.created_by = p_member and e.status = 'pending')::int
       + (select count(*) from public.tasks t where t.created_by = p_member and not t.approved and t.status = 'open')::int
$$;
revoke execute on function private.waiting_requests(uuid) from public, anon;

create or replace function private.check_waiting_requests(p_member uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.waiting_requests(p_member) >= 10 then
    raise exception 'You have 10 requests waiting for a parent. Ask a parent to look at them, then add more.';
  end if;
end $$;
revoke execute on function private.check_waiting_requests(uuid) from public, anon;

-- propose_event: same as before, plus who it is for (helpers only: themself and/or children).
-- Older apps call it without p_member_ids and get the old behaviour.
drop function public.propose_event(text, public.event_type, timestamptz, timestamptz, text);
create function public.propose_event(
  p_title text, p_type public.event_type, p_starts_at timestamptz,
  p_ends_at timestamptz default null, p_location_label text default null,
  p_member_ids uuid[] default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.family_members;
  v_event uuid;
  v_members uuid[];
begin
  select * into v_me from private.current_member();
  if v_me.id is null then raise exception 'not a member'; end if;

  v_members := array[v_me.id];
  if v_me.role = 'helper' then
    perform private.check_waiting_requests(v_me.id);
    if p_member_ids is not null and cardinality(p_member_ids) > 0 then
      if exists (
        select 1 from unnest(p_member_ids) as x(id)
        where x.id <> v_me.id
          and not exists (select 1 from public.family_members m
                          where m.id = x.id and m.household_id = v_me.household_id and m.role = 'child')
      ) then
        raise exception 'A helper''s request can be for themself or the children';
      end if;
      select array_agg(distinct x) into v_members from unnest(p_member_ids) as x;
    end if;
  end if;

  insert into public.events (household_id, title, type, starts_at, ends_at, location_label,
                             visibility, status, created_by)
    values (v_me.household_id, p_title, p_type, p_starts_at, p_ends_at, p_location_label,
            'child',
            (case when v_me.role = 'parent' then 'approved' else 'pending' end)::public.event_status,
            v_me.id)
    returning id into v_event;
  insert into public.event_members (event_id, member_id) select v_event, unnest(v_members);
  return v_event;
end $$;
revoke execute on function public.propose_event(text, public.event_type, timestamptz, timestamptz, text, uuid[]) from public, anon;
grant execute on function public.propose_event(text, public.event_type, timestamptz, timestamptz, text, uuid[]) to authenticated;

-- A helper's new to-do: unapproved (as before), and only while fewer than 10 are waiting.
create or replace function private.tasks_helper_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select private.is_helper()) then
    if tg_op = 'INSERT' then
      perform private.check_waiting_requests(private.member_id());
      new.approved := false;
    else
      new.approved := old.approved;
    end if;
  end if;
  return new;
end $$;
