import "server-only";
import * as XLSX from "xlsx";
import { parseCsvStatement, parseLooseText, parseStatementRows } from "@/lib/fundraiser/parse";
import type { ParsedTransaction } from "@/lib/fundraiser/types";

/** Server-side extraction for CSV, Excel and text-layer PDFs. Scanned images go through client OCR. */
export async function extractTransactions(file: File): Promise<{ rows: ParsedTransaction[]; kind: string }> {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (name.endsWith(".csv") || file.type === "text/csv") {
    return { kind: "csv", rows: parseCsvStatement(buffer.toString("utf8"), file.name) };
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls") || file.type.includes("spreadsheet") || file.type.includes("excel")) {
    const workbook = XLSX.read(buffer, { type: "buffer", dateNF: "yyyy-mm-dd" });
    const rows: ParsedTransaction[] = [];
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      if (!sheet) continue;
      const cells = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: false, dateNF: "yyyy-mm-dd" });
      rows.push(...parseStatementRows(cells, file.name));
    }
    return { kind: "excel", rows };
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    // PDF.js has runtime-specific dependencies; never initialize it for CSV/Excel uploads.
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      const text = result.text ?? "";
      const rows = parseCsvStatement(text, file.name);
      return { kind: "pdf", rows: rows.length ? rows : parseLooseText(text) };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }
  throw new Error(`Unsupported file type: ${file.name}. Use CSV, Excel or PDF.`);
}
