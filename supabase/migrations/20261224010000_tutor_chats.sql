-- Tutor chats: the assistant teaches step by step (children) or helps a parent explain a topic.
alter table public.conversations drop constraint conversations_kind_check;
alter table public.conversations add constraint conversations_kind_check check (kind in ('chat', 'summaries', 'tutor'));
