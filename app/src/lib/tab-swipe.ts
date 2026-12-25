// Swiping sideways between the three tabs. Pure, for Deno tests.

/** The tabs in the order they sit in the bar. */
export const TAB_ORDER = ['/', '/chat', '/family'] as const;

const tabIndex = (pathname: string) =>
  pathname.startsWith('/chat') ? 1 : pathname.startsWith('/family') ? 2 : pathname === '/' || pathname === '' ? 0 : -1;

/**
 * Where a finished sideways swipe goes, or null to stay. A finger moving left (negative)
 * brings in the tab on the right, like turning a page. It takes a deliberate swipe: dragging
 * 40% of the screen across, or a quick flick of at least a third of it.
 */
export function swipeTarget(pathname: string, dx: number, vx: number, width: number): string | null {
  const i = tabIndex(pathname);
  if (i < 0) return null;
  const far = Math.abs(dx) >= width * 0.4;
  const flick = Math.abs(dx) >= width / 3 && Math.abs(vx) >= 600 && Math.sign(vx) === Math.sign(dx);
  if (!far && !flick) return null;
  const next = i + (dx < 0 ? 1 : -1);
  return TAB_ORDER[next] ?? null;
}
