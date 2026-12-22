// "Try these" on the Tutor screen, built from real homework rather than generic questions.
// Pure (no React Native imports) so it can be tested with Deno.

export type TutorHomework = { subject: string; description: string | null; due_date: string; who?: string | null };

const short = (s: string, n = 32) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function tutorSuggestions(homework: TutorHomework[], isParent: boolean): string[] {
  const upcoming = [...homework].sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 3);
  const fromHomework = upcoming.map((h) => {
    const what = h.description ? `${h.subject}: ${short(h.description)}` : h.subject;
    if (isParent) return `How do I explain ${h.who ? `${h.who}'s ` : ''}${h.subject.toLowerCase()} homework?`;
    if (/spell/i.test(h.subject)) return 'Help me practise my spelling words';
    return `Help me with ${what}`;
  });
  const general = isParent
    ? ['Explain fractions simply', 'Fun ways to practise times tables']
    : ["Quiz me on what I'm learning", 'Why is the sky blue?'];
  return [...new Set([...fromHomework, ...general])].slice(0, 5);
}
