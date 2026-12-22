-- Helpers can ask to add events and to-dos; a parent approves them.
--
-- To-dos: a helper's new to-do starts unapproved, and a helper can never change
-- the approval themselves (enforced here, whatever the app sends).
alter table public.tasks add column approved boolean not null default true;

create function private.tasks_helper_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select private.is_helper()) then
    if tg_op = 'INSERT' then
      new.approved := false;
    else
      new.approved := old.approved;
    end if;
  end if;
  return new;
end $$;
create trigger helper_guard before insert or update on public.tasks
  for each row execute function private.tasks_helper_guard();

-- Events: helpers propose with propose_event() (status 'pending', like children).
-- They see their own pending requests as well as approved events assigned to them.
drop policy "helper reads assigned events" on public.events;
create policy "helper reads assigned events" on public.events
  for select to authenticated
  using (household_id = (select private.household_id())
         and status <> 'rejected'
         and (select private.is_helper())
         and private.is_my_event(id));
