// Seed a demo family for App Store screenshots into LOCAL Supabase only. Re-running replaces it.
//   SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=<publishable> SUPABASE_SECRET_KEY=<secret> \
//   DEMO_TZ=Asia/Ho_Chi_Minh node scripts/seed-demo.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL;
const key = process.env.SMOKE_SUPABASE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
const TZ = process.env.DEMO_TZ ?? 'Asia/Ho_Chi_Minh';
assert.ok(url?.startsWith('http://127.0.0.1'), 'Demo data goes into local Supabase only.');
assert.ok(key && secret, 'SMOKE_SUPABASE_KEY and SUPABASE_SECRET_KEY are required');

const PASSWORD = 'nbot-demo-2026';
const PEOPLE = [
  { nickname: 'Dad', role: 'parent', email: 'dad@demo.nbot.test', color: '#1A73E8' },
  { nickname: 'Mum', role: 'parent', email: 'mum@demo.nbot.test', color: '#D01884' },
  { nickname: 'Lily', role: 'child', email: 'lily@demo.nbot.test', color: '#E8710A' },
  { nickname: 'Max', role: 'child', email: 'max@demo.nbot.test', color: '#188038' },
];

const admin = createClient(url, secret, { auth: { persistSession: false } });
const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

// ---------------------------------------------------------------------------
// Dates in the household's time zone
// ---------------------------------------------------------------------------
const ymd = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const today = ymd(new Date());
const offsetOf = (date) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
    .format(new Date(`${date}T12:00:00Z`)).match(/GMT([+-]\d\d:\d\d)?/)[1] ?? '+00:00';
const day = (n) => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const at = (n, hhmm) => new Date(`${day(n)}T${hhmm}:00${offsetOf(day(n))}`).toISOString();
const isoDow = (date) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1; // 1 = Mon
/** First date on/after today that falls on the given ISO weekday. */
const next = (dow) => {
  for (let i = 0; i < 7; i++) if (isoDow(day(i)) === dow) return i;
  return 0;
};
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();

// ---------------------------------------------------------------------------
// Fresh start: remove any previous demo family
// ---------------------------------------------------------------------------
const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
for (const u of list?.users ?? []) {
  if (u.email?.endsWith('@demo.nbot.test')) await admin.auth.admin.deleteUser(u.id);
}
must(await admin.from('households').delete().eq('name', 'The Carter Family'), 'remove old demo household');

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
const users = {};
for (const p of PEOPLE) {
  const u = must(await admin.auth.admin.createUser({ email: p.email, password: PASSWORD, email_confirm: true }), `user ${p.nickname}`);
  users[p.nickname] = u.user.id;
}
const hh = must(await admin.from('households').insert({ name: 'The Carter Family', timezone: TZ }).select('id').single(), 'household').id;
const m = {};
for (const p of PEOPLE) {
  m[p.nickname] = must(
    await admin.from('family_members').insert({
      household_id: hh, auth_user_id: users[p.nickname], nickname: p.nickname, role: p.role, color: p.color,
    }).select('id').single(),
    `member ${p.nickname}`,
  ).id;
}

// ---------------------------------------------------------------------------
// Events (14 days)
// ---------------------------------------------------------------------------
const until = day(14);
async function event(row, who = []) {
  const ev = must(await admin.from('events').insert({
    household_id: hh, type: 'other', visibility: 'child', status: 'approved', important: false,
    repeat_every_weeks: 1, created_by: m.Dad, ...row,
  }).select('id').single(), `event ${row.title}`);
  if (who.length) must(await admin.from('event_members').insert(who.map((n) => ({ event_id: ev.id, member_id: m[n] }))), 'event members');
  return ev.id;
}

const tue = next(2), wed = next(3), thu = next(4), sat = next(6), sun = next(7), mon = next(1);

await event({ title: 'School drop-off', type: 'school', starts_at: at(0, '07:45'), ends_at: at(0, '08:15'),
  location_label: 'school', visibility: 'parent_only', repeat_days: [1, 2, 3, 4, 5], repeat_until: until }, ['Lily', 'Max']);
const swim = await event({ title: 'Swimming', type: 'sport', starts_at: at(tue, '17:00'), ends_at: at(tue, '18:00'),
  location_label: 'pool', repeat_days: [2, 4], repeat_until: until }, ['Lily']);
await event({ title: 'Swimming pickup', type: 'other', starts_at: at(tue, '18:00'), visibility: 'parent_only',
  location_label: 'pool', repeat_days: [2, 4], repeat_until: until, remind_minutes_before: 20 }, ['Dad']);
await event({ title: 'Piano lesson', type: 'other', starts_at: at(mon, '16:00'), ends_at: at(mon, '16:45'),
  location_label: "Ms Lee's studio", repeat_days: [1], repeat_until: until }, ['Lily']);
await event({ title: 'Football training', type: 'sport', starts_at: at(wed, '16:30'), ends_at: at(wed, '17:30'),
  location_label: 'Riverside Park', repeat_days: [3], repeat_until: until }, ['Max']);
