-- What a helper can see and do. Everything else stays parent-only.
--
-- Already allowed by existing policies that only look at "your own rows" (not the role):
--   * read, tick off and add their own to-dos (tasks.owner_id = me)
--   * read their own event links and the household's name, time zone and meal plan
-- Added here:
--   * read approved calendar events a parent has assigned to them (any visibility),
--     and one-off changes to those events.
-- Helpers never see homework, other people's events or to-dos, chats, or sign-in codes.

create function private.is_helper() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select role = 'helper' from public.family_members where auth_user_id = auth.uid()),
    false)
$$;
revoke execute on function private.is_helper() from public, anon;
grant execute on function private.is_helper() to authenticated;

create policy "helper reads assigned events" on public.events
  for select to authenticated
  using (household_id = (select private.household_id())
         and status = 'approved'
         and (select private.is_helper())
         and private.is_my_event(id));
