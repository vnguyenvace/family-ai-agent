-- Each person's phone reports the time zone it is in, so the assistant and notifications
-- use local time for that person (a parent on a trip gets the morning briefing at 7am there).
-- The household's time zone stays the family's "home" time: repeating events follow it.

alter table public.family_members add column timezone text;

-- The app calls this when it opens or comes back to the front. Anyone may set their own.
create function public.set_my_timezone(p_timezone text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown timezone %', p_timezone;
  end if;
  update public.family_members set timezone = p_timezone
    where auth_user_id = auth.uid() and timezone is distinct from p_timezone;
end $$;

-- A parent moves the family's home time zone (the "Make it home" card, or Settings).
create function public.set_household_timezone(p_timezone text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_parent() then raise exception 'only parents can change the home time zone'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown timezone %', p_timezone;
  end if;
  update public.households set timezone = p_timezone where id = private.household_id();
end $$;

revoke execute on function public.set_my_timezone(text) from public, anon;
revoke execute on function public.set_household_timezone(text) from public, anon;
grant execute on function public.set_my_timezone(text) to authenticated;
grant execute on function public.set_household_timezone(text) to authenticated;
