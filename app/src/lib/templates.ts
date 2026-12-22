// Quick-add templates for helpers: common household events and to-dos to start from.
// Each opens a form already filled in; the helper edits the name ("Evie's vet visit"),
// picks the day, and a parent approves it. Pure data (no React Native imports).

export type Repeat = 'once' | 'weekly' | 'monthly';

export type EventTemplate = {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
  repeat: Repeat;
  /** Start time, minutes after midnight, and length in minutes. */
  minutes: number;
  length: number;
  /** For weekly ones: ISO weekdays 1 (Mon) .. 7 (Sun). */
  weekdays?: number[];
  /** For monthly ones: day of the month. */
  monthDay?: number;
};

export type TodoTemplate = { id: string; emoji: string; title: string; subtitle: string };

export const EVENT_TEMPLATES: EventTemplate[] = [
  { id: 'vet', emoji: '🐾', title: 'Vet visit', subtitle: 'One-off', repeat: 'once', minutes: 9 * 60, length: 60 },
  { id: 'flea', emoji: '💊', title: 'Flea & tick treatment', subtitle: 'Every month', repeat: 'monthly', minutes: 8 * 60, length: 30, monthDay: 10 },
  { id: 'cleaning', emoji: '🧹', title: 'Cleaning day', subtitle: 'Every week', repeat: 'weekly', minutes: 9 * 60, length: 180, weekdays: [1] },
  { id: 'laundry', emoji: '🧺', title: 'Laundry day', subtitle: 'Every week', repeat: 'weekly', minutes: 10 * 60, length: 120, weekdays: [3] },
  { id: 'bins', emoji: '🗑️', title: 'Bins out', subtitle: 'Every week', repeat: 'weekly', minutes: 19 * 60, length: 30, weekdays: [2] },
  { id: 'gardener', emoji: '🌿', title: 'Gardener visit', subtitle: 'Every week', repeat: 'weekly', minutes: 8 * 60, length: 120, weekdays: [5] },
  { id: 'trades', emoji: '🔧', title: 'Plumber visit', subtitle: 'Tradesperson, one-off', repeat: 'once', minutes: 10 * 60, length: 120 },
  { id: 'delivery', emoji: '📦', title: 'Delivery expected', subtitle: 'One-off', repeat: 'once', minutes: 10 * 60, length: 120 },
  { id: 'pickup', emoji: '🚸', title: 'School pickup', subtitle: 'Weekdays', repeat: 'weekly', minutes: 15 * 60, length: 30, weekdays: [1, 2, 3, 4, 5] },
  { id: 'other', emoji: '✏️', title: '', subtitle: 'Something else', repeat: 'once', minutes: 9 * 60, length: 60 },
];

export const TODO_TEMPLATES: TodoTemplate[] = [
  { id: 'groceries', emoji: '🛒', title: 'Grocery run', subtitle: 'Shopping' },
  { id: 'supplies', emoji: '🧴', title: 'Restock cleaning supplies', subtitle: 'Running low' },
  { id: 'sheets', emoji: '🛏️', title: 'Change the bed sheets', subtitle: 'Housework' },
  { id: 'walk', emoji: '🐕', title: 'Walk the dog', subtitle: 'Pets' },
  { id: 'dinner', emoji: '🍽️', title: 'Prep dinner', subtitle: 'Cooking' },
  { id: 'medicine', emoji: '💊', title: 'Give pet medicine', subtitle: 'Pets' },
];

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** "Every Mon, Wed", "Every weekday", "Every month on the 10th", or null for a one-off. */
export function repeatLabel(days: number[] | null | undefined, monthDay: number | null | undefined): string | null {
  if (monthDay) return `Every month on the ${ordinal(monthDay)}`;
  if (!days?.length) return null;
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join() === '1,2,3,4,5') return 'Every weekday';
  if (sorted.length === 7) return 'Every day';
  return `Every ${sorted.map((d) => WEEKDAY[d - 1]).join(', ')}`;
}

/**
 * Days from today to the first time it happens: a one-off on the picked day; weekly on the
 * next picked weekday; monthly on the next time that day of the month comes round
 * (the 31st means the last day in shorter months).
 */
export function firstDayOffset(now: Date, repeat: Repeat, pickedOffset: number, weekdays: number[], monthDay: number): number {
  if (repeat === 'once') return pickedOffset;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let offset = 0; offset < 62; offset++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    if (repeat === 'weekly') {
      const iso = d.getDay() === 0 ? 7 : d.getDay();
      if (weekdays.includes(iso)) return offset;
    } else {
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      if (d.getDate() === Math.min(monthDay, lastDay)) return offset;
    }
  }
  return pickedOffset;
}
