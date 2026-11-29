-- Each child signs in with their own code instead of a shared family code.
--   A child enters their sign-in code and the family PIN; a parent still approves every sign-in.
--   Children never see a list of their siblings, and a parent can give one child a new code
--   without affecting the others.

drop function public.kid_family(text);
drop function public.kid_request(text, uuid, text, text);
alter table public.households drop column family_code;

-- Every member gets one (only children's are used). 8 characters without look-alikes.
alter table public.family_members
  add column kid_code text not null unique default private.random_code(8);

-- Check the child's code and the family PIN, then open a sign-in request.
-- Returns a status instead of raising, so wrong guesses are recorded.
create function public.kid_request(p_kid_code text, p_pin text, p_secret_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid; v_member uuid; v_nickname text;
  v_hash text; v_failed int; v_locked timestamptz;
  v_request uuid;
begin
  select m.household_id, m.id, m.nickname into v_household, v_member, v_nickname
    from public.family_members m
   where m.kid_code = private.normal_code(p_kid_code) and m.role = 'child';
  if v_member is null then return jsonb_build_object('error', 'not_found'); end if;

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
       where member_id = v_member and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('error', 'too_many');
  end if;
  -- One open request per child: a new one expires any still waiting (kept, so it still counts above).
  update public.kid_requests set expires_at = now()
   where member_id = v_member and status = 'pending' and expires_at > now();
  insert into public.kid_requests (household_id, member_id, secret_hash)
    values (v_household, v_member, p_secret_hash)
    returning id into v_request;
  return jsonb_build_object('request_id', v_request, 'household_id', v_household, 'nickname', v_nickname);
end $$;

-- A parent gives a child a new sign-in code (the old one stops working; signed-in phones stay signed in).
create function public.new_kid_code(p_member uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_parent() then raise exception 'only parents can change sign-in codes'; end if;
  update public.family_members set kid_code = private.random_code(8)
   where id = p_member and household_id = private.household_id() and role = 'child'
   returning kid_code into v_code;
  if v_code is null then raise exception 'child not found'; end if;
  return v_code;
end $$;

revoke execute on function public.kid_request(text, text, text), public.new_kid_code(uuid)
  from public, anon, authenticated;
grant execute on function public.kid_request(text, text, text) to service_role;
grant execute on function public.new_kid_code(uuid) to authenticated;
