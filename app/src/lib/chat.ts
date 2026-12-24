import { FunctionsHttpError } from '@supabase/supabase-js';
import { fetch as streamingFetch } from 'expo/fetch';
import { AppState } from 'react-native';

import { currentTimeZone } from '@/lib/time-zone';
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
  /** Follow-ups the assistant suggests, shown as tappable chips under its newest reply. */
  suggestions?: string[];
};

type Row = { id: string; role: 'user' | 'assistant'; content: unknown; created_at: string };
const ACTION_FIELDS = 'id, message_id, kind, summary, status, error, created_at';

function toChatMessage(row: Row, actions: ProposedAction[] = []): ChatMessage {
  const blocks = Array.isArray(row.content) ? row.content : [];
  const text = blocks
    .filter((b): b is { type: 'text'; text: string } => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  const next = blocks.find((b): b is { type: 'suggestions'; items: string[] } => b?.type === 'suggestions' && Array.isArray(b.items));
  return { id: row.id, role: row.role, text, created_at: row.created_at, actions, suggestions: next?.items };
}

async function errorMessage(error: unknown, fallback: string): Promise<{ message: string; body: any }> {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    return { message: body?.error ?? fallback, body };
  }
  return { message: 'Could not reach the assistant. Check your connection.', body: null };
}

/** A chat conversation; "summaries" holds the daily and weekly briefings. */
export type Conversation = { id: string; title: string; kind: 'chat' | 'summaries' | 'tutor'; updated_at: string };
const CONVERSATION_FIELDS = 'id, title, kind, updated_at';

/** This person's conversations, most recently used first (RLS returns only their own). */
export async function listConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase.from('conversations').select(CONVERSATION_FIELDS).order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Conversation[];
}

/** The chat to open by default: the most recently used one (never the summaries). */
export async function latestConversation(): Promise<Conversation | null> {
  const { data } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .eq('kind', 'chat')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Conversation | null) ?? null;
}

export async function deleteConversation(id: string) {
  const { error } = await supabase.from('conversations').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** A conversation's most recent messages, newest first (for an inverted list), with their proposals. */
export async function loadChat(conversationId: string, limit = 100): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, role, content, created_at')
    .eq('conversation_id', conversationId)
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
/** A PDF for the agent to read (newsletter, timetable). Never stored on the server. */
export type ChatDocument = { media_type: 'application/pdf'; data: string; name: string };

export async function sendChat(message: string, image?: ChatImage): Promise<ChatMessage> {
  const { data, error } = await supabase.functions.invoke<{ reply: Row; actions: ProposedAction[] }>('chat', {
    body: { message, timezone: currentTimeZone(), ...(image ? { image } : {}) },
  });
  if (error) throw new Error((await errorMessage(error, 'Something went wrong. Please try again.')).message);
  return toChatMessage(data!.reply, data!.actions ?? []);
}

/**
 * Send a message and stream the reply: `onStatus` while the agent looks things up,
 * `onText` as the reply is written. Resolves with the saved reply and its cards, and
 * the conversation it belongs to. `conversationId` null starts a new conversation.
 */
export async function streamChat(
  message: string,
  attachment: { image: ChatImage } | { document: ChatDocument } | undefined,
  handlers: { onText: (textSoFar: string) => void; onStatus: (status: string) => void },
  conversationId: string | null,
  /** For a new conversation: 'tutor' starts a tutor chat. */
  mode: 'chat' | 'tutor' = 'chat',
): Promise<{ reply: ChatMessage; conversation: Pick<Conversation, 'id' | 'title' | 'kind'> | null }> {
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
      body: JSON.stringify({
        message,
        stream: true,
        timezone: currentTimeZone(),
        ...(attachment ?? {}),
        ...(conversationId ? { conversation_id: conversationId } : { new_conversation: true, mode }),
      }),
    });
  } catch (e) {
    throw new ChatNetworkError((e as Error)?.message ?? 'unknown');
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let started: { conversation: Pick<Conversation, 'id' | 'title' | 'kind'>; question: { id: string; created_at: string } } | null = null;
  for (;;) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (e) {
      // Usually the app went to the background and iOS dropped the connection.
      // The server keeps going and saves the reply, so wait for it instead of failing.
      if (started) throw new ChatInterrupted(started.conversation, started.question.created_at);
      throw new ChatNetworkError((e as Error)?.message ?? 'connection lost'); // Chat checks whether it arrived
    }
    const { value, done } = chunk;
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null');
      if (event === 'started') started = data?.question ? data : null;
      else if (event === 'status') handlers.onStatus(data.status);
      else if (event === 'delta') {
        text += data.text;
        handlers.onText(text);
      } else if (event === 'error') throw new Error(data.error);
      else if (event === 'done') {
        return { reply: toChatMessage(data.reply, data.actions ?? []), conversation: data.conversation ?? null };
      }
    }
  }
  if (started) throw new ChatInterrupted(started.conversation, started.question.created_at);
  throw new ChatNetworkError('the reply was cut off'); // Chat checks whether the question arrived
}

/** The request failed before the server answered (no connection, or the app was just waking up). */
export class ChatNetworkError extends Error {
  constructor(readonly reason: string) {
    super('Could not reach the assistant. Check your connection.');
  }
}

/**
 * After a failed request: did the question reach the server anyway? Returns its conversation and
 * when it was saved if this person sent a message since `since` (ms), so the app can wait for
 * the reply instead of sending it twice.
 */
export async function findSentQuestion(memberId: string, since: number) {
  const { data } = await supabase
    .from('messages')
    .select('created_at, conversation_id')
    .eq('member_id', memberId)
    .eq('role', 'user')
    .gte('created_at', new Date(since - 60_000).toISOString()) // allow for the phone's clock being off
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.conversation_id) return null;
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id, title, kind')
    .eq('id', data.conversation_id)
    .maybeSingle();
  return conversation ? { conversation: conversation as Pick<Conversation, 'id' | 'title' | 'kind'>, askedAt: data.created_at } : null;
}

/** The connection dropped after the question reached the server: its reply is still on the way. */
export class ChatInterrupted extends Error {
  constructor(
    readonly conversation: Pick<Conversation, 'id' | 'title' | 'kind'>,
    /** When the server saved the question; the reply comes after it. */
    readonly askedAt: string,
  ) {
    super('The connection dropped while the reply was being written.');
  }
}

/** Wait for 2 seconds, or less if the app comes back to the front. */
const pause = () =>
  new Promise<void>((resolve) => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') done();
    });
    const timer = setTimeout(done, 2000);
    function done() {
      clearTimeout(timer);
      sub.remove();
      resolve();
    }
  });

/**
 * After a dropped connection, check the conversation until the reply asked at `askedAt`
 * is saved, then return the conversation's messages. Null if it hasn't come within `timeoutMs`.
 */
export async function waitForReply(conversationId: string, askedAt: string, timeoutMs = 180_000): Promise<ChatMessage[] | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const messages = await loadChat(conversationId);
      if (messages.some((m) => m.role === 'assistant' && Date.parse(m.created_at) > Date.parse(askedAt))) return messages;
    } catch {
      // Still offline (e.g. the app is only just waking up): try again shortly.
    }
    await pause();
  }
  return null;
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
