-- Phase 6: notifications – event reminders, morning briefing, homework nudges, Sunday review.
create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- Occurrences for one household. SECURITY INVOKER: signed-in users still only
-- see what RLS allows; the notify function (service role) names the household.
-- ---------------------------------------------------------------------------
create function public.household_occurrences(p_household uuid, p_from timestamptz, p_to timestamptz)
returns table (
  event_id              uuid,
  occurrence_date       date,
  starts_at             timestamptz,
  ends_at               timestamptz,
  title                 text,
  type                  public.event_type,
  location_label        text,
  all_day               boolean,
  status                public.event_status,
  visibility            public.event_visibility,
  important             boolean,
  recurring             boolean,
  changed               boolean,
  remind_minutes_before integer
)
language sql stable security invoker set search_path = ''
as $$
  with tz as (
    select coalesce((select h.timezone from public.households h where h.id = p_household), 'UTC') as name
  ),
  base as (
    select e.*,
           (e.starts_at at time zone tz.name) as local_start,
           e.ends_at - e.starts_at            as duration,
           tz.name                            as tzname
    from public.events e cross join tz
    where e.status <> 'rejected' and e.household_id = p_household
  ),
  raw as (
    select b.id, (b.local_start)::date as occ_date, b.starts_at as s, b.repeat_days is not null as recurring
    from base b
    where b.repeat_days is null
      and b.starts_at < p_to
      and coalesce(b.ends_at, b.starts_at) >= p_from - interval '1 day'
    union all
    select b.id, g.d::date, ((g.d::date + b.local_start::time) at time zone b.tzname), true
    from base b
    cross join lateral generate_series(
      greatest((p_from at time zone b.tzname)::date - 1, b.local_start::date)::timestamp,
      (p_to at time zone b.tzname)::date::timestamp,
      interval '1 day') as g(d)
    where b.repeat_days is not null
      and (b.repeat_until is null or g.d::date <= b.repeat_until)
      and extract(isodow from g.d)::smallint = any (b.repeat_days)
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
         o.event_id is not null,
         b.remind_minutes_before
  from raw r
  join base b on b.id = r.id
  left join public.event_overrides o on o.event_id = r.id and o.occurrence_date = r.occ_date
  where not coalesce(o.cancelled, false)
    and coalesce(o.starts_at, r.s) >= p_from
    and coalesce(o.starts_at, r.s) <  p_to
  order by 3, 5
$$;

revoke execute on function public.household_occurrences from public, anon;
grant execute on function public.household_occurrences to authenticated, service_role;

-- event_occurrences() is now a thin wrapper for the caller's own household.
drop function public.event_occurrences(timestamptz, timestamptz);
create function public.event_occurrences(p_from timestamptz, p_to timestamptz)
returns table (
  event_id              uuid,
  occurrence_date       date,
  starts_at             timestamptz,
  ends_at               timestamptz,
  title                 text,
  type                  public.event_type,
  location_label        text,
  all_day               boolean,
  status                public.event_status,
  visibility            public.event_visibility,
  important             boolean,
  recurring             boolean,
  changed               boolean,
  remind_minutes_before integer
)
language sql stable security invoker set search_path = ''
as $$
  select * from public.household_occurrences(private.household_id(), p_from, p_to)
$$;

revoke execute on function public.event_occurrences from public, anon;
grant execute on function public.event_occurrences to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- When the daily messages go out (household local time).
-- ---------------------------------------------------------------------------
alter table public.households
  add column briefing_time time not null default '06:00',   -- parents' morning briefing
  add column evening_time  time not null default '18:00';   -- homework nudges, overdue alerts, Sunday review

-- ---------------------------------------------------------------------------
-- Every notification sent (or attempted), one row per person per thing, so
-- nothing is ever sent twice even if the scheduler runs late or overlaps.
-- ---------------------------------------------------------------------------
create table public.notification_log (
  id            bigint generated always as identity primary key,
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.family_members(id) on delete cascade,
  kind          text not null,      -- reminder | briefing | homework | overdue | weekly | approval
  ref           text not null,      -- what it is about, e.g. event_id:date or a local date
  title         text not null,
  body          text not null,
  delivered     boolean,            -- null = no device registered
  error         text,
  created_at    timestamptz not null default now(),
  unique (member_id, kind, ref)
);
create index on public.notification_log (household_id, created_at desc);

alter table public.notification_log enable row level security;
create policy "member reads own notifications" on public.notification_log
  for select to authenticated using (member_id = (select private.member_id()));
create policy "parents read household notifications" on public.notification_log
  for select to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()));

grant select on public.notification_log to authenticated;
grant select, insert, update, delete on public.notification_log to service_role;
revoke all on public.notification_log from anon;

-- ---------------------------------------------------------------------------
-- Scheduler: every 5 minutes, call the notify function. Its URL and shared
-- secret live in Vault (set once per environment, never in this file); until
-- they are set the job does nothing.
-- ---------------------------------------------------------------------------
select cron.schedule(
  'notify-tick', '*/5 * * * *',
  $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'notify_url'),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from vault.decrypted_secrets where name = 'notify_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'notify_cron_secret');
  $$
);

select cron.schedule(
  'purge-old-notifications', '37 3 * * *',
  $$delete from public.notification_log where created_at < now() - interval '90 days'$$
);
