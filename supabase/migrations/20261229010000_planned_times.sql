-- "Plan my day": a to-do or homework can be given a time slot on the day's timeline.
-- This is when someone means to do it, separate from when it is due.
alter table public.tasks
  add column planned_start timestamptz,
  add column planned_minutes smallint check (planned_minutes between 5 and 480);
alter table public.homework
  add column planned_start timestamptz,
  add column planned_minutes smallint check (planned_minutes between 5 and 480);
