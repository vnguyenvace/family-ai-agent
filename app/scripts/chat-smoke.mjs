// End-to-end check of the chat Edge Function against local Supabase.
// Usage: node --env-file=.env.local scripts/chat-smoke.mjs
// With a real ANTHROPIC_API_KEY in supabase/functions/.env it also checks a real reply.
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
// These scripts create throwaway accounts: never run them against a hosted project.
assert.ok(url?.startsWith('http://127.0.0.1'), `Refusing to run against ${url}: point SMOKE_SUPABASE_URL at local Supabase.`);
const key = process.env.SMOKE_SUPABASE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const run = Date.now();
const ok = (label) => console.log(`  ✓ ${label}`);

async function newUser(name) {
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await client.auth.signUp({ email: `${name}-${run}@example.test`, password: 'correct-horse-battery' });
  assert.ifError(error);
  return client;
}

async function chat(client, body) {
  const { data: { session } } = await client.auth.getSession();
  const res = await fetch(`${url}/functions/v1/chat`, {
    method: 'POST',
    headers: {
      apikey: key,
      'content-type': 'application/json',
      ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const anon = createClient(url, key, { auth: { persistSession: false } });
assert.equal((await chat(anon, { message: 'hi' })).status, 401);
ok('signed-out request is rejected (401)');

const loner = await newUser('loner');
assert.equal((await chat(loner, { message: 'hi' })).status, 403);
ok('user without a household is rejected (403)');

const parent = await newUser('parent');
assert.ifError((await parent.rpc('create_household', { p_name: 'Chat family', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' })).error);
const code = (await parent.rpc('invite_member', { p_nickname: 'Mia', p_role: 'child' })).data;
const kid = await newUser('kid');
assert.ifError((await kid.rpc('claim_invite', { p_code: code })).error);

const householdId = (await parent.from('households').select('id').single()).data.id;
const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();
const ev = await parent.from('events').insert([
  { household_id: householdId, title: 'Mia swimming', starts_at: soon(20), location_label: 'pool', visibility: 'child' },
  { household_id: householdId, title: 'Dentist for Dad', starts_at: soon(22), visibility: 'parent_only' },
]).select('id, title');
assert.ifError(ev.error);
const miaId = (await parent.from('family_members').select('id').eq('nickname', 'Mia').single()).data.id;
assert.ifError((await parent.from('event_members').insert({ event_id: ev.data[0].id, member_id: miaId })).error);

assert.equal((await chat(parent, {})).status, 400);
assert.equal((await chat(parent, { message: 'x'.repeat(4001) })).status, 400);
ok('empty and oversized messages are rejected (400)');

const res = await chat(kid, { message: 'What have I got on tomorrow?' });
const { data: kidHistory } = await kid.from('messages').select('role, content').order('created_at');
assert.equal(kidHistory[0].role, 'user');
assert.equal(kidHistory[0].content[0].text, 'What have I got on tomorrow?');
ok('user message is saved and readable by its author');

assert.equal((await parent.from('messages').select('id')).data.length, 0);
ok("parent cannot read the child's chat");

if (res.status === 502) {
  console.log(`  - Claude call failed as expected with the placeholder key (502). Add a real key to test replies.`);
} else {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const reply = res.body.reply.content[0].text;
  console.log(`\n  Mia asked "What have I got on tomorrow?"\n  Agent: ${reply.replace(/\n/g, '\n         ')}\n`);
  assert.match(reply, /swim/i, 'reply should mention her swimming');
  assert.doesNotMatch(reply, /dentist/i, 'child must not hear about parent-only events');
  ok('child gets a real reply about her own event, nothing parent-only');

  const p = await chat(parent, { message: "What's on in the next two days?" });
  assert.equal(p.status, 200);
  const pr = p.body.reply.content[0].text;
  console.log(`  Dad asked "What's on in the next two days?"\n  Agent: ${pr.replace(/\n/g, '\n         ')}\n`);
  assert.match(pr, /dentist/i);
  assert.match(pr, /swim/i);
  ok('parent gets a reply covering the whole family');
}

console.log('\nChat smoke test passed.');
