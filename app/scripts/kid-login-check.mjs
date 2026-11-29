// Check kids signing in with their own code, the family PIN and a parent's approval, against local Supabase.
//   SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=... SUPABASE_SECRET_KEY=... node scripts/kid-login-check.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL;
const key = process.env.SMOKE_SUPABASE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
assert.ok(url?.startsWith('http://127.0.0.1'), 'local Supabase only');
const admin = createClient(url, secret, { auth: { persistSession: false } });
const client = () => createClient(url, key, { auth: { persistSession: false } });
const run = Date.now();
const ok = (l) => console.log(`  ✓ ${l}`);

async function kid(body) {
  const res = await fetch(`${url}/functions/v1/kid-login`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
async function parent(name) {
  const c = client();
  const { error } = await c.auth.signUp({ email: `kid-check-${name}-${run}@example.test`, password: 'correct-horse-battery' });
  assert.ifError(error);
  return c;
}
async function signIn(tokenHash) {
  const c = client();
  const { data, error } = await c.auth.verifyOtp({ type: 'email', token_hash: tokenHash });
  assert.ifError(error);
  assert.ok(data.session);
  return c;
}

const dad = await parent('dad');
await dad.rpc('create_household', { p_name: 'Kid login test', p_nickname: 'Dad', p_timezone: 'UTC' });
const { data: hh } = await dad.from('households').select('id').single();
await dad.rpc('invite_member', { p_nickname: 'Lily', p_role: 'child' });
await dad.rpc('invite_member', { p_nickname: 'Max', p_role: 'child' });
await dad.rpc('invite_member', { p_nickname: 'Mum', p_role: 'parent' });
const kids = (await dad.from('family_members').select('id, nickname, kid_code, role').order('nickname')).data;
const lilyRow = kids.find((k) => k.nickname === 'Lily');
const maxRow = kids.find((k) => k.nickname === 'Max');
const mumRow = kids.find((k) => k.nickname === 'Mum');
const lilyId = lilyRow.id;
let lilyCode = lilyRow.kid_code;
assert.match(lilyCode, /^[A-Z2-9]{8}$/);
assert.notEqual(lilyCode, maxRow.kid_code);
ok(`every child gets their own sign-in code (Lily ${lilyCode}, Max ${maxRow.kid_code})`);

const req1 = (code, pin = '2468') => kid({ action: 'request', kid_code: code, pin });
let r = await req1(lilyCode);
assert.equal(r.body.code, 'no_pin');
assert.equal(r.body.code, 'no_pin');
const lilyClaim = await parent('lily-tries');
assert.ok((await lilyClaim.rpc('set_family_pin', { p_pin: '2468' })).error);
assert.ok((await dad.rpc('set_family_pin', { p_pin: '12a4' })).error);
assert.ifError((await dad.rpc('set_family_pin', { p_pin: '2468' })).error);
assert.equal((await dad.rpc('family_pin_is_set')).data, true);
ok('only a parent can set the family PIN, and nothing works until they do');

// Request -> wait -> parent approves -> signed in.
assert.equal((await req1('ZZZZZZZZ')).body.code, 'not_found');
assert.equal((await req1(mumRow.kid_code)).body.code, 'not_found');
r = await req1(lilyCode.toLowerCase().replace(/(.{4})/, '$1-'));
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.nickname, 'Lily');
let req = r.body;
assert.equal((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.status, 'pending');
assert.equal((await kid({ action: 'status', request_id: req.request_id, secret: 'x'.repeat(64) })).body.status, 'not_found');
const pending = (await dad.from('kid_requests').select('id, member_id, status')).data;
assert.deepEqual(pending, [{ id: req.request_id, member_id: lilyId, status: 'pending' }]);
const sent = (await admin.from('notification_log').select('kind, ref').eq('household_id', hh.id)).data;
assert.deepEqual(sent, [{ kind: 'approval', ref: `kid-login:${req.request_id}` }]);
ok('a parent\'s code is not a sign-in code; dashes and case are ignored');
ok('the right PIN sends a request that parents see (and are notified about); the phone waits');

const usersBefore = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.length;
assert.ifError((await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true })).error);
r = await kid({ action: 'status', request_id: req.request_id, secret: req.secret });
assert.equal(r.body.status, 'approved');
const lily = await signIn(r.body.token_hash);
const lilyUser = (await lily.auth.getUser()).data.user.id;
const me = (await lily.from('family_members').select('id, nickname, role').eq('auth_user_id', lilyUser).single()).data;
assert.deepEqual([me.id, me.nickname, me.role], [lilyId, 'Lily', 'child']);
assert.equal((await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.length, usersBefore + 1);
ok('a parent approves and the child is signed in as themselves, with no email');

assert.equal((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.status, 'expired');
ok('an approval works only once');

// A new phone: same steps, same login.
req = (await req1(lilyCode)).body;
await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true });
const again = await signIn((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.token_hash);
assert.equal((await again.auth.getUser()).data.user.id, lilyUser);
ok('signing in on another phone reuses the same login');

// Deny.
req = (await req1(lilyCode)).body;
assert.ok((await lily.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true })).error);
assert.equal((await lily.from('kid_requests').select('id')).data.length, 0);
await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: false });
assert.equal((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.status, 'denied');
assert.ok((await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true })).error);
ok("a parent can deny; children can't approve or even see requests; answered requests can't be changed");

