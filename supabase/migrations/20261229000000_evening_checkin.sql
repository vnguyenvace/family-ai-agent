-- Evening check-in for parents: tomorrow's plan, what to pack, unfinished homework.
alter table public.households
  add column checkin_time time not null default '19:30';
