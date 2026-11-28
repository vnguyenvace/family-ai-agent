-- Family AI Agent – foundations
-- Households with any number of parents and children.
-- Parents see everything in their household. Children see only their own rows,
-- and only events marked visibility = 'child'.

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role      as enum ('parent', 'child');
create type public.event_type       as enum ('school', 'sport', 'appointment', 'social', 'other');
create type public.event_visibility as enum ('parent_only', 'child');
create type public.event_status     as enum ('pending', 'approved', 'rejected');
create type public.homework_status  as enum ('todo', 'in_progress', 'done');
create type public.task_status      as enum ('open', 'done');
create type public.meal_type        as enum ('breakfast', 'lunch', 'dinner', 'snack');
create type public.message_role     as enum ('user', 'assistant');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 80),
  timezone    text not null default 'UTC',
  created_at  timestamptz not null default now()
);

create table public.family_members (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  auth_user_id   uuid unique references auth.users(id) on delete set null,
  nickname       text not null check (length(nickname) between 1 and 40),
  role           public.member_role not null,
  color          text,
  push_token     text,
  calendar_id    text,          -- Apple Calendar id this member's events sync to
  calendar_name  text,
  invite_code    text unique,   -- set until someone claims this member
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (household_id, nickname)
);

create table public.events (
  id                         uuid primary key default gen_random_uuid(),
  household_id               uuid not null references public.households(id) on delete cascade,
  title                      text not null check (length(title) between 1 and 200),
  type                       public.event_type not null default 'other',
  starts_at                  timestamptz not null,
  ends_at                    timestamptz,
  all_day                    boolean not null default false,
  location_label             text,          -- "school", "pool" – never a full address
  recurrence                 text,          -- RFC 5545 RRULE, e.g. FREQ=WEEKLY;BYDAY=TH
  visibility                 public.event_visibility not null default 'parent_only',
  status                     public.event_status not null default 'approved',
  important                  boolean not null default false,  -- alerts on kids' calendars
  remind_minutes_before      integer check (remind_minutes_before between 0 and 10080),
  parent_calendar_event_id   text,          -- copy on the shared parent calendar
  created_by                 uuid references public.family_members(id) on delete set null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

-- Who an event belongs to. No rows = a whole-family event.
create table public.event_members (
  event_id           uuid not null references public.events(id) on delete cascade,
  member_id          uuid not null references public.family_members(id) on delete cascade,
  calendar_event_id  text,                  -- copy on that member's own calendar
  primary key (event_id, member_id)
);

create table public.homework (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.family_members(id) on delete cascade,
  subject       text not null check (length(subject) between 1 and 80),
  description   text,
  due_date      date not null,
  status        public.homework_status not null default 'todo',
  created_by    uuid references public.family_members(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  owner_id      uuid references public.family_members(id) on delete set null,
  title         text not null check (length(title) between 1 and 200),
  category      text,                       -- shopping, forms, payments, ...
  due_at        timestamptz,
  status        public.task_status not null default 'open',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.meals (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  date          date not null,
  meal_type     public.meal_type not null default 'dinner',
  dish          text not null,
  notes         text,
  unique (household_id, date, meal_type)
);

-- Chat history. Written only by the chat Edge Function (service role).
create table public.messages (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.family_members(id) on delete cascade,
  role          public.message_role not null,
  content       jsonb not null,             -- Claude content blocks
  created_at    timestamptz not null default now()
);

create index on public.family_members (household_id);
create index on public.events (household_id, starts_at);
create index on public.event_members (member_id);
create index on public.homework (household_id, member_id, due_date);
create index on public.tasks (household_id, owner_id, status);
create index on public.meals (household_id, date);
create index on public.messages (member_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger touch before update on public.family_members for each row execute function public.touch_updated_at();
create trigger touch before update on public.events         for each row execute function public.touch_updated_at();
create trigger touch before update on public.homework       for each row execute function public.touch_updated_at();
create trigger touch before update on public.tasks          for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Auth helpers (private schema: not exposed through the API)
-- ---------------------------------------------------------------------------
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.current_member() returns public.family_members
language sql stable security definer set search_path = '' as $$
  select m.* from public.family_members m where m.auth_user_id = auth.uid()
$$;

create function private.member_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.family_members where auth_user_id = auth.uid()
$$;

create function private.household_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select household_id from public.family_members where auth_user_id = auth.uid()
$$;

create function private.is_parent() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select role = 'parent' from public.family_members where auth_user_id = auth.uid()),
    false)
$$;

-- True when the current child is attached to this event.
create function private.is_my_event(p_event_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_members em
    where em.event_id = p_event_id
      and em.member_id = (select id from public.family_members where auth_user_id = auth.uid())
  )
$$;

grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.households     enable row level security;
alter table public.family_members enable row level security;
alter table public.events         enable row level security;
alter table public.event_members  enable row level security;
alter table public.homework       enable row level security;
alter table public.tasks          enable row level security;
alter table public.meals          enable row level security;
alter table public.messages       enable row level security;

-- households: members read their own; parents rename it. Created via RPC.
create policy "members read household" on public.households
  for select to authenticated using (id = (select private.household_id()));
create policy "parents update household" on public.households
  for update to authenticated
  using (id = (select private.household_id()) and (select private.is_parent()))
  with check (id = (select private.household_id()));

-- family_members: parents manage the household; a child sees only themself.
create policy "parents read members" on public.family_members
  for select to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()));
create policy "member reads self" on public.family_members
  for select to authenticated using (auth_user_id = (select auth.uid()));
create policy "parents write members" on public.family_members
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));

