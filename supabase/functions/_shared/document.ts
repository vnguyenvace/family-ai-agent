// PDFs people attach in the chat (school newsletters, timetables, fixture lists).
// Like photos, they are read by Claude and never stored.

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;

/** Check an attached PDF; returns its page count, or a message to show the person. */
export function checkPdf(base64: string): { pages: number } | { error: string } {
  if (base64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4 + 4) return { error: "That file is too large. Files up to 5 MB work." };
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  } catch {
    return { error: "Could not read that file." };
  }
  const text = new TextDecoder("latin1").decode(bytes);
  if (!text.startsWith("%PDF-")) return { error: "Only PDF files can be attached." };
  // Each page object has /Type /Page (the page tree is /Type /Pages).
  const pages = (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
  if (pages > MAX_PDF_PAGES) {
    return { error: `That PDF has ${pages} pages. Files up to ${MAX_PDF_PAGES} pages work: try sending just the pages you need.` };
  }
  return { pages: Math.max(pages, 1) };
}

/** "newsletter.pdf" as the person's file name, kept short and plain. */
export function cleanFileName(name: unknown): string {
  const plain = typeof name === "string" ? name.replace(/[\u0000-\u001f\[\]]/g, "").trim() : "";
  if (!plain) return "Document.pdf";
  return plain.length > 60 ? `${plain.slice(0, 50)}…${plain.slice(-8)}` : plain;
}
