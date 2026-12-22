-- Children can add to-dos for themselves from the Today checklist
-- (they could already read and tick off their own; parents manage everyone's).
create policy "child adds own tasks" on public.tasks
  for insert to authenticated
  with check (owner_id = (select private.member_id())
              and household_id = (select private.household_id()));
