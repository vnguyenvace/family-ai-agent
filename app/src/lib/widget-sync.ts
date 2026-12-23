import { requireOptionalNativeModule } from 'expo';

import { eventEmoji, nextUp, whenLabel } from '@/lib/next-up';
import type { Row } from '@/lib/occurrences';
import type { NextUpProps } from '@/widgets/next-up';

// The widget extension exists from 1.0.2 (build 17); older builds skip this quietly.
const available = requireOptionalNativeModule('ExpoWidgets') != null;
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function propsAt(at: Date, today: Row[], later: Row | null, todos: string[], timeZone: string): NextUpProps {
  const next = nextUp(today.filter((e) => !e.all_day && e.status !== 'rejected'), at);
  const base = { todos: todos.slice(0, 3), todoCount: todos.length };
  if (next) {
    const start = Date.parse(next.starts_at);
    const end = next.ends_at ? Date.parse(next.ends_at) : null;
    return {
      ...base,
      nextTitle: next.title,
      nextEmoji: eventEmoji(next),
      nextWhen: start <= at.getTime() ? `Now · until ${end ? timeFmt.format(end) : 'later'}` : `${timeFmt.format(start)}${end ? ` – ${timeFmt.format(end)}` : ''}`,
      laterLine: '',
    };
  }
  return {
    ...base,
    nextTitle: '',
    nextEmoji: '',
    nextWhen: '',
    laterLine: later ? `Next: ${eventEmoji(later)} ${later.title}, ${whenLabel(later, at, timeZone)}` : 'Nothing else planned',
  };
}

/**
 * Refresh the "Next up" widget from what Today shows. The timeline moves on at the end of
 * each event, so the widget stays current while the app is closed; after midnight it asks
 * the person to open nBOT.
 */
export function syncNextUpWidget(today: Row[], later: Row | null, todos: string[]) {
  if (!available) return;
  try {
    // Loaded only here, so builds without the widget extension never load it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const widget = (require('@/widgets/next-up') as typeof import('@/widgets/next-up')).default;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = new Date();
    const changes = today
      .filter((e) => !e.all_day && e.ends_at && Date.parse(e.ends_at) > now.getTime())
      .map((e) => Date.parse(e.ends_at!));
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const entries = [now.getTime(), ...new Set(changes)]
      .filter((t) => t < midnight.getTime())
      .sort((a, b) => a - b)
      .map((t) => ({ date: new Date(t), props: propsAt(new Date(t), today, later, todos, timeZone) }));
    entries.push({
      date: midnight,
      props: { nextTitle: '', nextEmoji: '', nextWhen: '', laterLine: 'Open nBOT to see today', todos: todos.slice(0, 3), todoCount: todos.length },
    });
    widget.updateTimeline(entries);
  } catch (e) {
    console.warn('Widget update failed:', (e as Error).message);
  }
}
