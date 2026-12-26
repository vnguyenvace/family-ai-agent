// Swiping sideways between the three tabs, like turning pages. Pure, for Deno tests; the
// 'worklet' functions also run on the UI thread during the swipe.

/** The tabs in the order they sit in the bar, by route name and by path. */
export const TAB_NAMES = ['index', 'chat', 'family'] as const;
export const TAB_ORDER = ['/', '/chat', '/family'] as const;
const LAST = TAB_ORDER.length - 1;

/** Which page a path is on: 0, 1 or 2, or -1 for a screen that isn't a tab. */
export const tabIndex = (pathname: string) =>
  pathname.startsWith('/chat') ? 1 : pathname.startsWith('/family') ? 2 : pathname === '/' || pathname === '' ? 0 : -1;

/**
 * Which page a finished swipe settles on. A finger moving left (negative) brings in the page
 * on the right. It takes a deliberate swipe: dragging 40% of the screen across, or a quick
 * flick of at least a third of it. Otherwise the page springs back.
 */
export function pageTarget(from: number, dx: number, vx: number, width: number): number {
  'worklet';
  const far = Math.abs(dx) >= width * 0.4;
  const flick = Math.abs(dx) >= width / 3 && Math.abs(vx) >= 600 && Math.sign(vx) === Math.sign(dx);
  if (!far && !flick) return from;
  return Math.min(LAST, Math.max(0, from + (dx < 0 ? 1 : -1)));
}

/**
 * Where the pages sit while the finger drags: they follow it one-to-one, and past the first
 * or last page they stretch with resistance instead of stopping dead.
 */
export function dragPosition(from: number, dx: number, width: number): number {
  'worklet';
  const pos = from - dx / width;
  if (pos < 0) return pos * 0.25;
  if (pos > LAST) return LAST + (pos - LAST) * 0.25;
  return pos;
}

/**
 * How a page looks for where the swipe is: the page being left shrinks a little and dims a
 * little as the next one slides over it.
 */
export function pageLook(index: number, pos: number, width: number) {
  'worklet';
  const away = Math.min(Math.abs(index - pos), 1);
  return { translateX: (index - pos) * width, scale: 1 - 0.03 * away, opacity: 1 - 0.15 * away };
}
