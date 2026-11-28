// End-to-end test of the notify function against local Supabase (one real Claude call
// for the briefing, a few cents). Pushes are dry-run except one deliberate send to a
// fake token, which Expo rejects.
//   SUPABASE_URL=http://127.0.0.1:54421 SUPABASE_KEY=sb_publishable_... CRON_SECRET=... node scripts/notify-e2e.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const { SUPABASE_URL: url, SUPABASE_KEY: key, CRON_SECRET: secret } = process.env;
assert.ok(url?.startsWith('http://127.0.0.1') && key && secret, 'local SUPABASE_URL, SUPABASE_KEY and CRON_SECRET are required');
const run = Date.now();
const ok = (label) => console.log(`  ✓ ${label}`);
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

async function user(name) {
  const c = createClient(url, key, { auth: { persistSession: false } });
  must(await c.auth.signUp({ email: `${name}-${run}@example.test`, password: 'correct-horse-battery' }));
  return c;
}

async function notify(body, headerSecret = secret) {
  const res = await fetch(`${url}/functions/v1/notify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-cron-secret': headerSecret },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

// A Thursday at least two days ahead, as Sydney local times.
const TZ = 'Australia/Sydney';
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const d = new Date(Date.now() + 2 * 864e5);
while (new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(d) !== 'Thu') d.setTime(d.getTime() + 864e5);
const thu = ymd(d);
const fri = ymd(new Date(d.getTime() + 864e5));
const tue = ymd(new Date(d.getTime() - 2 * 864e5));
const offset = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).format(d).match(/GMT([+-]\d\d:\d\d)/)[1];
const local = (date, hhmm) => new Date(`${date}T${hhmm}:00${offset}`).toISOString();

const dad = await user('n-dad');
must(await dad.rpc('create_household', { p_name: 'Notify family', p_nickname: 'Dad', p_timezone: TZ }));
const code = must(await dad.rpc('invite_member', { p_nickname: 'Mia', p_role: 'child' }));
const mia = await user('n-mia');
must(await mia.rpc('claim_invite', { p_code: code }));
must(await dad.rpc('register_push_token', { p_token: 'ExponentPushToken[e2e-dad-not-real]' }));
must(await mia.rpc('register_push_token', { p_token: 'ExponentPushToken[e2e-mia-not-real]' }));
const hh = must(await dad.from('households').select('id').single()).id;
const members = must(await dad.from('family_members').select('id, nickname'));
const id = (n) => members.find((m) => m.nickname === n).id;

const addEvent = async (row, who) => {
  const ev = must(await dad.from('events').insert({ household_id: hh, important: false, ...row }).select('id').single());
  for (const m of who) must(await dad.from('event_members').insert({ event_id: ev.id, member_id: id(m) }));
  return ev.id;
};
await addEvent({ title: 'Swimming', type: 'sport', starts_at: local(thu, '17:00'), ends_at: local(thu, '18:00'), location_label: 'pool', visibility: 'child' }, ['Mia']);
await addEvent({ title: 'Swim pickup', type: 'other', starts_at: local(thu, '18:00'), visibility: 'parent_only', remind_minutes_before: 90 }, ['Mia']);
must(await dad.from('homework').insert([
  { household_id: hh, member_id: id('Mia'), subject: 'Maths', description: 'p.12', due_date: fri },
  { household_id: hh, member_id: id('Mia'), subject: 'Science', description: null, due_date: tue },
]));

const kinds = (r) => r.json.sent.map((s) => `${members.find((m) => m.id === s.member_id).nickname}:${s.kind}:${s.title}`).sort();

assert.equal((await notify({ dry_run: true }, 'wrong')).status, 403);
ok('a wrong scheduler secret is refused');

// 16:35 Thursday: Mia's swimming reminder (30 min) and Dad's pickup reminder (90 min lead).
let r = await notify({ household_id: hh, now: local(thu, '16:35'), dry_run: true });
assert.equal(r.status, 200, JSON.stringify(r.json));
assert.deepEqual(kinds(r), ['Dad:reminder:Swim pickup (Mia)', 'Mia:reminder:Swimming']);
ok('reminders: Mia for her swimming, Dad for the parent-only pickup');

r = await notify({ household_id: hh, now: local(thu, '16:40'), dry_run: true });
assert.deepEqual(r.json.sent, []);
ok('the next run sends nothing again');

// 18:10 Thursday: Mia is nudged about Friday's maths; Dad hears only about the overdue science.
r = await notify({ household_id: hh, now: local(thu, '18:10'), dry_run: true });
assert.deepEqual(kinds(r), ['Dad:overdue:Overdue homework', 'Mia:homework:Homework due tomorrow']);
assert.match(r.json.sent.find((s) => s.kind === 'homework').body, /Maths \(p\.12\)/);
assert.doesNotMatch(r.json.sent.find((s) => s.kind === 'homework').body, /Science/);
ok('evening: Mia nudged about tomorrow, Dad told only about overdue work');

// 06:05 Thursday: Claude writes the morning briefing for Dad; it lands in his chat.
r = await notify({ household_id: hh, now: local(thu, '06:05'), dry_run: true });
assert.equal(r.json.summaries.length, 1, JSON.stringify(r.json));
const briefing = r.json.summaries[0].text;
console.log(`\n  Briefing for Dad:\n    ${briefing.replace(/\n/g, '\n    ')}\n`);
assert.match(briefing, /swim/i);
assert.deepEqual(kinds(r), ['Dad:briefing:Today']);
const dadChat = must(await dad.from('messages').select('content'));
assert.ok(dadChat.some((m) => m.content[0].text.startsWith('Today')), 'briefing saved in Dad\'s chat');
assert.equal(must(await mia.from('messages').select('id')).length, 0, 'no briefing for Mia');
ok('morning briefing written by Claude, sent to Dad only, saved in his chat');

// A real send to Expo with a fake token: rejected, logged, and the dead token is cleared.
await addEvent({ title: 'Piano', type: 'other', starts_at: local(thu, '19:00'), visibility: 'child' }, ['Mia']);
r = await notify({ household_id: hh, now: local(thu, '18:35') });
const piano = r.json.sent.find((s) => s.title === 'Piano');
assert.equal(piano.delivered, false);
console.log(`  Expo said: ${piano.error}`);
const miaToken = must(await mia.from('family_members').select('push_token').single()).push_token;
console.log(`  Mia's token after rejection: ${miaToken ?? 'cleared'}`);
ok('a real Expo send with a fake token is handled without crashing');

const log = must(await dad.from('notification_log').select('kind, delivered'));
console.log(`\n  notification_log rows: ${log.length}`);
console.log('\nNotify end-to-end test passed.');
