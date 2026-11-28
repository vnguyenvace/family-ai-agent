// One colour per family member, used on the Today tab, the Family tab and the
// calendars the app creates. Pure: no React Native imports (tested with Deno).

/** Distinct, readable on white and black, and valid Apple Calendar colours. */
export const MEMBER_PALETTE = [
  '#1A73E8', // blue
  '#E8710A', // orange
  '#188038', // green
  '#A142F4', // purple
  '#D01884', // pink
  '#12B5CB', // teal
  '#B31412', // red
  '#F9AB00', // amber
] as const;

export const FAMILY_COLOR = '#80868B'; // whole-family events

type Colored = { id: string; color: string | null; created_at?: string };

/** A stable fallback when no colour is stored yet (e.g. a child whose parent hasn't opened the app). */
export function fallbackColor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MEMBER_PALETTE[h % MEMBER_PALETTE.length];
}

export const colorOf = (m: Colored | undefined | null) => (m ? (m.color ?? fallbackColor(m.id)) : FAMILY_COLOR);

/**
 * Colours for members that don't have one yet, avoiding colours already taken
 * (oldest members first). Returns only the members that need saving.
 */
export function assignMissingColors(members: Colored[]): { id: string; color: string }[] {
  const ordered = [...members].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id));
  const used = new Set(ordered.map((m) => m.color).filter(Boolean) as string[]);
  const out: { id: string; color: string }[] = [];
  for (const m of ordered) {
    if (m.color) continue;
    const free = MEMBER_PALETTE.find((c) => !used.has(c)) ?? fallbackColor(m.id);
    used.add(free);
    out.push({ id: m.id, color: free });
  }
  return out;
}
