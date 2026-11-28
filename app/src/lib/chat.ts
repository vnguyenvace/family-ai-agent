import { FunctionsHttpError } from '@supabase/supabase-js';

import { supabase } from './supabase';

export type ActionStatus = 'pending' | 'confirmed' | 'cancelled' | 'failed';

/** A change the agent proposed; nothing happens until the person confirms it. */
export type ProposedAction = {
  id: string;
  message_id: string | null;
  kind: string;
  summary: string;
  status: ActionStatus;
  error: string | null;
  created_at: string;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  created_at: string;
  pending?: boolean;
  actions: ProposedAction[];
};

type Row = { id: string; role: 'user' | 'assistant'; content: unknown; created_at: string };
const ACTION_FIELDS = 'id, message_id, kind, summary, status, error, created_at';

function toChatMessage(row: Row, actions: ProposedAction[] = []): ChatMessage {
  const blocks = Array.isArray(row.content) ? row.content : [];
  const text = blocks
    .filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  return { id: row.id, role: row.role, text, created_at: row.created_at, actions };
}

async function errorMessage(error: unknown, fallback: string): Promise<{ message: string; body: any }> {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    return { message: body?.error ?? fallback, body };
  }
  return { message: 'Could not reach the assistant. Check your connection.', body: null };
}

/** Most recent messages, newest first (for an inverted list), with their proposals. RLS returns only the caller's own. */
export async function loadChat(limit = 100): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, role, content, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const ids = rows.filter((r) => r.role === 'assistant').map((r) => r.id);
  const { data: actions } = ids.length
    ? await supabase.from('pending_actions').select(ACTION_FIELDS).in('message_id', ids).order('created_at')
    : { data: [] };
  return rows.map((r) =>
    toChatMessage(r as Row, ((actions ?? []) as ProposedAction[]).filter((a) => a.message_id === r.id)),
  );
}

/** A photo for the agent to read, already shrunk on the phone. Never stored on the server. */
export type ChatImage = { media_type: 'image/jpeg'; data: string };

export async function sendChat(message: string, image?: ChatImage): Promise<ChatMessage> {
  const { data, error } = await supabase.functions.invoke<{ reply: Row; actions: ProposedAction[] }>('chat', {
    body: image ? { message, image } : { message },
  });
  if (error) throw new Error((await errorMessage(error, 'Something went wrong. Please try again.')).message);
  return toChatMessage(data!.reply, data!.actions ?? []);
}

/** Confirm or cancel a proposal. Returns the updated proposal and the note added to the chat. */
export async function decideAction(
  actionId: string,
  decision: 'confirm' | 'cancel',
): Promise<{ action: ProposedAction; note: ChatMessage | null }> {
  const { data, error } = await supabase.functions.invoke<{ action: ProposedAction; message: Row | null }>(
    'confirm-action',
    { body: { action_id: actionId, decision } },
  );
  if (error) {
    const { message, body } = await errorMessage(error, 'Could not apply that change.');
    // A failed change still comes back with its updated status and an explanatory note.
    if (body?.action) return { action: body.action, note: body.message ? toChatMessage(body.message) : null };
    throw new Error(message);
  }
  return { action: data!.action, note: data!.message ? toChatMessage(data!.message) : null };
}
