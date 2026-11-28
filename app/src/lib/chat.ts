import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created_at: string;
  pending?: boolean;
};

type Row = { id: string; role: 'user' | 'assistant'; content: unknown; created_at: string };

function toChatMessage(row: Row): ChatMessage {
  const blocks = Array.isArray(row.content) ? row.content : [];
  const text = blocks
    .filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  return { id: row.id, role: row.role, text, created_at: row.created_at };
}

/** Most recent messages, newest first (for an inverted list). RLS returns only the caller's own chat. */
export async function loadChat(limit = 100): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, role, content, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toChatMessage);
}

export async function sendChat(message: string): Promise<ChatMessage> {
  const { data, error } = await supabase.functions.invoke<{ reply: Row }>('chat', { body: { message } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const body = await error.context.json().catch(() => null);
      throw new Error(body?.error ?? 'Something went wrong. Please try again.');
    }
    throw new Error('Could not reach the assistant. Check your connection.');
  }
  return toChatMessage(data!.reply);
}
