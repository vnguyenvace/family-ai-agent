// Check in-app account deletion against local Supabase.
//   SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=... SUPABASE_SECRET_KEY=... node scripts/delete-account-check.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL;
const key = process.env.SMOKE_SUPABASE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
assert.ok(url?.startsWith('http://127.0.0.1'), 'local Supabase only');
const admin = createClient(url, secret, { auth: { persistSession: false } });
const run = Date.now();
const ok = (l) => console.log(`  ✓ ${l}`);

async function person(name) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signUp({ email: `del-${name}-${run}@example.test`, password: 'correct-horse-battery' });
  assert.ifError(error);
  return { c, id: data.user.id };
}
async function del(p, confirm = 'DELETE') {
  const token = (await p.c.auth.getSession()).data.session.access_token;
  const res = await fetch(`${url}/functions/v1/delete-account`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirm }),
  });
  return { status: res.status, body: await res.json() };
}
const loginExists = async (id) => !!(await admin.auth.admin.getUserById(id)).data?.user;

const dad = await person('dad'), mum = await person('mum'), kid = await person('kid'), kid2 = await person('kid2');
await dad.c.rpc('create_household', { p_name: 'Delete test', p_nickname: 'Dad', p_timezone: 'UTC' });
for (const [p, nick, role] of [[mum, 'Mum', 'parent'], [kid, 'Kid', 'child'], [kid2, 'Kid2', 'child']]) {
  const code = (await dad.c.rpc('invite_member', { p_nickname: nick, p_role: role })).data;
  await p.c.rpc('claim_invite', { p_code: code });
}
const hh = (await dad.c.from('households').select('id').single()).data.id;
await admin.from('homework').insert({ household_id: hh, member_id: (await kid.c.from('family_members').select('id').single()).data.id, subject: 'Maths', due_date: '2026-12-01' });
await admin.from('messages').insert({ household_id: hh, member_id: (await kid.c.from('family_members').select('id').single()).data.id, role: 'user', content: [{ type: 'text', text: 'hi' }] });

assert.equal((await del(kid, 'yes')).status, 400);
ok('deletion needs an explicit confirmation');

let r = await del(kid);
assert.deepEqual(r.body, { deleted: 'account' });
assert.equal(await loginExists(kid.id), false);
const left = (await admin.from('family_members').select('nickname').eq('household_id', hh)).data.map((m) => m.nickname).sort();
assert.deepEqual(left, ['Dad', 'Kid2', 'Mum']);
assert.equal((await admin.from('homework').select('id').eq('household_id', hh)).data.length, 0);
assert.equal((await admin.from('messages').select('id').eq('household_id', hh)).data.length, 0);
ok("a child deletes their own login and data; the family stays");

r = await del(mum);
assert.deepEqual(r.body, { deleted: 'account' });
assert.equal(await loginExists(mum.id), false);
assert.ok((await admin.from('households').select('id').eq('id', hh)).data.length === 1);
ok('a parent deletes their account while another parent remains');

r = await del(dad);
assert.deepEqual(r.body, { deleted: 'family' });
assert.equal((await admin.from('households').select('id').eq('id', hh)).data.length, 0);
assert.equal(await loginExists(dad.id), false);
assert.equal(await loginExists(kid2.id), false);
ok("the last parent deletes the whole family, including the remaining child's login");

const loner = await person('loner');
assert.deepEqual((await del(loner)).body, { deleted: 'account' });
assert.equal(await loginExists(loner.id), false);
ok('someone not in a family can delete their login');

console.log('\nAccount deletion check passed.');
