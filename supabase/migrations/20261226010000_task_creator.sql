-- Who added each to-do, so children and helpers can change and delete the ones they
-- added themselves, while jobs a parent gave them stay tick-off only.
-- Existing to-dos have no recorded creator: for children they stay tick-off only.
alter table public.tasks
  add column created_by uuid references public.family_members(id) on delete set null
  default (private.member_id());

-- Delete: only to-dos you added yourself (parents can still delete any).
drop policy "member deletes own tasks" on public.tasks;
create policy "member deletes tasks they added" on public.tasks
  for delete to authenticated
  using (owner_id = (select private.member_id()) and created_by = (select private.member_id()));

-- Edit: non-parents may change the name, category and due date of to-dos they added;
-- on anything else only the status. Nobody but a parent reassigns or re-attributes one.
create or replace function public.guard_child_task_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.is_parent() and auth.uid() is not null then
    if (new.owner_id, new.household_id, new.created_by)
       is distinct from (old.owner_id, old.household_id, old.created_by) then
      raise exception 'only a parent can reassign a to-do';
    end if;
    if old.created_by is distinct from private.member_id()
       and (new.title, new.category, new.due_at) is distinct from (old.title, old.category, old.due_at) then
      raise exception 'you can only tick off a to-do a parent gave you';
    end if;
  end if;
  return new;
end $$;