// Expiry.
req = (await req1(lilyCode)).body;
await admin.from('kid_requests').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', req.request_id);
assert.equal((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.status, 'expired');
assert.ok((await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true })).error);
ok('requests expire after 10 minutes');

// Flood limit: 5 requests an hour.
assert.equal((await req1(lilyCode)).status, 200);
assert.equal((await req1(lilyCode)).body.code, 'too_many');
assert.equal((await dad.from('kid_requests').select('id').eq('status', 'pending').gt('expires_at', new Date().toISOString())).data.length, 1);
ok('at most 5 requests an hour per child, and only one waiting at a time');

// Wrong PINs lock; a parent setting the PIN again unlocks.
await admin.from('kid_requests').delete().eq('household_id', hh.id);
for (let i = 1; i <= 5; i++)
  assert.equal((await req1(lilyCode, '0000')).body.code, 'wrong_pin');
assert.equal((await req1(lilyCode)).body.code, 'locked');
await dad.rpc('set_family_pin', { p_pin: '1357' });
assert.equal((await req1(lilyCode, '1357')).status, 200);
ok('5 wrong PINs lock it for 15 minutes; a parent setting the PIN again unlocks it');

// Max uses his own code and gets his own login; a new code for Lily retires the old one.
req = (await req1(maxRow.kid_code, '1357')).body;
assert.equal(req.nickname, 'Max');
await dad.rpc('decide_kid_request', { p_request: req.request_id, p_approve: true });
const max = await signIn((await kid({ action: 'status', request_id: req.request_id, secret: req.secret })).body.token_hash);
assert.equal((await max.from('family_members').select('nickname')).data.map((m) => m.nickname).join(), 'Max');
ok('each child signs in as themselves with their own code, and sees only themselves');

assert.ok((await lily.rpc('new_kid_code', { p_member: lilyId })).error);
const fresh = (await dad.rpc('new_kid_code', { p_member: lilyId })).data;
assert.notEqual(fresh, lilyCode);
assert.equal((await req1(lilyCode, '1357')).body.code, 'not_found');
assert.equal((await req1(fresh, '1357')).body.nickname, 'Lily');
assert.ok((await lily.auth.getUser()).data.user);
lilyCode = fresh;
ok('a parent can give a child a new code; the old one stops working, signed-in phones stay in');

// Other families.
const other = await parent('other');
await other.rpc('create_household', { p_name: 'Other', p_nickname: 'Other', p_timezone: 'UTC' });
await other.rpc('set_family_pin', { p_pin: '1357' });
assert.ok((await other.rpc('new_kid_code', { p_member: maxRow.id })).error);
assert.equal((await other.from('kid_requests').select('id')).data.length, 0);
assert.ok((await dad.rpc('kid_request', { p_kid_code: lilyCode, p_pin: '1357', p_secret_hash: 'x' })).error);
assert.ok((await dad.from('kid_requests').select('secret_hash')).error);
ok("other families can't change the children's codes; the app can't call the function-only steps or read request secrets");

await admin.from('households').delete().eq('id', hh.id);
console.log('\nKid login check passed.');
