-- Phase 5: Apple Calendar sync.
-- One parent's phone writes event occurrences into a parent calendar and one
-- calendar per child; iCloud sharing carries each calendar to the right people.

-- Which phone syncs, and the parent calendar's id on that phone.
alter table public.households
  add column calendar_sync_member_id uuid references public.family_members(id) on delete set null,
  add column calendar_sync_device    text,          -- random id of the syncing app install
  add column parent_calendar_id      text,
  add column parent_calendar_title   text,
  add column calendar_synced_at      timestamptz;

-- Superseded by calendar_links (one row per synced occurrence).
alter table public.events drop column parent_calendar_event_id;
alter table public.event_members drop column calendar_event_id;

-- Which calendar entry on the sync phone holds which occurrence.
-- event_id has no foreign key on purpose: when an event is deleted the link
-- must survive so the sync can remove the calendar entry.
create table public.calendar_links (
  household_id       uuid not null references public.households(id) on delete cascade,
  target             text not null,        -- 'parent' or a child's member id
  event_id           uuid not null,
  occurrence_date    date not null,
  calendar_event_id  text not null,
  signature          text not null,        -- what was written, to detect changes
  starts_at          timestamptz not null,
  updated_at         timestamptz not null default now(),
  primary key (household_id, target, event_id, occurrence_date)
);

alter table public.calendar_links enable row level security;
create policy "parents manage calendar links" on public.calendar_links
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));

grant select, insert, update, delete on public.calendar_links to authenticated;
grant select, insert, update, delete on public.calendar_links to service_role;
revoke all on public.calendar_links from anon;

-- event_occurrences(): also return the reminder setting, for calendar alerts.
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

revoke execute on function public.event_occurrences from public, anon;
grant execute on function public.event_occurrences to authenticated, service_role;
