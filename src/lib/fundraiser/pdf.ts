import { formatINR } from "./money";

/** Dependency-free, valid PDF 1.4 report. Text only — no raw statement data. */
export function buildReportPdf(
  rows: Array<{ dateISO: string; name: string; amountPaise: number; method: string; status: string }>,
  totalPaise: number,
): Buffer {
  const escape = (s: string) =>
    s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)").replace(/[^\x20-\x7E]/g, "?");

  const pages: string[][] = [];
  let page: string[] = [];
  const push = (text: string) => {
    if (page.length >= 46) { pages.push(page); page = []; }
    page.push(text);
  };
  push("Fundraiser Transparency Report");
  push(`Total verified: ${formatINR(totalPaise)}  ·  Generated ${new Date().toISOString().slice(0, 10)}`);
  push("");
  for (const r of rows) push(`${r.dateISO}  ${r.name}  ${r.method}  ${r.status}  ${formatINR(r.amountPaise)}`);
  if (page.length) pages.push(page);
  if (!pages.length) pages.push(["No verified contributions yet."]);

  // Object layout: 1 = font, 2 = Pages, then per page: page obj + content obj.
  const objects: string[] = [];
  objects[0] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  const kids: string[] = [];
  let nextId = 3;
  for (const lines of pages) {
    const pageId = nextId++;
    const contentId = nextId++;
    kids.push(`${pageId} 0 R`);
    const content = `BT /F1 11 Tf 56 770 Td ${lines
      .map((l, i) => `${i ? "0 -18 Td " : ""}(${escape(l)}) Tj`)
      .join(" ")} ET`;
    objects[pageId - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId - 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  objects.push(`<< /Type /Catalog /Pages 2 0 R >>`);
  const rootId = objects.length;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  void rootId;
  const xrefPos = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${objects.length + 1} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf);
}
