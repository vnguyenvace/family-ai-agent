// End-to-end photo-to-calendar test against local Supabase (one real Claude call with an image).
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_KEY=sb_publishable_... PHOTO=path/to/notice.jpg node scripts/photo-e2e.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { SUPABASE_URL: url, SUPABASE_KEY: key, PHOTO } = process.env;
assert.ok(url?.startsWith('http://127.0.0.1') && key && PHOTO, 'local SUPABASE_URL, SUPABASE_KEY and PHOTO are required');
const run = Date.now();
const ok = (label) => console.log(`  ✓ ${label}`);
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

async function user(name) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  must(await c.auth.signUp({ email: `${name}-${run}@example.test`, password: 'correct-horse-battery' }));
  return c;
}
async function call(client, fn, body) {
  const { data: { session } } = await client.auth.getSession();
  const res = await fetch(`${url}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

const dad = await user('photo-dad');
must(await dad.rpc('create_household', { p_name: 'Photo family', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' }));
const code = must(await dad.rpc('invite_member', { p_nickname: 'Mia', p_role: 'child' }));
const mia = await user('photo-mia');
must(await mia.rpc('claim_invite', { p_code: code }));

assert.equal((await call(dad, 'chat', { message: 'x', image: { media_type: 'image/gif', data: 'AAAA' } })).status, 400);
ok('unsupported image types are refused');

const data = readFileSync(PHOTO).toString('base64');
const r = await call(dad, 'chat', { message: "Mia's school newsletter", image: { media_type: 'image/jpeg', data } });
assert.equal(r.status, 200, JSON.stringify(r.json));
console.log(`\n  Agent: ${r.json.reply.content[0].text.replace(/\n/g, '\n         ')}`);
for (const a of r.json.actions) console.log(`    [card] ${a.kind}: ${a.summary}`);
console.log('');

const summaries = r.json.actions.map((a) => a.summary).join('\n');
assert.ok(r.json.actions.length >= 4, `expected at least 4 proposals, got ${r.json.actions.length}`);
assert.match(summaries, /Carnival.*Fri,? 11 Dec, 09:00–14:00/i, 'carnival with its exact time');
assert.ok(r.json.actions.some((a) => a.kind === 'add_task' && /form|\$15/i.test(a.summary)), 'permission form / payment as a task');
assert.match(summaries, /Excursion.*16 Dec/i);
assert.equal(must(await dad.from('events').select('id')).length, 0, 'nothing written before confirmation');
ok(`${r.json.actions.length} proposals read from the photo, nothing written yet`);

for (const a of r.json.actions) {
  const c = await call(dad, 'confirm-action', { action_id: a.id, decision: 'confirm' });
  assert.equal(c.status, 200, JSON.stringify(c.json));
}
const events = must(await dad.from('events').select('title, starts_at'));
const tasks = must(await dad.from('tasks').select('title, due_at'));
console.log(`  After Confirm all: ${events.length} events (${events.map((e) => e.title).join(', ')}), ${tasks.length} tasks`);
assert.ok(events.some((e) => /carnival/i.test(e.title)));
ok('confirming the cards adds the events and tasks');

const history = must(await dad.from('messages').select('role, content').eq('role', 'user'));
assert.ok(history[0].content[0].text.startsWith('📷 Photo'));
assert.ok(!JSON.stringify(history).includes(data.slice(0, 100)), 'the image itself is never stored');
ok('chat history notes the photo but does not store it');

console.log('\nPhoto end-to-end test passed.');