-- events: parents everything; children read their own child-visible, approved
-- or pending events. Children propose events through propose_event().
create policy "parents manage events" on public.events
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));
create policy "child reads own events" on public.events
  for select to authenticated
  using (household_id = (select private.household_id())
         and visibility = 'child'
         and status <> 'rejected'
         and private.is_my_event(id));

create policy "parents manage event members" on public.event_members
  for all to authenticated
  using ((select private.is_parent()) and exists (
    select 1 from public.events e
    where e.id = event_id and e.household_id = (select private.household_id())))
  with check ((select private.is_parent()) and exists (
    select 1 from public.events e
    where e.id = event_id and e.household_id = (select private.household_id()))
    and exists (
    select 1 from public.family_members m
    where m.id = member_id and m.household_id = (select private.household_id())));
create policy "child reads own event links" on public.event_members
  for select to authenticated using (member_id = (select private.member_id()));

-- homework: parents everything; children keep their own log.
create policy "parents manage homework" on public.homework
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));
create policy "child manages own homework" on public.homework
  for all to authenticated
  using (member_id = (select private.member_id()))
  with check (member_id = (select private.member_id())
              and household_id = (select private.household_id()));

-- tasks: parents everything; children read and complete tasks given to them.
create policy "parents manage tasks" on public.tasks
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));
create policy "child reads own tasks" on public.tasks
  for select to authenticated using (owner_id = (select private.member_id()));
create policy "child updates own tasks" on public.tasks
  for update to authenticated
  using (owner_id = (select private.member_id()))
  with check (owner_id = (select private.member_id())
              and household_id = (select private.household_id()));

-- meals: everyone in the household reads; parents plan.
create policy "members read meals" on public.meals
  for select to authenticated using (household_id = (select private.household_id()));
create policy "parents manage meals" on public.meals
  for all to authenticated
  using (household_id = (select private.household_id()) and (select private.is_parent()))
  with check (household_id = (select private.household_id()) and (select private.is_parent()));

-- messages: each person reads only their own chat. Writes come from the
-- Edge Function with the service role, so there is no insert policy.
create policy "member reads own messages" on public.messages
  for select to authenticated using (member_id = (select private.member_id()));

-- Children may only change status on their tasks, not reassign or retitle.
create function public.guard_child_task_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_parent() and auth.uid() is not null then
    if (new.title, new.category, new.due_at, new.owner_id, new.household_id)
       is distinct from (old.title, old.category, old.due_at, old.owner_id, old.household_id) then
      raise exception 'children can only change the status of a task';
    end if;
  end if;
  return new;
end $$;
create trigger guard_child before update on public.tasks
  for each row execute function public.guard_child_task_update();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- First parent signs up and creates the household.
create function public.create_household(p_name text, p_nickname text, p_timezone text default 'UTC')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_household uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.family_members where auth_user_id = auth.uid()) then
    raise exception 'already a member of a household';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown timezone %', p_timezone;
  end if;
  insert into public.households (name, timezone) values (p_name, p_timezone)
    returning id into v_household;
  insert into public.family_members (household_id, auth_user_id, nickname, role)
    values (v_household, auth.uid(), p_nickname, 'parent');
  return v_household;
end $$;

-- A parent adds a member and gets a one-time invite code to hand over.
create function public.invite_member(p_nickname text, p_role public.member_role)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_parent() then raise exception 'only parents can invite'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.family_members (household_id, nickname, role, invite_code)
    values (private.household_id(), p_nickname, p_role, v_code);
  return v_code;
end $$;

-- The invited person signs up, then claims their member row with the code.
create function public.claim_invite(p_code text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_member uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.family_members where auth_user_id = auth.uid()) then
    raise exception 'already a member of a household';
  end if;
  update public.family_members
     set auth_user_id = auth.uid(), invite_code = null
   where invite_code = upper(trim(p_code)) and auth_user_id is null
   returning id into v_member;
  if v_member is null then raise exception 'invalid invite code'; end if;
  return v_member;
end $$;

-- Every member registers their own Expo push token.
create function public.register_push_token(p_token text)
returns void
language sql security definer set search_path = '' as $$
  update public.family_members set push_token = p_token where auth_user_id = auth.uid();
$$;

-- A child proposes an event for themself; a parent approves it later.
create function public.propose_event(
  p_title text, p_type public.event_type, p_starts_at timestamptz,
  p_ends_at timestamptz default null, p_location_label text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me public.family_members; v_event uuid;
begin
  select * into v_me from private.current_member();
  if v_me.id is null then raise exception 'not a member'; end if;
  insert into public.events (household_id, title, type, starts_at, ends_at, location_label,
                             visibility, status, created_by)
    values (v_me.household_id, p_title, p_type, p_starts_at, p_ends_at, p_location_label,
            'child',
            (case when v_me.role = 'parent' then 'approved' else 'pending' end)::public.event_status,
            v_me.id)
    returning id into v_event;
  insert into public.event_members (event_id, member_id) values (v_event, v_me.id);
  return v_event;
end $$;

revoke execute on function public.create_household, public.invite_member, public.claim_invite,
  public.register_push_token, public.propose_event from public, anon;
grant execute on function public.create_household, public.invite_member, public.claim_invite,
  public.register_push_token, public.propose_event to authenticated;

-- ---------------------------------------------------------------------------
-- Retention: chat history kept for 90 days
-- ---------------------------------------------------------------------------
select cron.schedule(
  'purge-old-messages', '17 3 * * *',
  $$delete from public.messages where created_at < now() - interval '90 days'$$
);
