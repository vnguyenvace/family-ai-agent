import { FunctionsHttpError } from '@supabase/supabase-js';
import { fetch as streamingFetch } from 'expo/fetch';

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

/**
 * Send a message and stream the reply: `onStatus` while the agent looks things up,
 * `onText` as the reply is written. Resolves with the saved reply and its cards.
 */
export async function streamChat(
  message: string,
  image: ChatImage | undefined,
  handlers: { onText: (textSoFar: string) => void; onStatus: (status: string) => void },
): Promise<ChatMessage> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Please sign in again.');

  let res;
  try {
    res = await streamingFetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/chat`, {
      method: 'POST',
      headers: {
        apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
        authorization: `Bearer ${session.access_token}`,
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify(image ? { message, image, stream: true } : { message, stream: true }),
    });
  } catch {
    throw new Error('Could not reach the assistant. Check your connection.');
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null');
      if (event === 'status') handlers.onStatus(data.status);
      else if (event === 'delta') {
        text += data.text;
        handlers.onText(text);
      } else if (event === 'error') throw new Error(data.error);
      else if (event === 'done') return toChatMessage(data.reply, data.actions ?? []);
    }
  }
  throw new Error('The reply was cut off. Please try again.');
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