await event({ title: 'Football match', type: 'sport', starts_at: at(sat, '09:00'), ends_at: at(sat, '10:30'),
  location_label: 'Riverside Park', repeat_days: [6], repeat_until: until, important: true }, ['Max']);
await event({ title: 'Dentist check-up', type: 'appointment', starts_at: at(next(5), '15:30'), ends_at: at(next(5), '16:00'),
  location_label: 'Smile Dental' }, ['Max']);
await event({ title: 'Parent–teacher meeting', type: 'school', starts_at: at(wed, '15:30'), ends_at: at(wed, '16:00'),
  location_label: 'school', visibility: 'parent_only' }, ['Mum']);
await event({ title: "Emma's birthday party", type: 'social', starts_at: at(sun, '14:00'), ends_at: at(sun, '16:00'),
  location_label: "Emma's house" }, ['Lily']);
await event({ title: 'Dinner at Grandma’s', type: 'social', starts_at: at(sun + 7, '18:00'), ends_at: at(sun + 7, '20:00'),
  location_label: "Grandma's", visibility: 'parent_only' });
await event({ title: 'School concert', type: 'school', starts_at: at(Math.min(tue + 7, 13), '18:00'), ends_at: at(Math.min(tue + 7, 13), '19:30'),
  location_label: 'school hall', important: true }, ['Lily', 'Max']);
await event({ title: 'Swimming carnival', type: 'sport', starts_at: at(Math.min(next(5) + 7, 13), '09:00'),
  ends_at: at(Math.min(next(5) + 7, 13), '14:00'), location_label: 'Aquatic Centre', important: true }, ['Lily']);
await event({ title: 'Mum’s yoga', type: 'other', starts_at: at(next(4), '06:30'), ends_at: at(next(4), '07:15'),
  location_label: 'gym', visibility: 'parent_only', repeat_days: [4], repeat_until: until }, ['Mum']);
await event({ title: 'Sleepover at Jack’s', type: 'social', starts_at: at(next(5), '18:00'), status: 'pending',
  created_by: m.Max }, ['Max']);
// This Thursday's swimming moved to 4pm, just that once.
must(await admin.from('event_overrides').insert({ event_id: swim, occurrence_date: day(thu),
  starts_at: at(thu, '16:00'), ends_at: at(thu, '17:00') }), 'override');

// ---------------------------------------------------------------------------
// Homework, tasks, meals
// ---------------------------------------------------------------------------
must(await admin.from('homework').insert([
  { household_id: hh, member_id: m.Lily, subject: 'Maths', description: 'Fractions – workbook pages 40–45', due_date: day(2), status: 'todo' },
  { household_id: hh, member_id: m.Lily, subject: 'Science', description: 'Water cycle poster', due_date: day(6), status: 'in_progress' },
  { household_id: hh, member_id: m.Max, subject: 'Spelling', description: '10 words for Friday’s test', due_date: day(1), status: 'todo' },
  { household_id: hh, member_id: m.Max, subject: 'Reading', description: 'Reading log – 20 minutes', due_date: day(0), status: 'done' },
]), 'homework');

must(await admin.from('tasks').insert(([
  { household_id: hh, owner_id: m.Mum, title: 'Sign excursion form and pay $15', category: 'forms', due_at: at(4, '09:00') },
  { household_id: hh, owner_id: m.Dad, title: 'Buy swimming goggles for Lily', category: 'shopping', due_at: at(1, '17:00') },
  { household_id: hh, owner_id: m.Dad, title: 'Book Max’s haircut', category: 'admin' },
  { household_id: hh, owner_id: m.Max, title: 'Pack football boots', category: 'chores', due_at: at(sat - 1 >= 0 ? sat - 1 : 0, '19:00') },
  { household_id: hh, owner_id: m.Mum, title: 'Renew library books', category: 'admin', status: 'done' },
]).map((t) => ({ status: 'open', due_at: null, ...t }))), 'tasks');

const dishes = ['Spaghetti bolognese', 'Chicken stir-fry', 'Pasta bake (quick – late training night)', 'Fish tacos',
  'Homemade pizza', 'Roast chicken and veggies', 'Soup and toasties'];
must(await admin.from('meals').insert(dishes.map((dish, i) => ({ household_id: hh, date: day(i), meal_type: 'dinner', dish }))), 'meals');

// ---------------------------------------------------------------------------
// Chat history
// ---------------------------------------------------------------------------
// Each person's chats are separate conversations; say() adds to the one last started.
const current = {};
async function startChat(who, title, minsAgo, kind = 'chat') {
  current[who] = must(await admin.from('conversations').insert({
    household_id: hh, member_id: m[who], title, kind, created_at: minutesAgo(minsAgo), updated_at: minutesAgo(minsAgo),
  }).select('id').single(), 'conversation').id;
}
async function say(who, role, text, minsAgo, extra = {}, suggestions = null) {
  const content = [{ type: 'text', text, ...extra }, ...(suggestions ? [{ type: 'suggestions', items: suggestions }] : [])];
  const id = must(await admin.from('messages').insert({
    household_id: hh, member_id: m[who], conversation_id: current[who], role, content, created_at: minutesAgo(minsAgo),
  }).select('id').single(), 'message').id;
  await admin.from('conversations').update({ updated_at: minutesAgo(minsAgo) }).eq('id', current[who]);
  return id;
}
async function card(who, messageId, kind, summary, status, minsAgo) {
  must(await admin.from('pending_actions').insert({
    household_id: hh, member_id: m[who], message_id: messageId, kind, payload: {}, summary, status,
    created_at: minutesAgo(minsAgo), resolved_at: status === 'pending' ? null : minutesAgo(minsAgo - 1),
  }), 'card');
}
const fmt = (n) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
  .format(new Date(`${day(n)}T12:00:00Z`));

