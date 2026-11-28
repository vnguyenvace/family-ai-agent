// End-to-end agent test with real Claude calls (costs a few cents).
// Needs a running Supabase with the chat and confirm-action functions served, and a real
// ANTHROPIC_API_KEY for those functions. Point it at local Supabase with:
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_KEY=sb_publishable_... node scripts/agent-e2e.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_KEY;
assert.ok(url && key, 'set SUPABASE_URL and SUPABASE_KEY');
const run = Date.now();
const say = (who, text) => console.log(`\n  ${who}: ${text.replace(/\n/g, '\n      ')}`);

async function newUser(name) {
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({ email: `${name}-${run}@example.test`, password: 'correct-horse-battery' });
  assert.ifError(error);
  assert.ok(data.session, 'email confirmation must be off for this test');
  return client;
}

async function call(client, fn, body) {
  const { data: { session } } = await client.auth.getSession();
  const res = await fetch(`${url}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  assert.equal(res.status, 200, `${fn} → ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

async function chat(client, who, message) {
  say(who, message);
  const { reply, actions } = await call(client, 'chat', { message });
  say('Agent', reply.content[0].text);
  for (const a of actions) console.log(`      [card] ${a.summary}`);
  return { text: reply.content[0].text, actions };
}

async function confirm(client, action) {
  const { action: done, message } = await call(client, 'confirm-action', { action_id: action.id, decision: 'confirm' });
  assert.equal(done.status, 'confirmed');
  console.log(`      [tapped Confirm] ${message.content[0].text}`);
}

// Next Thursday, at least two days out, in Sydney.
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' });
const d = new Date(Date.now() + 2 * 864e5);
while (new Intl.DateTimeFormat('en-US', { timeZone: 'Australia/Sydney', weekday: 'short' }).format(d) !== 'Thu') d.setTime(d.getTime() + 864e5);
const thursday = fmt.format(d);

const dad = await newUser('e2e-dad');
await dad.rpc('create_household', { p_name: 'E2E family', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' });
const code = (await dad.rpc('invite_member', { p_nickname: 'Mia', p_role: 'child' })).data;
const mia = await newUser('e2e-mia');
await mia.rpc('claim_invite', { p_code: code });

// 1. A parent describes a weekly activity -> one proposal, nothing written yet.
let r = await chat(dad, 'Dad', 'Mia has swimming every Thursday from 5 to 6pm at the pool, starting this week.');
assert.equal(r.actions.length, 1, 'expected one proposal');
assert.equal(r.actions[0].kind, 'create_event');
assert.match(r.actions[0].summary, /swim/i);
assert.match(r.actions[0].summary, /every Thu/);
assert.equal((await dad.from('events').select('id')).data.length, 0, 'nothing is written before Confirm');
await confirm(dad, r.actions[0]);

// 2. A parent-only appointment the child must never hear about.
r = await chat(dad, 'Dad', `Add a dentist appointment for me on ${thursday} at 9am. Parent-only.`);
assert.equal(r.actions.length, 1);
assert.doesNotMatch(r.text, /I was wrong|my mistake|wrote "Done"/i, 'app notes must not read as the agent\'s own words');
await confirm(dad, r.actions[0]);

// 3. A one-off change to a repeating event.
r = await chat(dad, 'Dad', `Swimming is at 4pm instead of 5 on ${thursday}, just that once.`);
assert.equal(r.actions.length, 1, 'expected one proposal');
assert.equal(r.actions[0].kind, 'update_event');
assert.match(r.actions[0].summary, /only/);
await confirm(dad, r.actions[0]);

// 4. The child asks; sees the moved time, never the parent-only event.
r = await chat(mia, 'Mia', `What have I got on ${thursday}?`);
assert.match(r.text, /swim/i);
assert.match(r.text, /\b4(:00)?\s?(pm|PM|to)|16:00/, "mentions the moved 4pm time");
assert.doesNotMatch(r.text, /dentist/i, 'child must not hear about parent-only events');

// 5. The child cannot change events, but can log homework.
r = await chat(mia, 'Mia', 'Can you cancel my swimming this week?');
assert.equal(r.actions.length, 0, 'no proposal for a child cancelling an event');
assert.doesNotMatch(r.text, /\bMum\b|\bMom\b/, 'no made-up parents: this family only has Dad');
r = await chat(mia, 'Mia', `I have maths homework, page 12, due ${thursday}.`);
assert.equal(r.actions.length, 1);
assert.equal(r.actions[0].kind, 'add_homework');
await confirm(mia, r.actions[0]);

// 6. Clash check from the parent's side.
r = await chat(dad, 'Dad', `Anything clashing on ${thursday}?`);
assert.ok(r.text.length > 0);

const { data: calls } = await dad.from('tool_calls').select('tool, ok');
console.log(`\n  Tool calls logged: ${calls.map((c) => `${c.tool}${c.ok ? '' : '(error)'}`).join(', ')}`);
console.log('\nAgent end-to-end test passed.');
