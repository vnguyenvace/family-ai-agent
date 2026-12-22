-- Claude token usage, one row per assistant reply or summary, so cost per
-- family can be measured over time (logs only keep about a day).
-- Written by the chat and notify functions; read with app/scripts/usage-report.mjs.
-- No personal content: only counts, the model and which family it was for.
create table public.ai_usage (
  id                  bigint generated always as identity primary key,
  household_id        uuid not null references public.households(id) on delete cascade,
  member_id           uuid references public.family_members(id) on delete set null,
  kind                text not null check (kind in ('chat', 'summary')),
  model               text not null,                -- the model that answered (fallbacks can differ)
  steps               integer not null default 1,   -- Claude calls in this reply (tool look-ups add steps)
  input_tokens        integer not null default 0,   -- uncached input
  output_tokens       integer not null default 0,   -- includes thinking
  cache_read_tokens   integer not null default 0,
  cache_write_5m_tokens integer not null default 0,
  cache_write_1h_tokens integer not null default 0,
  had_image           boolean not null default false,
  failed              boolean not null default false, -- the reply errored after some steps were billed
  created_at          timestamptz not null default now()
);
create index on public.ai_usage (household_id, created_at desc);

-- Only the server reads and writes it.
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select, insert, update, delete on public.ai_usage to service_role;
