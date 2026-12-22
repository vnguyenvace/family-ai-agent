// The light formatting the assistant uses (**bold**, "- " lists), turned into lines and spans.
// Pure (no React Native imports) so it can be tested with Deno.

export type Span = { text: string; bold: boolean };
export type Line = { kind: 'text' | 'bullet' | 'number'; marker?: string; spans: Span[] };

function spans(text: string): Span[] {
  const out: Span[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false });
  return out;
}

export function parseFormatted(text: string): Line[] {
  return text.split('\n').map((raw) => {
    const bullet = raw.match(/^\s*[-•*]\s+(.*)$/);
    if (bullet) return { kind: 'bullet', marker: '•', spans: spans(bullet[1]) };
    const numbered = raw.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (numbered) return { kind: 'number', marker: `${numbered[1]}.`, spans: spans(numbered[2]) };
    return { kind: 'text', spans: spans(raw) };
  });
}

/**
 * While a reply streams in, hide the follow-up line ("[[next: …]]") the server
 * turns into chips, including when only its first characters have arrived.
 */
export function hideNextLine(text: string): string {
  const i = text.lastIndexOf('[');
  if (i === -1) return text.trimEnd();
  const start = text[i - 1] === '[' ? i - 1 : i;
  const tail = text.slice(start).trimEnd().toLowerCase();
  const marker = '[[next:';
  return (marker.startsWith(tail) || tail.startsWith(marker) ? text.slice(0, start) : text).trimEnd();
}
