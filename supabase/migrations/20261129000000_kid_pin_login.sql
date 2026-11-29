-- Kids join and sign in without an email address, with a parent's approval.
--   1. Parents set one family PIN (Family tab).
--   2. A child enters the family code, taps their name and types the family PIN.
--   3. That creates a sign-in request; parents get a push and approve or deny it.
--   4. Once approved, the child's phone is signed in (the kid-login Edge Function creates
--      their login the first time, using an address they never see).
-- The same steps cover joining for the first time and signing in on a new phone.

create extension if not exists pgcrypto with schema extensions;

-- 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
create function private.random_code(p_len int default 8)
returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 31), 1), '')
    from extensions.gen_random_bytes(p_len) b, generate_series(0, p_len - 1) i
$$;

alter table public.households
  add column family_code text unique default private.random_code(8);
update public.households set family_code = private.random_code(8) where family_code is null;
alter table public.households alter column family_code set not null;

-- The family PIN, bcrypt-hashed. Wrong guesses lock it: 5 in a row for 15 minutes,
-- 20 until a parent sets it again.
create table private.family_pins (
  household_id     uuid primary key references public.households(id) on delete cascade,
  pin_hash         text not null,
  failed_attempts  int not null default 0,
  locked_until     timestamptz,
  updated_at       timestamptz not null default now()
);
alter table private.family_pins enable row level security;  -- no policies: functions only

create type public.kid_request_status as enum ('pending', 'approved', 'denied', 'used');

-- A child asking to sign in on a phone. The phone holds a secret; only its hash is stored.
create table public.kid_requests (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  member_id    uuid not null references public.family_members(id) on delete cascade,
  secret_hash  text not null,
  status       public.kid_request_status not null default 'pending',
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  decided_by   uuid references public.family_members(id) on delete set null,
  decided_at   timestamptz
);
create index on public.kid_requests (household_id, status);
create index on public.kid_requests (member_id, created_at desc);

alter table public.kid_requests enable row level security;
create policy "parents read household sign-in requests" on public.kid_requests
  for select to authenticated using (household_id = private.household_id() and private.is_parent());
grant select (id, household_id, member_id, status, created_at, expires_at, decided_by, decided_at)
  on public.kid_requests to authenticated;
grant select, insert, update, delete on public.kid_requests to service_role;
revoke all on public.kid_requests from anon;
revoke all on private.family_pins from public, anon, authenticated;

create function private.valid_pin(p_pin text) returns boolean
language sql immutable set search_path = '' as $$ select p_pin ~ '^[0-9]{4,6}$' $$;

create function private.normal_code(p_code text) returns text
language sql immutable set search_path = '' as $$ select upper(replace(trim(p_code), '-', '')) $$;

-- ---------------------------------------------------------------------------
-- Parents (app)
-- ---------------------------------------------------------------------------

