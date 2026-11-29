# Family AI Agent

A private family assistant for schedules, homework, tasks and meals. See
[the architecture plan](Family%20AI%20Agent%20–%20Architecture%20Plan.md).

- `app/` – Expo (SDK 58, Expo Router) iOS app
- `supabase/` – Postgres schema, Row Level Security, tests, Edge Functions

## Local development

```bash
supabase start                 # API on :54421, Studio on :54423 (ports shifted to avoid other projects)
supabase test db               # RLS tests (pgTAP)

cd app
npm install
# .env.local needs EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (see `supabase status`)
# smoke scripts create throwaway accounts and refuse to run against anything but local Supabase:
SMOKE_SUPABASE_URL=http://127.0.0.1:54421 SMOKE_SUPABASE_KEY=<local publishable key> npm run smoke
npx expo run:ios               # build and run the dev app (needed: calendar sync doesn't work in Expo Go)
```

`.env.local` decides which Supabase the app uses. To point a dev build at the local stack without
editing it, create a temporary `.env.development.local` (it takes priority in development) and start
Metro with `--clear`.

After changing native plugins in `app.json`, regenerate and check the iOS project:
`npx expo prebuild --platform ios --clean && npm run check:ios` (iOS crashes an app that asks
for a permission without its usage text).

### Chat agent (Edge Function)

```bash
# supabase/functions/.env (gitignored)
ANTHROPIC_API_KEY=sk-ant-...
# CHAT_MODEL=claude-opus-5-5     # optional override, e.g. claude-sonnet-5-5 to cut cost

supabase functions serve --env-file supabase/functions/.env
deno test --config supabase/functions/_shared/deno.json supabase/functions/_shared/   # unit tests
cd app && npm run smoke:chat   # end-to-end: auth, limits, privacy, and real replies when a key is set
```

In production: `supabase secrets set ANTHROPIC_API_KEY=...` then `supabase functions deploy chat`.

How a chat turn works ([chat/index.ts](supabase/functions/chat/index.ts)):

1. `withSupabase({ auth: 'user' })` validates the caller's token (so `verify_jwt` is off in config).
2. Rate limit: 20 messages per person per 10 minutes.
3. Context (next 48h of events, homework due in 3 days, open tasks) is read with the caller's
   RLS-scoped client, so a child's context only ever contains their own items.
4. Claude gets a frozen, cached system prompt, the last 40 messages as plain text, the new
   message, and the context as a trailing system note. History never replays thinking blocks,
   so trimming old turns is always valid.
5. Both messages are saved; chat history is deleted after 90 days.

After changing the schema: add a migration in `supabase/migrations/`, run
`supabase db reset`, then `npm run db:types` in `app/`.

## Apple Calendar sync

- One parent's phone is the **sync phone** (Family tab → Calendar sync). It writes the schedule into
  calendars the parent chooses: an existing calendar or a new one, for the parents and for each child.
- Every occurrence in the next 8 weeks becomes its own calendar entry, so repeats and one-off changes
  come out right without recurrence rules. `calendar_links` records what was written, so each sync
  only creates, updates or removes what changed.
- Children's calendars get only their own approved, child-visible events, silent unless marked
  important. A child's calendar can't be the parents' or a sibling's.
- Switching calendars removes the app's entries from the old one; a calendar the app created is
  deleted if it is left empty. Nothing else in the user's calendars is touched.
- Sync runs on launch, when the app returns to the foreground, and after a change is confirmed.
- Planner tests: `deno test --no-config app/src/lib/calendar-plan.test.ts`.

## Photos and voice

- **Photo to calendar:** the 📷 button in Chat sends a photo (school notice, fixture list,
  homework sheet) with an optional note. It is shrunk on the phone (≤1600 px JPEG), read by
  Claude for that one message and never stored; the agent proposes each event, homework item
  and task as cards, with **Confirm all** when there are several. Test: `app/scripts/photo-e2e.mjs`.
- **Voice:** the 🎙 button dictates into the message box (on-device recognition when supported);
  nothing is sent until you tap send.

## Notifications

