import { assertEquals } from "jsr:@std/assert@1";
import { checkPdf, cleanFileName } from "./document.ts";

const pdf = (pages: number) =>
  btoa(`%PDF-1.4\n1 0 obj << /Type /Pages /Count ${pages} >>\n` + Array.from({ length: pages }, (_, i) => `${i + 2} 0 obj << /Type /Page >>\n`).join("") + "%%EOF");

Deno.test("checkPdf counts pages and limits them", () => {
  assertEquals(checkPdf(pdf(3)), { pages: 3 });
  assertEquals("error" in checkPdf(pdf(21)), true);
  assertEquals(checkPdf(btoa("hello")), { error: "Only PDF files can be attached." });
  assertEquals(checkPdf("not base64!!"), { error: "Could not read that file." });
});

Deno.test("cleanFileName", () => {
  assertEquals(cleanFileName("Term 1 newsletter.pdf"), "Term 1 newsletter.pdf");
  assertEquals(cleanFileName(""), "Document.pdf");
  assertEquals(cleanFileName(42), "Document.pdf");
});
