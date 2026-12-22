// Claude cost per family from the ai_usage table.
// Usage (from app/): bash scripts/usage-report.sh             (local Supabase, last 30 days)
//                    bash scripts/usage-report.sh --remote    (live project)
//                    bash scripts/usage-report.sh --days 7
// (Not an npm script on purpose: package.json scripts are part of the app's
// fingerprint, and changing them stops over-the-air updates reaching store builds.)
import { createClient } from '@supabase/supabase-js';

// US$ per million tokens (Claude API list prices, checked Dec 2026; update if they change).
// Cache writes cost 1.25x input for the 5-minute cache and 2x for the 1-hour cache.
const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
};

const days = Number(process.argv[process.argv.indexOf('--days') + 1]) || 30;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error('Run through scripts/usage-report.sh, which sets SUPABASE_URL and SUPABASE_SECRET_KEY.');
const admin = createClient(url, key, { auth: { persistSession: false } });

const unknown = new Set();
function cost(r) {
  const p = PRICES[r.model];
  if (!p) {
    unknown.add(r.model);
    return 0;
  }
  return (
    (r.input_tokens * p.input +
      r.output_tokens * p.output +
      r.cache_read_tokens * p.cacheRead +
      r.cache_write_5m_tokens * p.input * 1.25 +
      r.cache_write_1h_tokens * p.input * 2) /
    1e6
  );
}

const since = new Date(Date.now() - days * 864e5).toISOString();
const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await admin.from('ai_usage').select('*').gte('created_at', since).order('id').range(from, from + 999);
  if (error) throw new Error(error.message);
  rows.push(...data);
  if (data.length < 1000) break;
}
const { data: households } = await admin.from('households').select('id, name');
const nameOf = (id) => households?.find((h) => h.id === id)?.name ?? id.slice(0, 8);

const fam = new Map();
for (const r of rows) {
  const f = fam.get(r.household_id) ?? { replies: 0, summaries: 0, steps: 0, photos: 0, failed: 0, cost: 0, first: r.created_at };
  if (r.kind === 'chat') f.replies++;
  else f.summaries++;
  f.steps += r.steps;
  f.photos += r.had_image ? 1 : 0;
  f.failed += r.failed ? 1 : 0;
  f.cost += cost(r);
  fam.set(r.household_id, f);
}

const $ = (n) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
console.log(`Claude cost per family, last ${days} days (${rows.length} replies and summaries)\n`);
const table = [...fam.entries()]
  .sort((a, b) => b[1].cost - a[1].cost)
  .map(([id, f]) => ({
    family: nameOf(id),
    replies: f.replies,
    'steps/reply': f.replies ? (f.steps - f.summaries) / f.replies : 0,
    photos: f.photos,
    summaries: f.summaries,
    cost: $(f.cost),
    'per reply': f.replies ? $(f.cost / f.replies) : '-',
    'per 30 days': $((f.cost / days) * 30),
  }));
console.table(table);
const total = [...fam.values()].reduce((s, f) => s + f.cost, 0);
if (fam.size) console.log(`\nAverage per family: ${$(total / fam.size)} over ${days} days (${$((total / fam.size / days) * 30)} per 30 days)`);
if (unknown.size) console.log(`\nNo price for: ${[...unknown].join(', ')} (counted as $0; add it to PRICES).`);
