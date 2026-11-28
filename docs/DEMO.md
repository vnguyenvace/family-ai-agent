# nBOT demo family (App Store screenshots and demos)

A fictional family that shows off every feature, in **local** Supabase only. It never touches
the hosted project or your real family.

## The Carter family

| Who | Email | Role | Colour |
|---|---|---|---|
| Dad | `dad@demo.nbot.test` | parent | blue |
| Mum | `mum@demo.nbot.test` | parent | pink |
| Lily (10) | `lily@demo.nbot.test` | child | orange |
| Max (8) | `max@demo.nbot.test` | child | green |

Password for everyone: **`nbot-demo-2026`**

What's in it (14 days from the day you seed):

- School drop-offs (weekdays, parent-only), Lily's swimming Tue/Thu (one Thursday moved to
  4pm) with Dad's pickup, piano on Mondays, Max's football training and Saturday matches,
  a dentist check-up, a parent–teacher meeting, Emma's party, dinner at Grandma's, a school
  concert for both kids, a swimming carnival, Mum's yoga, and a sleepover Max asked for that is
  waiting for approval.
- Homework (due soon, in progress, done), tasks (excursion form, goggles, haircut, boots),
  a week of dinners.
- Chat: a weekly overview, a newsletter photo turned into confirmed cards, a spoken
  "swimming is at 4pm this Thursday" change, the morning briefing, a live **Confirm** card for
  the sleepover, and Lily's own homework-help chat.

## 1. Recreate the data

```bash
supabase start                 # from the repo root, if it isn't running
cd app && npm run demo:seed    # replaces any previous demo family; dates start today
```

Optional time zone (defaults to your Mac's): `bash scripts/demo.sh Australia/Sydney`.
Re-seed on the day you take screenshots so "Today" and "Tomorrow" have events.

## 2. Run the app against the demo (release build, no dev overlays)

```bash
cd app
# Temporarily point release builds at local Supabase (gitignored; delete afterwards!)
KEY=$(cd .. && supabase status -o json | python3 -c "import json,sys; print(json.load(sys.stdin)['PUBLISHABLE_KEY'])")
printf 'EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421\nEXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\n' "$KEY" > .env.production.local

# iPhone 17 Pro Max = the 6.9" size App Store Connect requires (1320 × 2868)
PM=$(xcrun simctl list devices available | grep "iPhone 17 Pro Max" | head -1 | grep -oE "[0-9A-F-]{36}")
xcrun simctl boot "$PM"; open -a Simulator
npx expo run:ios --configuration Release --device "$PM"

# Apple-style status bar: 9:41, full battery
xcrun simctl status_bar "$PM" override --time "9:41" --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiBars 3 --operatorName ""
```

Sign in as Dad (most screenshots) or Lily (the kid's view).

## 3. Screenshots

In the Simulator: **Window → Show Device Bezels** off, then **⌘S** (saved to the Desktop).

Suggested order (the first three matter most on the App Store):

1. Sign-in screen with the nBOT icon
2. Today (Dad): the colour-coded fortnight, day by day
3. Chat: the newsletter photo turned into cards
4. Chat: "Swimming is at 4pm this Thursday" + the sleepover approval card
5. Chat: the morning briefing
6. Family: colours and Voice settings
7. Lily's view: only her events, and homework help

Chat replies are real (local Claude via `supabase functions serve`), so you can stage extra
conversations; each question costs a few cents.

## 4. Clean up afterwards

```bash
cd app
rm .env.production.local                      # otherwise local release builds keep using the demo
xcrun simctl status_bar "$PM" clear
```
