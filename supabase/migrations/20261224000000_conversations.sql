-- Separate chat conversations, listed in a History screen.
-- Everything said so far becomes one "Earlier chats" conversation per person.
create table public.conversations (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  member_id     uuid not null references public.family_members(id) on delete cascade,
  title         text not null default 'New chat' check (length(title) between 1 and 80),
  kind          text not null default 'chat' check (kind in ('chat', 'summaries')), -- summaries: daily/weekly briefings
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.conversations (member_id, updated_at desc);

alter table public.messages add column conversation_id uuid references public.conversations(id) on delete cascade;
create index on public.messages (conversation_id, created_at desc);

-- Existing messages: one conversation per person.
insert into public.conversations (household_id, member_id, title, created_at, updated_at)
  select household_id, member_id, 'Earlier chats', min(created_at), max(created_at)
  from public.messages group by household_id, member_id;
update public.messages m set conversation_id = c.id
  from public.conversations c
  where c.member_id = m.member_id and m.conversation_id is null;

-- Each person sees, renames and deletes only their own conversations; the server writes them.
alter table public.conversations enable row level security;
create policy "member reads own conversations" on public.conversations
  for select to authenticated using (member_id = (select private.member_id()));
create policy "member renames own conversations" on public.conversations
  for update to authenticated
  using (member_id = (select private.member_id()))
  with check (member_id = (select private.member_id()));
create policy "member deletes own conversations" on public.conversations
  for delete to authenticated using (member_id = (select private.member_id()));
grant select, update, delete on public.conversations to authenticated;
grant select, insert, update, delete on public.conversations to service_role;
revoke all on public.conversations from anon;
