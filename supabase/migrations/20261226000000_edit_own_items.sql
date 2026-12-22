-- Editing and removing from the app.
-- Parents already manage every event, to-do and homework. Children and helpers already
-- edit their own to-dos (and children their own homework). Added here:
--   * anyone deletes their own to-dos;
--   * anyone withdraws an event request they made while it is still waiting.
create policy "member deletes own tasks" on public.tasks
  for delete to authenticated using (owner_id = (select private.member_id()));

create policy "member withdraws own pending event" on public.events
  for delete to authenticated
  using (created_by = (select private.member_id()) and status = 'pending');
