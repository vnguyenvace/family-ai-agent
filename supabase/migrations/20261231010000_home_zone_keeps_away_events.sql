-- Changing the family's home time zone ("Make New York home") used to re-read every
-- event without its own zone in the new home zone. Two kinds must not move:
--  * all-day events: they were saved at midnight home time, so in a zone behind it
--    they would slip to the day before;
--  * repeating events whose people all live elsewhere (a helper who stays in Thailand):
--    their clock should not start following the new home's daylight saving.
-- Both keep the old home zone as their own.
create or replace function public.set_household_timezone(p_timezone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid := private.household_id();
  v_old text;
begin
  if not private.is_parent() then raise exception 'only parents can change the home time zone'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown timezone %', p_timezone;
  end if;
  select h.timezone into v_old from public.households h where h.id = v_household;

  if v_old is not null and v_old <> p_timezone then
    update public.events e set timezone = v_old
    where e.household_id = v_household
      and e.timezone is null
      and (
        e.all_day
        or ((e.repeat_days is not null or e.repeat_month_day is not null)
            and exists (select 1 from public.event_members em where em.event_id = e.id)
            and not exists (
              select 1 from public.event_members em
              join public.family_members m on m.id = em.member_id
              where em.event_id = e.id
                -- Someone who is where the new home is, or whose phone hasn't said: they move with it.
                and (m.timezone is null
                     or (now() at time zone m.timezone) = (now() at time zone p_timezone))))
      );
  end if;

  update public.households set timezone = p_timezone where id = v_household;
end $$;
