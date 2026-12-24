-- Invites for parents and helpers expire after 7 days if nobody claims them, and parents can
-- renew or cancel one. (Children sign in with their own sign-in code and a parent's approval.)

alter table public.family_members add column invite_expires_at timestamptz;

-- Invites already waiting get 7 days from now.
update public.family_members
   set invite_expires_at = now() + interval '7 days'
 where invite_code is not null and auth_user_id is null;

create or replace function public.invite_member(p_nickname text, p_role public.member_role)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_parent() then raise exception 'only parents can invite'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.family_members (household_id, nickname, role, invite_code, invite_expires_at)
    values (private.household_id(), p_nickname, p_role, v_code, now() + interval '7 days');
  return v_code;
end $$;

create or replace function public.claim_invite(p_code text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_member uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if exists (select 1 from public.family_members where auth_user_id = auth.uid()) then
    raise exception 'already a member of a household';
  end if;
  update public.family_members
     set auth_user_id = auth.uid(), invite_code = null, invite_expires_at = null
   where invite_code = upper(trim(p_code)) and auth_user_id is null
     and (invite_expires_at is null or invite_expires_at > now())
   returning id into v_member;
  if v_member is null then
    if exists (select 1 from public.family_members
                where invite_code = upper(trim(p_code)) and auth_user_id is null) then
      raise exception 'This invite has expired. Ask for a new one.';
    end if;
    raise exception 'invalid invite code';
  end if;
  return v_member;
end $$;

-- A parent gives an unclaimed invite a fresh code and another 7 days (the old code stops working).
create function public.renew_invite(p_member uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_parent() then raise exception 'only parents can renew invites'; end if;
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  update public.family_members
     set invite_code = v_code, invite_expires_at = now() + interval '7 days'
   where id = p_member and household_id = private.household_id()
     and auth_user_id is null and role <> 'child';
  if not found then raise exception 'That invite was already used or removed.'; end if;
  return v_code;
end $$;

-- A parent cancels an invite nobody has claimed yet.
create function public.cancel_invite(p_member uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_parent() then raise exception 'only parents can cancel invites'; end if;
  delete from public.family_members
   where id = p_member and household_id = private.household_id()
     and auth_user_id is null and role <> 'child';
  if not found then raise exception 'That invite was already used or removed.'; end if;
end $$;

revoke execute on function public.renew_invite(uuid) from public, anon;
revoke execute on function public.cancel_invite(uuid) from public, anon;
grant execute on function public.renew_invite(uuid) to authenticated;
grant execute on function public.cancel_invite(uuid) to authenticated;
