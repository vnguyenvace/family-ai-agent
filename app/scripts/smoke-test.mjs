// End-to-end check of the onboarding flow against a running local Supabase.
// Usage: node --env-file=.env.local scripts/smoke-test.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
// These scripts create throwaway accounts: never run them against a hosted project.
assert.ok(url?.startsWith('http://127.0.0.1'), `Refusing to run against ${url}: point SMOKE_SUPABASE_URL at local Supabase.`);
const key = process.env.SMOKE_SUPABASE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const run = Date.now();

async function newUser(name) {
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({
    email: `${name}-${run}@example.test`,
    password: 'correct-horse-battery',
  });
  assert.ifError(error);
  assert.ok(data.session, 'local auth should not require email confirmation');
  return client;
}

const ok = (label) => console.log(`  ✓ ${label}`);

const parent = await newUser('parent');
let r = await parent.rpc('create_household', { p_name: 'Smoke family', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' });
assert.ifError(r.error);
ok('parent created a household');

r = await parent.rpc('invite_member', { p_nickname: 'Kid', p_role: 'child' });
assert.ifError(r.error);
const code = r.data;
ok(`parent invited a child (code ${code})`);

const kid = await newUser('kid');
r = await kid.rpc('claim_invite', { p_code: code.toLowerCase() });
assert.ifError(r.error);
ok('child signed up and claimed the invite');

r = await parent.from('events').insert({
  household_id: (await parent.from('households').select('id').single()).data.id,
  title: 'Parent-only pickup',
  starts_at: new Date().toISOString(),
});
assert.ifError(r.error);

r = await kid.rpc('propose_event', { p_title: 'Birthday party', p_type: 'social', p_starts_at: new Date(Date.now() + 864e5).toISOString() });
assert.ifError(r.error);
ok('child proposed an event');

const kidEvents = (await kid.from('events').select('title,status')).data;
assert.deepEqual(kidEvents, [{ title: 'Birthday party', status: 'pending' }]);
ok('child sees only their own (pending) event');

const parentEvents = (await parent.from('events').select('title')).data;
assert.equal(parentEvents.length, 2);
ok('parent sees both events');

const householdId = (await kid.from('households').select('id').single()).data.id;
r = await kid.from('events').insert({ household_id: householdId, title: 'x', visibility: 'child', starts_at: new Date().toISOString() });
assert.equal(r.error?.code, '42501', 'child direct insert should be blocked by RLS');
ok('child cannot insert events directly');

r = await kid.rpc('invite_member', { p_nickname: 'Hacker', p_role: 'parent' });
assert.ok(r.error);
ok('child cannot invite members');

const anon = createClient(url, key, { auth: { persistSession: false } });
assert.equal((await anon.from('events').select('id')).error?.code, '42501');
assert.ok((await anon.rpc('invite_member', { p_nickname: 'x', p_role: 'child' })).error);
ok('signed-out users see nothing and cannot call RPCs');

console.log('\nSmoke test passed.');
