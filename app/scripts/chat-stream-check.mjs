// Check streamed chat replies against local Supabase (real Claude calls, a few cents).
//   SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=... node scripts/chat-stream-check.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL;
const key = process.env.SMOKE_SUPABASE_KEY;
assert.ok(url?.startsWith('http://127.0.0.1'), 'local Supabase only');
const run = Date.now();

const c = createClient(url, key, { auth: { persistSession: false } });
await c.auth.signUp({ email: `stream-${run}@example.test`, password: 'correct-horse-battery' });
await c.rpc('create_household', { p_name: 'Stream', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' });
const token = (await c.auth.getSession()).data.session.access_token;

async function streamChat(message) {
  const t0 = performance.now();
  const res = await fetch(`${url}/functions/v1/chat`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, stream: true }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  let firstDelta = null, text = '', done = null, buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null');
      if (event === 'delta') {
        firstDelta ??= Math.round(performance.now() - t0);
        text += data.text;
      } else if (event === 'done') done = data;
      else if (event === 'error') throw new Error(data.error);
    }
  }
  return { firstDelta, total: Math.round(performance.now() - t0), text, done };
}

for (const message of ["What's on tomorrow?", 'Add "Pay rent" Monday at 9am']) {
  const r = await streamChat(message);
  console.log(`first words ${String(r.firstDelta).padStart(5)} ms, total ${String(r.total).padStart(5)} ms, cards ${r.done.actions.length} | ${message}`);
  assert.ok(r.firstDelta !== null && r.firstDelta < r.total, 'text arrives before the end');
  assert.equal(r.done.reply.content[0].text, r.text.trim(), 'saved reply matches what streamed');
}
const saved = (await c.from('messages').select('role')).data;
assert.equal(saved.filter((m) => m.role === 'assistant').length, 2, 'replies saved');

// The non-streaming response still works for app builds that don't stream yet.
const res = await fetch(`${url}/functions/v1/chat`, {
  method: 'POST',
  headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: JSON.stringify({ message: 'Thanks' }),
});
assert.equal(res.status, 200);
assert.ok((await res.json()).reply.content[0].text.length > 0);
console.log('non-streaming response still works');
console.log('\nStreaming check passed.');