A pg_cron job calls the `notify` function every 5 minutes. It works out what is due per
household (pure, tested logic in `_shared/notify-plan.ts`) and claims each notification in
`notification_log` before sending, so nothing is ever sent twice.

| What | Who | When (household time) |
| --- | --- | --- |
| Event reminder | Kids for their own events; parents for parent-only logistics and their own events | `remind_minutes_before`, default 30 min before |
| Morning briefing (written by Claude, also posted in Chat) | Parents | from `briefing_time`, default 06:00 |
| Homework due tomorrow | Each child | from `evening_time`, default 18:00 |
| Overdue homework | Parents | from `evening_time` |
| Week ahead (Claude) | Parents | Sundays from `evening_time` |
| A child added an event | Parents | when the child confirms it |

Setup per environment (never committed):

```bash
supabase secrets set CRON_SECRET=<random>        # function secret
# then in SQL, so the cron job can reach the function:
select vault.create_secret('https://<project>.supabase.co/functions/v1/notify', 'notify_url');
select vault.create_secret('<same random>', 'notify_cron_secret');
```

Push tokens need the app linked to an EAS project (`extra.eas.projectId`) and a real iPhone.
Test locally with `app/scripts/notify-e2e.mjs` (dry-run pushes, one Claude call).

## Demo family

For App Store screenshots and demos: see [docs/DEMO.md](docs/DEMO.md) (`npm run demo:seed` in `app/`).

## Access model

- A **household** has any number of parents and children.
- **Parents** see and manage everything in their household.
- **Children** see only themselves, their own homework and tasks, and events they are
  attached to (via `event_members`) that are marked `visibility = 'child'`.
- Children propose events with `propose_event()`; these stay `pending` until a parent approves.
- Everyone reads only their own chat history. Chat is written by the Edge Function and kept 90 days.
- New members join with an invite code from `invite_member()`. Parents sign up with email, then
  `claim_invite()`. **Children need no email, and a parent approves every sign-in**: parents set a
  family PIN (`set_family_pin`); each child has their own sign-in code (`family_members.kid_code`,
  shown on their card; `new_kid_code` replaces it) and types it with the PIN. [kid-login](supabase/functions/kid-login/index.ts) opens a
  `kid_requests` row and pushes the parents, who approve or deny in the Family tab
  (`decide_kid_request`). The child's phone polls; once approved it gets a one-time token
  (`verifyOtp`), and on the first sign-in a login is created (`kid-<uuid>@kids.nbot.invalid`, never
  shown). PIN: bcrypt in `private.family_pins`, 5 wrong = 15 min lock, 20 = until a parent sets it
  again. Requests expire after 10 minutes, max 5 per child per hour. End-to-end check, from `app/`:
  `node scripts/kid-login-check.mjs` with `SMOKE_SUPABASE_URL`, `SMOKE_SUPABASE_KEY`, `SUPABASE_SECRET_KEY`.

## Status

- [x] Phase 1 – Foundations: schema, RLS, tests, login and onboarding
- [x] Phase 2 – Chat MVP
- [x] Phase 3 – Read tools
- [x] Phase 4 – Write tools with confirmation
- [x] Phase 5 – Apple Calendar sync
- [x] Phase 6 – Push reminders and briefings (needs EAS link + device to deliver)
- [~] Phase 7 – Photo capture ✓, voice input ✓; polish to come

## Later

- [ ] **Voice assistant ("call a name and it answers").** iOS only lets Siri listen for a wake word
  in the background, so:
  1. **Siri App Intent first:** "Hey Siri, ask nBOT what's on today". Siri passes the words
     to the chat agent and speaks the reply; works locked, in CarPlay, on AirPods and HomePod.
     Changes still need a tap in the app. Needs a small native Swift piece (Expo config plugin),
     secure token sharing with the intent, and the EAS development build on a real iPhone. ~1–2 days.
  2. **Optional hands-free mode while the app is open** (kitchen iPad, car mount): on-device wake
     word such as Picovoice Porcupine ("Hey Family") → existing dictation → spoken reply. Free for
     personal use, paid licence for commercial. ~1 day.
  3. Not planned: an Alexa skill (more work, and family questions would pass through Amazon).
  - Both need spoken replies: add short text-to-speech answers with `expo-speech`.
