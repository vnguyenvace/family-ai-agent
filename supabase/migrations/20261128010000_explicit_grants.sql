-- Explicit table privileges for the API roles.
-- Hosted projects no longer grant these by default, and local stacks grant
-- everything, so state them here to get the same, least-privilege result in both.
-- RLS policies still decide which rows each signed-in user can touch.

revoke all on all tables in schema public from anon, authenticated;

-- Signed-out users get no table access at all.

-- Signed-in users: only the operations the app and RLS policies are designed for.
grant select, update                 on public.households     to authenticated;
grant select, insert, update, delete on public.family_members to authenticated;
grant select, insert, update, delete on public.events         to authenticated;
grant select, insert, update, delete on public.event_members  to authenticated;
grant select, insert, update, delete on public.homework       to authenticated;
grant select, insert, update, delete on public.tasks          to authenticated;
grant select, insert, update, delete on public.meals          to authenticated;
grant select                         on public.messages       to authenticated; -- written only by the chat function

-- Edge Functions and cron jobs (bypass RLS, still need privileges).
grant select, insert, update, delete on all tables in schema public to service_role;
