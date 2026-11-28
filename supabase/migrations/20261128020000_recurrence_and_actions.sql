-- Phase 3/4: recurring events, one-off changes, agent proposals and an audit log.

-- ---------------------------------------------------------------------------
-- Recurrence: structured instead of an RRULE string, so Postgres can expand it.
-- ---------------------------------------------------------------------------
alter table public.events drop column recurrence;
alter table public.events
  add column repeat_days        smallint[],          -- ISO weekdays 1 (Mon) .. 7 (Sun); null = one-off
  add column repeat_every_weeks smallint not null default 1,
  add column repeat_until       date,                -- last local date an occurrence may fall on
  add constraint events_repeat_days_valid check (
    repeat_days is null
    or (cardinality(repeat_days) between 1 and 7 and repeat_days <@ array[1,2,3,4,5,6,7]::smallint[])),
  add constraint events_repeat_every_valid check (repeat_every_weeks between 1 and 52);

-- One occurrence of a recurring event moved, renamed or cancelled.
create table public.event_overrides (
  event_id         uuid not null references public.events(id) on delete cascade,
  occurrence_date  date not null,          -- local date of the original occurrence
  cancelled        boolean not null default false,
  starts_at        timestamptz,
  ends_at          timestamptz,
  title            text,
  location_label   text,
  primary key (event_id, occurrence_date)
);

alter table public.event_overrides enable row level security;

create policy "parents manage overrides" on public.event_overrides
  for all to authenticated
  using ((select private.is_parent()) and exists (
    select 1 from public.events e where e.id = event_id and e.household_id = (select private.household_id())))
  with check ((select private.is_parent()) and exists (
    select 1 from public.events e where e.id = event_id and e.household_id = (select private.household_id())));
create policy "child reads overrides of own events" on public.event_overrides
  for select to authenticated using (private.is_my_event(event_id));

grant select, insert, update, delete on public.event_overrides to authenticated;
grant select, insert, update, delete on public.event_overrides to service_role;

-- Every occurrence that starts in [p_from, p_to), with overrides applied.
-- SECURITY INVOKER: the caller's RLS decides which events appear.
create function public.event_occurrences(p_from timestamptz, p_to timestamptz)
returns table (
  event_id        uuid,
  occurrence_date date,
  starts_at       timestamptz,
  ends_at         timestamptz,
  title           text,
  type            public.event_type,
  location_label  text,
  all_day         boolean,
  status          public.event_status,
  visibility      public.event_visibility,
  important       boolean,
  recurring       boolean,
  changed         boolean
)
language sql stable security invoker set search_path = ''
as $$
  with tz as (
    select coalesce((select h.timezone from public.households h where h.id = private.household_id()), 'UTC') as name
  ),
  base as (
    select e.*,
           (e.starts_at at time zone tz.name) as local_start,
           e.ends_at - e.starts_at            as duration,
           tz.name                            as tzname
    from public.events e cross join tz
    where e.status <> 'rejected'
  ),
  raw as (
    -- one-off events
    select b.id, (b.local_start)::date as occ_date, b.starts_at as s, b.ends_at as en, b.repeat_days is not null as recurring
    from base b
    where b.repeat_days is null
      and b.starts_at < p_to
      and coalesce(b.ends_at, b.starts_at) >= p_from - interval '1 day'
    union all
    -- recurring events: walk the local days in the window
    select b.id, g.d::date, ((g.d::date + b.local_start::time) at time zone b.tzname), null, true
    from base b
    cross join lateral generate_series(
      greatest((p_from at time zone b.tzname)::date - 1, b.local_start::date)::timestamp,
      (p_to at time zone b.tzname)::date::timestamp,
      interval '1 day') as g(d)
    where b.repeat_days is not null
      and (b.repeat_until is null or g.d::date <= b.repeat_until)
      and extract(isodow from g.d)::smallint = any (b.repeat_days)
      -- every N weeks, counting weeks from the Monday of the first occurrence
      and ((g.d::date - (b.local_start::date - (extract(isodow from b.local_start)::int - 1))) / 7)
          % b.repeat_every_weeks = 0
  )
  select b.id,
         r.occ_date,
         coalesce(o.starts_at, r.s),
         case when o.ends_at is not null then o.ends_at
              when b.duration is not null then coalesce(o.starts_at, r.s) + b.duration
              else null end,
         coalesce(o.title, b.title),
         b.type,
         coalesce(o.location_label, b.location_label),
         b.all_day,
         b.status,
         b.visibility,
         b.important,
         r.recurring,
         o.event_id is not null
  from raw r
  join base b on b.id = r.id
  left join public.event_overrides o on o.event_id = r.id and o.occurrence_date = r.occ_date
  where not coalesce(o.cancelled, false)
    and coalesce(o.starts_at, r.s) >= p_from
    and coalesce(o.starts_at, r.s) <  p_to
  order by 3, 5
$$;

revoke execute on function public.event_occurrences from public, anon;
grant execute on function public.event_occurrences to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Agent proposals awaiting the user's confirmation
-- ---------------------------------------------------------------------------
create type public.action_status as enum ('pending', 'confirmed', 'cancelled', 'failed');

create table public.pending_actions (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.family_members(id) on delete cascade,
  message_id    uuid references public.messages(id) on delete set null,  -- the reply that proposed it
  kind          text not null,
  payload       jsonb not null,
  summary       text not null,                                          -- shown on the confirm card
  status        public.action_status not null default 'pending',
  error         text,
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);
create index on public.pending_actions (member_id, created_at desc);
create index on public.pending_actions (message_id);

alter table public.pending_actions enable row level security;
create policy "member reads own actions" on public.pending_actions
  for select to authenticated using (member_id = (select private.member_id()));

grant select on public.pending_actions to authenticated;      -- written only by Edge Functions
grant select, insert, update, delete on public.pending_actions to service_role;

-- ---------------------------------------------------------------------------
-- Audit log of every tool the agent ran
-- ---------------------------------------------------------------------------
create table public.tool_calls (
  id            bigint generated always as identity primary key,
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid references public.family_members(id) on delete set null,
  tool          text not null,
  input         jsonb not null,
  ok            boolean not null,
  error         text,
  created_at    timestamptz not null default now()
);
create index on public.tool_calls (household_id, created_at desc);

alter table public.tool_calls enable row level security;
create policy "parents read household tool calls" on public.tool_calls
  for select to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()));

grant select on public.tool_calls to authenticated;
grant select, insert, update, delete on public.tool_calls to service_role;

-- Same retention as chat.
select cron.schedule(
  'purge-old-agent-records', '27 3 * * *',
  $$delete from public.tool_calls where created_at < now() - interval '90 days';
    delete from public.pending_actions where created_at < now() - interval '90 days';$$
);

-- ---------------------------------------------------------------------------
-- Privileges: no automatic grants on new tables (local stacks add them by
-- default); every table states its grants explicitly, as above.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
revoke all on public.event_overrides, public.pending_actions, public.tool_calls from anon;
revoke insert, update, delete, truncate, references, trigger on public.pending_actions, public.tool_calls from authenticated;
revoke truncate, references, trigger on public.event_overrides from authenticated;
