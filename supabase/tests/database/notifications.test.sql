-- household_occurrences() and notification_log.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'p@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'k@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'other@test.local');
insert into public.households (id, name, timezone) values
  ('11111111-0000-0000-0000-000000000001', 'Sydney family', 'Australia/Sydney'),
  ('11111111-0000-0000-0000-000000000002', 'London family', 'Europe/London');
insert into public.family_members (id, household_id, auth_user_id, nickname, role) values
  ('22222222-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Dad', 'parent'),
  ('22222222-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'Mia', 'child'),
  ('22222222-0000-0000-0000-0000000000b1', '11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'Mum', 'parent');

-- Both families have a weekly Monday 08:00 (local) event.
insert into public.events (household_id, title, starts_at, visibility, repeat_days) values
  ('11111111-0000-0000-0000-000000000001', 'Sydney school run', '2026-11-30 08:00 Australia/Sydney', 'parent_only', '{1}'),
  ('11111111-0000-0000-0000-000000000002', 'London school run', '2026-11-30 08:00 Europe/London', 'parent_only', '{1}');

-- As the service role (the notify function): one household at a time, in its own time zone.
set local role service_role;
select results_eq(
  $$select title, to_char(starts_at at time zone 'Australia/Sydney', 'Dy HH24:MI')
    from public.household_occurrences('11111111-0000-0000-0000-000000000001', '2026-12-06', '2026-12-09')$$,
  $$values ('Sydney school run'::text, 'Mon 08:00'::text)$$,
  'only that household, expanded in its time zone');
select results_eq(
  $$select title, to_char(starts_at at time zone 'Europe/London', 'Dy HH24:MI')
    from public.household_occurrences('11111111-0000-0000-0000-000000000002', '2026-12-06', '2026-12-09')$$,
  $$values ('London school run'::text, 'Mon 08:00'::text)$$,
  'a second household uses its own time zone');

insert into public.notification_log (household_id, member_id, kind, ref, title, body) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000a1', 'briefing', '2026-12-07', 'Today', 'x'),
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1', 'homework', '2026-12-07', 'Homework', 'y');
select throws_ok(
  $$insert into public.notification_log (household_id, member_id, kind, ref, title, body)
    values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000a1', 'briefing', '2026-12-07', 'Today', 'again')$$,
  '23505', null, 'the same notification can never be logged twice');

-- Signed-in users: still filtered by RLS, even through household_occurrences().
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
select is((select count(*)::int from public.household_occurrences('11111111-0000-0000-0000-000000000001', '2026-12-06', '2026-12-09')), 0,
  'another family can''t read a household''s events by passing its id');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((select count(*)::int from public.notification_log), 1, 'a child sees only their own notifications');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select is((select count(*)::int from public.notification_log), 2, 'a parent sees the household''s notifications');

select * from finish();
rollback;
