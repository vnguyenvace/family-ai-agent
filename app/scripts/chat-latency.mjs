// Time typical chat commands against local Supabase (real Claude calls, a few cents).
//   SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=... node scripts/chat-latency.mjs [label]
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const url = process.env.SMOKE_SUPABASE_URL;
const key = process.env.SMOKE_SUPABASE_KEY;
assert.ok(url?.startsWith('http://127.0.0.1'), 'local Supabase only');
const label = process.argv[2] ?? '';
const run = Date.now();

const c = createClient(url, key, { auth: { persistSession: false } });
await c.auth.signUp({ email: `lat-${run}@example.test`, password: 'correct-horse-battery' });
await c.rpc('create_household', { p_name: 'Latency', p_nickname: 'Dad', p_timezone: 'Australia/Sydney' });
const code = (await c.rpc('invite_member', { p_nickname: 'Mia', p_role: 'child' })).data;
const mia = createClient(url, key, { auth: { persistSession: false } });
await mia.auth.signUp({ email: `lat-mia-${run}@example.test`, password: 'correct-horse-battery' });
await mia.rpc('claim_invite', { p_code: code });
const token = (await c.auth.getSession()).data.session.access_token;

const commands = [
  "What's on tomorrow?",
  'Add "Pay rent" Monday at 9am',
  'Mia has swimming Thursday at 5pm at the pool',
];

let total = 0;
for (const message of commands) {
  const before = (await c.from('tool_calls').select('id')).data?.length ?? 0;
  const t0 = performance.now();
  const res = await fetch(`${url}/functions/v1/chat`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ message }),
  });
  const json = await res.json();
  const ms = Math.round(performance.now() - t0);
  total += ms;
  const calls = (await c.from('tool_calls').select('tool').order('id')).data ?? [];
  const tools = calls.slice(before).map((x) => x.tool);
  console.log(`${label.padEnd(8)} ${String(ms).padStart(6)} ms  ${res.status}  tools: ${tools.join(', ') || '-'}  | ${message}`);
  if (res.status !== 200) console.log('   ', JSON.stringify(json).slice(0, 200));
}
console.log(`${label.padEnd(8)} average ${Math.round(total / commands.length)} ms`);