-- Set or change the family PIN; also unlocks it.
create function public.set_family_pin(p_pin text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_parent() then raise exception 'only parents can set the family PIN'; end if;
  if not private.valid_pin(p_pin) then raise exception 'The PIN must be 4 to 6 numbers'; end if;
  insert into private.family_pins (household_id, pin_hash)
    values (private.household_id(), extensions.crypt(p_pin, extensions.gen_salt('bf')))
  on conflict (household_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
end $$;

create function public.family_pin_is_set()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.family_pins where household_id = private.household_id())
$$;

-- Approve or deny a child's sign-in request.
create function public.decide_kid_request(p_request uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_me public.family_members;
begin
  select * into v_me from private.current_member();
  if v_me.role is distinct from 'parent' then raise exception 'only parents can approve'; end if;
  update public.kid_requests
     set status = (case when p_approve then 'approved' else 'denied' end)::public.kid_request_status,
         decided_by = v_me.id, decided_at = now()
   where id = p_request and household_id = v_me.household_id
     and status = 'pending' and expires_at > now();
  if not found then raise exception 'This request has expired or was already answered'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- kid-login Edge Function (service role only)
-- ---------------------------------------------------------------------------

-- The children of the family with this code, for the "who are you?" step.
create function public.kid_family(p_family_code text)
returns table (member_id uuid, nickname text, color text, family_name text, pin_set boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.nickname, m.color, h.name,
         exists (select 1 from private.family_pins p where p.household_id = h.id)
    from public.households h
    join public.family_members m on m.household_id = h.id and m.role = 'child'
   where h.family_code = private.normal_code(p_family_code)
   order by m.nickname
$$;

-- Check the family PIN and open a sign-in request. Returns a status instead of raising,
-- so wrong guesses are recorded.
create function public.kid_request(p_family_code text, p_member uuid, p_pin text, p_secret_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid; v_nickname text;
  v_hash text; v_failed int; v_locked timestamptz;
  v_request uuid;
begin
  select h.id, m.nickname into v_household, v_nickname
    from public.households h
    join public.family_members m on m.household_id = h.id
   where h.family_code = private.normal_code(p_family_code) and m.id = p_member and m.role = 'child';
  if v_household is null then return jsonb_build_object('error', 'not_found'); end if;

  select pin_hash, failed_attempts, locked_until into v_hash, v_failed, v_locked
    from private.family_pins where household_id = v_household for update;
  if v_hash is null then return jsonb_build_object('error', 'no_pin'); end if;
  if v_failed >= 20 then return jsonb_build_object('error', 'locked_reset'); end if;
  if v_locked > now() then return jsonb_build_object('error', 'locked'); end if;

  if v_hash <> extensions.crypt(coalesce(p_pin, ''), v_hash) then
    update private.family_pins
       set failed_attempts = failed_attempts + 1,
           locked_until = case when (failed_attempts + 1) % 5 = 0 then now() + interval '15 minutes' end
     where household_id = v_household;
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  update private.family_pins set failed_attempts = 0, locked_until = null where household_id = v_household;

  -- Don't let a child flood the parents with requests.
  if (select count(*) from public.kid_requests
       where member_id = p_member and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'too_many');
  end if;
  -- One open request per child: a new one expires any still waiting (kept, so it still counts above).
  update public.kid_requests set expires_at = now()
   where member_id = p_member and status = 'pending' and expires_at > now();
  insert into public.kid_requests (household_id, member_id, secret_hash)
    values (v_household, p_member, p_secret_hash)
    returning id into v_request;
  return jsonb_build_object('request_id', v_request, 'household_id', v_household, 'nickname', v_nickname);
end $$;

-- The child's phone asks how its request is going. An approval can be used once,
-- within 30 minutes of the request.
create function public.kid_request_status(p_request uuid, p_secret_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_req public.kid_requests; v_user uuid;
begin
  update public.kid_requests set status = 'used'
   where id = p_request and secret_hash = p_secret_hash
     and status = 'approved' and created_at > now() - interval '30 minutes'
   returning * into v_req;
  if v_req.id is not null then
    select auth_user_id into v_user from public.family_members where id = v_req.member_id;
    return jsonb_build_object('status', 'approved', 'member_id', v_req.member_id, 'auth_user_id', v_user);
  end if;

  select * into v_req from public.kid_requests where id = p_request and secret_hash = p_secret_hash;
  if v_req.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if v_req.status = 'pending' and v_req.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  if v_req.status in ('approved', 'used') then return jsonb_build_object('status', 'expired'); end if;
  return jsonb_build_object('status', v_req.status);
end $$;

-- First sign-in: attach the login the function just created to the child.
create function public.kid_link_user(p_member uuid, p_user uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.family_members set auth_user_id = p_user, invite_code = null
   where id = p_member and role = 'child' and auth_user_id is null;
  return found;
end $$;

revoke execute on function public.set_family_pin, public.family_pin_is_set, public.decide_kid_request,
  public.kid_family, public.kid_request, public.kid_request_status, public.kid_link_user
  from public, anon, authenticated;
grant execute on function public.set_family_pin, public.family_pin_is_set, public.decide_kid_request
  to authenticated;
grant execute on function public.kid_family, public.kid_request, public.kid_request_status,
  public.kid_link_user to service_role;

-- Old requests are of no use after a day.
select cron.schedule(
  'purge-kid-requests', '23 3 * * *',
  $$delete from public.kid_requests where created_at < now() - interval '1 day'$$
);
