# Family AI Agent – Architecture Plan

A private AI agent that manages the kids' school and sport schedules, homework, meals and Julian's own timeline, used through a React Native app.

## Goals

- One place for the whole family's schedule, homework and tasks.
- Chat with the agent in plain language: "Swimming moved to 5 pm Thursday."
- Proactive help: a morning briefing and reminders before every drop-off and pickup.
- Private by design: no third-party messaging apps, minimal data stored.

## Stack overview

- **App:** React Native with Expo (iOS and Android), Expo Router, Expo Notifications.
- **Backend:** Supabase – Postgres, Auth, Row Level Security, Edge Functions, scheduled jobs (pg\_cron).
- **Web dashboard (optional):** Next.js on Vercel for a larger-screen family view.
- **AI:** Claude API with tool use, called only from the backend.
- **Integrations:** Apple Calendar on iPhone via expo-calendar (Supabase stays the master copy); iCloud CalDAV later for server-side sync; email forwarding for school notices.

## How a message flows

1. A family member types a message in the app's chat screen.
2. The app sends it to a Supabase Edge Function with the user's auth token.
3. The Edge Function loads context: who is asking, today's events, open homework and tasks.
4. It calls Claude with the conversation and a list of tools.
5. Claude replies with tool calls (for example, update an event); the function runs them and returns the results to Claude.
6. The loop repeats until Claude gives a final answer, which is saved and sent back to the app.

## Data model (Supabase tables)

- **family\_members** – id, nickname, role (parent or child), push token.
- **events** – id, member\_id, title, type (school, sport, appointment), start, end, location label, recurrence, calendar\_event\_id.
- **homework** – id, member\_id, subject, description, due date, status.
- **tasks** – id, owner\_id, title, due, status (shopping, forms, payments and so on).
- **meals** – id, date, meal type, dish, notes.
- **messages** – id, member\_id, role, content, created\_at (chat history).

Turn on Row Level Security for every table: parents see everything; each child sees only their own rows.

## Agent tools

Define these as functions in the Edge Function and describe them to Claude:

- **list\_schedule(member, date\_range)** – events for one child or the whole family.
- **create\_event / update\_event / delete\_event** – writes to Supabase and syncs to Apple Calendar.
- **add\_homework / update\_homework / list\_homework**.
- **add\_task / complete\_task / list\_tasks**.
- **plan\_meals(week)** and **get\_meal\_plan(date)**.
- **find\_conflicts(date)** – spots clashes, such as two pickups at the same time.
- **send\_notification(member, message, time)** – queues a push reminder.

Start with read-only tools, then add write tools once the read side works well.

## Proactive features

- **Morning briefing:** a pg\_cron job at 6 am calls an Edge Function that asks Claude to summarise the day and pushes it to Julian.
- **Pickup reminders:** a job every 15 minutes checks upcoming events and sends a push 30 minutes before each drop-off or pickup.
- **Homework nudges:** an evening push to each child listing what is due tomorrow.

## Security checklist

- Claude API key and Google credentials live only in Supabase secrets, never in the app.
- Supabase Auth for every family member; Row Level Security on every table.
- Use nicknames and location labels ("school", "pool") instead of full names and addresses.
- Validate every tool call on the server; never let the model run raw SQL.
- Ask the agent to confirm before deleting or changing events.
- Rate-limit the chat function and log tool calls for review.

## Feature ideas to save time

Start with photo-to-calendar: it removes the most manual entry for the least effort.

- **Photo and email capture:** snap a school notice or fixture list, or forward an email; Claude reads it and creates the events, homework and tasks for you to confirm.
- **Driving planner:** store rough travel times between home, schools and sports venues; flag days with overlapping pickups and say when to leave.
- **Kids' own homework log:** each child adds and ticks off homework; the agent nudges them first and only alerts Julian if something is overdue.
- **Meals linked to the schedule:** quick meals suggested on late training nights; the week's plan turns into a shopping list.
- **Sunday review:** one message each Sunday evening with the week ahead, any clashes, and what needs buying or signing.

## Calendar privacy for the kids

The kids see only their own events, with almost no alerts; the full family picture stays with Julian.

- **Parent calendar (Julian only):** every event, task, bill, renewal and pickup. Never shared with the kids.
- **One calendar per child:** separate iCloud calendars, each shared only with that child, holding just their school, sport and homework events.
- **Quiet by default:** kids' events are written with no alerts, except ones Julian marks as important, such as a match or an exam.
- **Parent-only logistics:** pickups, driving, meals, bills and admin never go onto a child's calendar.
- In Supabase, add a visibility field to events (parent\_only or child) and only sync child events to that child's calendar.

* **Kids can add events:** a child adds an event in the app; it is saved as pending and Julian gets a push to approve or edit it before it syncs.
* **Calendar mapping:** store each child's calendar\_id and calendar name in family\_members; all syncing runs from Julian's phone, and iCloud sharing carries events to each child's iPhone.

## Build milestones

1. **Foundations:** Supabase project, tables, Auth, RLS; Expo app with login.
2. **Chat MVP:** chat screen plus Edge Function calling Claude, no tools yet.
3. **Read tools:** schedule, homework and tasks the agent can look up.
4. **Write tools:** create and update events and homework, with confirmation.
5. **Calendar sync:** write events to Apple Calendar with expo-calendar, following the calendar privacy rules below.
6. **Proactive layer:** push notifications, morning briefing, pickup reminders.
7. **Polish:** family dashboard, Vercel web view, Siri Shortcut for hands-free use in the car.

## Open questions

- Which events, if any, should alert the kids directly?
- Should the kids chat with the agent directly, or only see a dashboard?
- How long to keep chat history?
