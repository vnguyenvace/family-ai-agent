-- event_occurrences(): recurrence expansion, overrides, DST and RLS.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'p@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'k@test.local');
insert into public.households (id, name, timezone) values
  ('11111111-0000-0000-0000-000000000001', 'H', 'Australia/Sydney');
insert into public.family_members (id, household_id, auth_user_id, nickname, role) values
  ('22222222-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'Dad', 'parent'),
  ('22222222-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'Mia', 'child');

-- Swimming: Thursdays 17:00-18:00 Sydney from Thu 24 Sep 2026 (AEST, +10) until 22 Oct.
-- Sydney switches to daylight time (AEDT, +11) on Sun 4 Oct 2026.
insert into public.events (id, household_id, title, starts_at, ends_at, visibility, repeat_days, repeat_until) values
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'Swimming',
   '2026-09-24 17:00 Australia/Sydney', '2026-09-24 18:00 Australia/Sydney', 'child', '{4}', '2026-10-22');
-- Football: Saturdays every 2 weeks, parent-only logistics.
insert into public.events (id, household_id, title, starts_at, visibility, repeat_days, repeat_every_weeks) values
  ('33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'Football pickup',
   '2026-09-26 09:00 Australia/Sydney', 'parent_only', '{6}', 2);
-- One-off.
insert into public.events (id, household_id, title, starts_at, visibility) values
  ('33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'Dentist',
   '2026-10-07 10:00 Australia/Sydney', 'parent_only');
insert into public.event_members (event_id, member_id) values
  ('33333333-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1');

-- Swimming on 8 Oct moved to 16:00; 15 Oct cancelled.
insert into public.event_overrides (event_id, occurrence_date, starts_at, ends_at) values
  ('33333333-0000-0000-0000-000000000001', '2026-10-08', '2026-10-08 16:00 Australia/Sydney', '2026-10-08 17:00 Australia/Sydney');
insert into public.event_overrides (event_id, occurrence_date, cancelled) values
  ('33333333-0000-0000-0000-000000000001', '2026-10-15', true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select results_eq(
  $$select occurrence_date, to_char(starts_at at time zone 'Australia/Sydney', 'HH24:MI'), changed
    from public.event_occurrences('2026-09-01', '2026-11-30') where title = 'Swimming'$$,
  $$values ('2026-09-24'::date, '17:00', false), ('2026-10-01'::date, '17:00', false),
           ('2026-10-08'::date, '16:00', true),  ('2026-10-22'::date, '17:00', false)$$,
  'weekly: moved occurrence applied, cancelled one skipped, stops at repeat_until');

select is(
  (select to_char(starts_at at time zone 'UTC', 'HH24:MI') from public.event_occurrences('2026-10-21', '2026-10-23') where title = 'Swimming'),
  '06:00', 'after the DST change, 17:00 local is 06:00 UTC (was 07:00)');
select is(
  (select to_char(starts_at at time zone 'UTC', 'HH24:MI') from public.event_occurrences('2026-09-24', '2026-09-25') where title = 'Swimming'),
  '07:00', 'before the DST change, 17:00 local is 07:00 UTC');

select is(
  (select to_char(ends_at - starts_at, 'HH24:MI') from public.event_occurrences('2026-10-01', '2026-10-02') where title = 'Swimming'),
  '01:00', 'occurrences keep the original duration');

select results_eq(
  $$select occurrence_date from public.event_occurrences('2026-09-20', '2026-11-01') where title = 'Football pickup'$$,
  $$values ('2026-09-26'::date), ('2026-10-10'::date), ('2026-10-24'::date)$$,
  'fortnightly: every second Saturday from the first');

select is((select count(*)::int from public.event_occurrences('2026-10-07 00:00 Australia/Sydney', '2026-10-08 00:00 Australia/Sydney') where title = 'Dentist'), 1,
  'one-off events are included in their window');
select is((select count(*)::int from public.event_occurrences('2026-10-08 00:00 Australia/Sydney', '2026-10-09 00:00 Australia/Sydney') where title = 'Dentist'), 0,
  'one-off events are excluded outside their window');
select results_eq(
  $$select occurrence_date from public.event_occurrences('2027-01-01 00:00 Australia/Sydney', '2027-02-01 00:00 Australia/Sydney') where title = 'Football pickup'$$,
  $$values ('2027-01-02'::date), ('2027-01-16'::date), ('2027-01-30'::date)$$,
  'open-ended repeats keep going, still on the fortnightly cycle');

-- Child: sees her swimming (with overrides), never parent-only events.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select is((select count(*)::int from public.event_occurrences('2026-09-01', '2026-11-30')), 4,
  'child sees only her own occurrences');
select is((select count(*)::int from public.event_overrides), 2, 'child can read overrides of her own events');
select throws_ok(
  $$insert into public.event_overrides (event_id, occurrence_date, cancelled)
    values ('33333333-0000-0000-0000-000000000001', '2026-10-01', true)$$,
  '42501', null, 'child cannot cancel an occurrence');

select * from finish();
rollback;