await startChat('Dad', "What's on this week?", 300);
await say('Dad', 'user', "What's on this week?", 300);
await say('Dad', 'assistant',
  `Busy week! Highlights:\n- Lily: swimming Tue and Thu, piano Mon, Emma's party Sun\n- Max: football training Wed and his match Sat 9am\n- You're on swimming pickup at 6pm on Tuesdays and Thursdays\n- Mum has the parent–teacher meeting Wed 3:30pm\n\nOne clash to watch: Max's training ends at 5:30pm on Wednesday, while Mum's meeting runs until 4pm. Someone needs to drop him off by 4:30pm.`,
  299);

await startChat('Dad', "📷 Lily's school newsletter", 240);
await say('Dad', 'user', "📷 Photo\nLily's school newsletter", 240);
const news = await say('Dad', 'assistant',
  `I found 3 things in Lily's newsletter. Tap Confirm to add each one:\n- Swimming carnival, 9am–2pm at the Aquatic Centre\n- School concert for Lily and Max\n- Excursion form and $15, due ${fmt(4)}`,
  239);
await card('Dad', news, 'create_event', `Add “Swimming carnival” – ${fmt(Math.min(next(5) + 7, 13))}, 09:00–14:00 at Aquatic Centre for Lily`, 'confirmed', 238);
await card('Dad', news, 'create_event', `Add “School concert” – ${fmt(Math.min(tue + 7, 13))}, 18:00–19:30 at school hall for Lily, Max`, 'confirmed', 238);
await card('Dad', news, 'add_task', `Add task “Sign excursion form and pay $15” for Mum, due ${fmt(4)}`, 'confirmed', 238);
await say('Dad', 'assistant', `Done: Add “Swimming carnival” for Lily`, 237, { source: 'app' });

await startChat('Dad', 'Swimming at 4pm this Thursday', 120);
await say('Dad', 'user', 'Swimming is at 4pm this Thursday, just that once', 120);
const moved = await say('Dad', 'assistant',
  `Got it. I've set Lily's swimming on ${fmt(thu)} to 4–5pm, just that once. Every other week stays at 5–6pm. Tap Confirm to change it.`,
  119);
await card('Dad', moved, 'update_event', `Change “Swimming” on ${fmt(thu)} only: 17:00–18:00 → 16:00–17:00`, 'confirmed', 118);
await say('Dad', 'assistant', `Done: Change “Swimming” on ${fmt(thu)} only`, 117, { source: 'app' });

await startChat('Dad', 'Daily summaries', 60, 'summaries');
await say('Dad', 'assistant',
  `Today\n\nA steady day: school drop-off at 7:45am, then Lily's piano at 4pm.\n- Max has 10 spelling words due tomorrow\n- Remember to buy swimming goggles for Lily before tomorrow\n- Dinner is spaghetti bolognese`,
  60);

await startChat('Dad', 'Max sleepover at Jack’s', 10);
await say('Dad', 'user', 'Max wants a sleepover at Jack’s on Friday – is that ok?', 10);
const sleepover = await say('Dad', 'assistant',
  `Max asked for that one himself. It's waiting for your approval: **Sleepover at Jack's, ${fmt(next(5))} from 6pm**.\n- No clashes\n- His dentist check-up is earlier that afternoon at **3:30pm**`,
  9, {}, ['Remind Max to pack', "What else is on Friday?"]);
await card('Dad', sleepover, 'review_event', `Approve “Sleepover at Jack’s” (${fmt(next(5))}, 18:00)`, 'pending', 9);

// Lily's own chat: homework help, kid-friendly.
await startChat('Lily', 'Fractions homework', 90);
await say('Lily', 'user', 'Can you help me with my fractions homework?', 90);
await say('Lily', 'assistant',
  `Of course! 🎉 Your maths is pages 40–45, due ${fmt(2)}. Let's start with page 40. What's the first question? I'll give you a hint, not the answer.`,
  89);
await startChat('Lily', 'What to bring to swimming', 30);
await say('Lily', 'user', 'What do I need for swimming on Thursday?', 30);
await say('Lily', 'assistant',
  `This Thursday swimming is at 4pm (an hour earlier than usual) at the pool. Pack your towel, cap and goggles. Dad is getting you new goggles! 🏊‍♀️`,
  29);

console.log(`Demo family seeded in ${TZ}: Dad, Mum, Lily, Max. Password for all: ${PASSWORD}`);
for (const p of PEOPLE) console.log(`  ${p.nickname.padEnd(5)} ${p.email}`);
