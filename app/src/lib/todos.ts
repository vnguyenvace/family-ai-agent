// Today's checklist (to-dos and homework) and the morning card's summary line.
// Pure (no React Native imports) so it can be tested with Deno.

export type TaskRow = {
  id: string;
  title: string;
  due_at: string | null;
  status: string;
  owner_id: string | null;
  updated_at: string;
  /** false: a helper asked to add it and a parent hasn't approved it yet. */
  approved?: boolean;
  /** Who added it; children and helpers may change only the ones they added. */
  created_by?: string | null;
};
export type HomeworkRow = {
  id: string;
  subject: string;
  description: string | null;
  due_date: string; // YYYY-MM-DD
  status: string;
  member_id: string;
  updated_at: string;
};
export type Who = { id: string; nickname: string; color: string | null };

export type TodoItem = {
  key: string;
  kind: 'task' | 'homework';
  id: string;
  title: string;
  who: Who | null; // null = the whole family
  due: string | null; // "overdue", "today", "tomorrow", "9:00 AM" …
  overdue: boolean;
  done: boolean;
  /** Waiting for a parent's OK: shown, but can't be ticked and doesn't count yet. */
  pending: boolean;
  sort: number; // lower first
};

const localDate = (at: Date | number, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * What belongs on today's checklist:
 * - open to-dos that are overdue, due today or have no date; homework due today or tomorrow (or overdue);
 * - anything ticked off today stays, crossed out, so progress makes sense.
 * Open items come first (overdue, then soonest, then undated), done items last.
 */
export function buildTodoList(
  tasks: TaskRow[],
  homework: HomeworkRow[],
  people: Who[],
  now: Date,
  timeZone: string,
  locale?: string,
): TodoItem[] {
  const today = localDate(now, timeZone);
  const tomorrow = addDays(today, 1);
  const person = (id: string | null) => people.find((p) => p.id === id) ?? null;
  const doneToday = (updatedAt: string) => localDate(new Date(updatedAt), timeZone) === today;
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone });
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  const items: TodoItem[] = [];

  for (const t of tasks) {
    const done = t.status === 'done';
    const dueDay = t.due_at ? localDate(new Date(t.due_at), timeZone) : null;
    if (done ? !doneToday(t.updated_at) : dueDay !== null && dueDay > today) continue;
    const pending = t.approved === false;
    const overdue = !done && !pending && dueDay !== null && dueDay < today;
    // A due time of 00:00 or 23:59 means "some time that day": show "today", not a clock time.
    const hm = t.due_at ? clock.format(new Date(t.due_at)) : null;
    const allDay = hm === '00:00' || hm === '23:59';
    items.push({
      key: `task:${t.id}`,
      kind: 'task',
      id: t.id,
      title: t.title,
      who: person(t.owner_id),
      due: pending
        ? 'waiting for a parent'
        : overdue
          ? 'overdue'
          : dueDay === today
            ? t.due_at && !allDay
              ? time.format(new Date(t.due_at))
              : 'today'
            : null,
      overdue,
      done,
      pending,
      sort: (done ? 3e15 : pending ? 2.5e15 : 0) + (dueDay ? Date.parse(t.due_at!) : 2e15),
    });
  }

  for (const h of homework) {
    const done = h.status === 'done';
    if (done ? !doneToday(h.updated_at) : h.due_date > tomorrow) continue;
    const overdue = !done && h.due_date < today;
    items.push({
      key: `homework:${h.id}`,
      kind: 'homework',
      id: h.id,
      title: h.description ? `${h.subject}: ${h.description}` : h.subject,
      who: person(h.member_id),
      due: overdue ? 'overdue' : h.due_date === today ? 'due today' : 'due tomorrow',
      overdue,
      done,
      pending: false,
      sort: (done ? 3e15 : 0) + Date.parse(`${h.due_date}T08:00:00Z`),
    });
  }
  return items.sort((a, b) => a.sort - b.sort);
}

/** "3 events · 2 to-dos · Max: Spelling due tomorrow" for the morning card. */
export function summaryLine(
  eventsToday: number,
  items: TodoItem[],
  meId: string | undefined,
  isParent: boolean,
): string {
  const open = items.filter((i) => !i.done && !i.pending);
  const todos = open.filter((i) => i.kind === 'task').length;
  const homework = open.filter((i) => i.kind === 'homework');
  const parts = [
    eventsToday ? `${eventsToday} ${eventsToday === 1 ? 'event' : 'events'}` : 'No events',
    todos ? `${todos} ${todos === 1 ? 'to-do' : 'to-dos'}` : null,
  ];
  if (homework.length) {
    const h = homework[0];
    const name = isParent && h.who && h.who.id !== meId ? `${h.who.nickname}: ` : '';
    const subject = h.title.split(':')[0];
    parts.push(`${name}${subject} ${h.due}${homework.length > 1 ? ` +${homework.length - 1} more` : ''}`);
  }
  if (!todos && !homework.length) parts.push(items.length ? 'everything ticked off 🎉' : 'nothing to do');
  return parts.filter(Boolean).join(' · ');
}

/** End of today on this phone, for a quick-added to-do. */
export function endOfToday(now: Date): string {
  const d = new Date(now);
  d.setHours(23, 59, 0, 0);
  return d.toISOString();
}
