import type { Database } from '@/lib/database.types';
import { supabase } from '@/lib/supabase';

export type Occurrence = Database['public']['Functions']['event_occurrences']['Returns'][number];
export type Person = { id: string; nickname: string; color: string | null; role?: 'parent' | 'child' | 'helper' };
export type Row = Occurrence & { people: Person[] };

/**
 * Events between two instants, repeats expanded and one-off changes applied, each with
 * who it is for. RLS decides what the signed-in person sees (a child only sees themself).
 */
export async function loadOccurrences(from: Date, to: Date): Promise<{ rows: Row[]; people: Person[] }> {
  const { data, error } = await supabase.rpc('event_occurrences', {
    p_from: from.toISOString(),
    p_to: to.toISOString(),
  });
  if (error) console.warn(error.message);
  const ids = [...new Set((data ?? []).map((o) => o.event_id))];
  const [{ data: links }, { data: people }] = await Promise.all([
    ids.length
      ? supabase.from('event_members').select('event_id, member_id').in('event_id', ids)
      : Promise.resolve({ data: [] as { event_id: string; member_id: string }[] }),
    supabase.from('family_members').select('id, nickname, color, role'),
  ]);
  const byId = new Map<string, Person>((people ?? []).map((p) => [p.id, p]));
  const rows = (data ?? []).map((o) => ({
    ...o,
    people: (links ?? [])
      .filter((l) => l.event_id === o.event_id)
      .map((l) => byId.get(l.member_id))
      .filter((p): p is Person => !!p),
  }));
  return { rows, people: people ?? [] };
}
