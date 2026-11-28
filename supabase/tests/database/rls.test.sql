-- RLS tests: run with `supabase test db`
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Grants: signed-out users have no table access; chat is read-only for users.
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and grantee = 'anon'),
  0, 'anon has no table privileges');
select ok(not has_table_privilege('authenticated', 'public.messages', 'INSERT'),
  'users cannot write chat messages directly');
select ok(not has_table_privilege('authenticated', 'public.households', 'INSERT'),
  'users create households only through create_household()');
select ok(has_table_privilege('service_role', 'public.messages', 'INSERT'),
  'the chat function can save messages');

-- ---------------------------------------------------------------------------
-- Fixtures (as postgres, bypassing RLS)
-- Household H: parents P1, P2; children A, B. Household X: parent Z.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'p1@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', 'p2@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'a@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', 'b@test.local'),
  ('00000000-0000-0000-0000-0000000000f1', 'z@test.local'),
  ('00000000-0000-0000-0000-0000000000e1', 'new@test.local');

insert into public.households (id, name) values
  ('11111111-0000-0000-0000-000000000001', 'H'),
  ('11111111-0000-0000-0000-000000000002', 'X');

insert into public.family_members (id, household_id, auth_user_id, nickname, role) values
  ('22222222-0000-0000-0000-0000000000a1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'P1', 'parent'),
  ('22222222-0000-0000-0000-0000000000a2', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a2', 'P2', 'parent'),
  ('22222222-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'A', 'child'),
  ('22222222-0000-0000-0000-0000000000c2', '11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c2', 'B', 'child'),
  ('22222222-0000-0000-0000-0000000000f1', '11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000f1', 'Z', 'parent');

insert into public.events (id, household_id, title, starts_at, visibility) values
  ('33333333-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'A swim',          now(), 'child'),
  ('33333333-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', 'A pickup',        now(), 'parent_only'),
  ('33333333-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000001', 'B football',      now(), 'child'),
  ('33333333-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000001', 'A+B concert',     now(), 'child'),
  ('33333333-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000001', 'Parents evening', now(), 'parent_only');
insert into public.event_members (event_id, member_id) values
  ('33333333-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1'),
  ('33333333-0000-0000-0000-000000000002', '22222222-0000-0000-0000-0000000000c1'),
  ('33333333-0000-0000-0000-000000000003', '22222222-0000-0000-0000-0000000000c2'),
  ('33333333-0000-0000-0000-000000000004', '22222222-0000-0000-0000-0000000000c1'),
  ('33333333-0000-0000-0000-000000000004', '22222222-0000-0000-0000-0000000000c2');

insert into public.homework (household_id, member_id, subject, due_date) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1', 'Maths', current_date),
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c2', 'English', current_date);

insert into public.tasks (id, household_id, owner_id, title) values
  ('44444444-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1', 'Pack kit'),
  ('44444444-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000a1', 'Pay club fees');

insert into public.messages (household_id, member_id, role, content) values
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1', 'user', '"hi"'),
  ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000a1', 'user', '"hello"');

-- ---------------------------------------------------------------------------
-- Parent P2 (second parent sees everything)
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';

select is((select count(*)::int from public.events), 5, 'second parent sees every event');
select is((select count(*)::int from public.family_members), 4, 'parent sees all household members, not other households');
select is((select count(*)::int from public.homework), 2, 'parent sees all homework');
select is((select count(*)::int from public.messages), 0, 'parent does not read other people''s chats');

-- ---------------------------------------------------------------------------
-- Child A
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';

select results_eq(
  'select title from public.events order by title',
  $$values ('A swim'::text), ('A+B concert'::text)$$,
  'child sees only own child-visible events (incl. shared ones), no pickups, no sibling events');
select is((select count(*)::int from public.family_members), 1, 'child sees only themself');
select is((select count(*)::int from public.homework), 1, 'child sees only own homework');
select is((select count(*)::int from public.tasks), 1, 'child sees only own tasks');
select is((select count(*)::int from public.messages), 1, 'child sees only own chat');

select throws_ok(
  $$insert into public.events (household_id, title, starts_at, visibility)
    values ('11111111-0000-0000-0000-000000000001', 'sneaky', now(), 'child')$$,
  '42501', null, 'child cannot insert events directly');

select lives_ok(
  $$select public.propose_event('Party', 'social', now() + interval '2 days')$$,
  'child can propose an event');
select is((select status::text from public.events where title = 'Party'), 'pending',
  'proposed event is pending and visible to the child');

select lives_ok(
  $$insert into public.homework (household_id, member_id, subject, due_date)
    values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c1', 'Science', current_date)$$,
  'child can log own homework');
select throws_ok(
  $$insert into public.homework (household_id, member_id, subject, due_date)
    values ('11111111-0000-0000-0000-000000000001', '22222222-0000-0000-0000-0000000000c2', 'Fake', current_date)$$,
  '42501', null, 'child cannot add homework for a sibling');

select lives_ok(
  $$update public.tasks set status = 'done' where id = '44444444-0000-0000-0000-000000000001'$$,
  'child can complete own task');
select throws_ok(
  $$update public.tasks set title = 'Renamed' where id = '44444444-0000-0000-0000-000000000001'$$,
  'P0001', 'children can only change the status of a task', 'child cannot retitle a task');

update public.family_members set role = 'parent' where id = '22222222-0000-0000-0000-0000000000c1';
select throws_ok(
  $$select public.invite_member('Friend', 'parent')$$,
  'P0001', 'only parents can invite', 'child cannot invite members');

-- ---------------------------------------------------------------------------
-- Back to a parent: check the child's attempts and the approval flow
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select is((select role::text from public.family_members where id = '22222222-0000-0000-0000-0000000000c1'),
  'child', 'child could not promote themself to parent');
select is((select count(*)::int from public.events where status = 'pending'), 1,
  'parent sees the pending proposal');

-- Invite flow
create temp table invite as select public.invite_member('C', 'child') as code;
grant select on invite to authenticated;

-- ---------------------------------------------------------------------------
-- Other household's parent Z sees nothing of H
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
select is((select count(*)::int from public.events), 0, 'other household sees no events');
select is((select count(*)::int from public.family_members), 1, 'other household sees only own members');

-- ---------------------------------------------------------------------------
-- New user claims the invite and becomes child C
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
select throws_ok($$select public.claim_invite('WRONG123')$$, 'P0001', 'invalid invite code',
  'bad invite code is rejected');
select lives_ok($$select public.claim_invite((select code from invite))$$, 'invite can be claimed');
select results_eq(
  'select nickname, role::text from public.family_members',
  $$values ('C'::text, 'child'::text)$$,
  'claimed member is a child in the household');

select * from finish();
rollback;
