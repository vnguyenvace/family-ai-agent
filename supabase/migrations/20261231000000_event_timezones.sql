-- A repeating event can keep its clock time in its own time zone, e.g. a helper in
-- Thailand whose "every Monday 9am" should stay 9am there while the family's home
-- clocks change for daylight saving. Null means the family's home time zone (as before).
create function private.is_time_zone(p_name text)
returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  perform timestamptz '2000-01-01 00:00Z' at time zone p_name;
  return true;
exception when others then
  return false;
end;
$$;

alter table public.events
  add column timezone text,
  add constraint events_timezone_valid check (timezone is null or (length(timezone) <= 64 and private.is_time_zone(timezone)));

-- Same as before, but each event repeats in its own time zone when it has one.
create or replace function public.household_occurrences(p_household uuid, p_from timestamptz, p_to timestamptz)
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
           (e.starts_at at time zone coalesce(e.timezone, tz.name)) as local_start,
           e.ends_at - e.starts_at                                  as duration,
           coalesce(e.timezone, tz.name)                            as tzname
    from public.events e cross join tz
    where e.status <> 'rejected' and e.household_id = p_household
  ),
  raw as (
    select b.id, (b.local_start)::date as occ_date, b.starts_at as s, b.repeat_days is not null as recurring
    from base b
    where b.repeat_days is null and b.repeat_month_day is null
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
    union all
    -- Monthly on a day of the month; in shorter months, on the last day (the 31st -> 30 April).
    select b.id, m.occ, ((m.occ + b.local_start::time) at time zone b.tzname), true
    from base b
    cross join lateral (
      select (date_trunc('month', g.mo)::date
              + (least(b.repeat_month_day,
                       extract(day from date_trunc('month', g.mo) + interval '1 month - 1 day')::int) - 1)) as occ
      from generate_series(
        date_trunc('month', greatest((p_from at time zone b.tzname)::date - 1, b.local_start::date)::timestamp),
        (p_to at time zone b.tzname)::date::timestamp,
        interval '1 month') as g(mo)
    ) m
    where b.repeat_month_day is not null
      and m.occ >= b.local_start::date
      and (b.repeat_until is null or m.occ <= b.repeat_until)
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
