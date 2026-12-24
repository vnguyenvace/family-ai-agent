-- How new families get on: counts only, from data nBOT already keeps (no tracking in the
-- app, no names, no message text). Run it in the Supabase SQL editor:
--   select * from private.growth_funnel(30);   -- families that started in the last 30 days
-- Not callable from the app: only the database owner (the SQL editor) can run it.

create function private.growth_funnel(p_days integer default 30)
returns table (step integer, what text, how_many bigint)
language sql stable security definer set search_path = '' as $$
  with since as (select now() - make_interval(days => p_days) as t),
  fam as (
    select h.id, h.created_at
    from public.households h, since
    where h.created_at >= since.t
  ),
  said as (  -- what each new family's people sent nBOT
    select m.household_id, m.created_at, m.content->0->>'text' as text
    from public.messages m join fam on fam.id = m.household_id
    where m.role = 'user'
  )
  select * from (values
    (1, 'Accounts created (anyone)',
        (select count(*) from auth.users u, since where u.created_at >= since.t)),
    (2, 'Families started',
        (select count(*) from fam)),
    (3, '…added someone else',
        (select count(*) from fam where (select count(*) from public.family_members x where x.household_id = fam.id) > 1)),
    (4, '…asked nBOT something',
        (select count(distinct household_id) from said)),
    (5, '…sent a photo or file',
        (select count(distinct household_id) from said where text like '📷%' or text like '📎%')),
    (6, '…have an event on the calendar',
        (select count(*) from fam where exists (select 1 from public.events e where e.household_id = fam.id))),
    (7, '…came back a week later',
        (select count(distinct said.household_id) from said join fam on fam.id = said.household_id
         where said.created_at >= fam.created_at + interval '7 days'))
  ) as v(step, what, how_many)
  order by step
$$;
revoke execute on function private.growth_funnel(integer) from public, anon, authenticated;
