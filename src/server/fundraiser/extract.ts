import "server-only";
import { PDFParse } from "pdf-parse";
import * as XLSX from "xlsx";
import { parseCsvStatement, parseLooseText } from "@/lib/fundraiser/parse";
import type { ParsedTransaction } from "@/lib/fundraiser/types";

/** Server-side extraction for CSV, Excel and text-layer PDFs. Scanned images go through client OCR. */
export async function extractTransactions(file: File): Promise<{ rows: ParsedTransaction[]; kind: string }> {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (name.endsWith(".csv") || file.type === "text/csv") {
    return { kind: "csv", rows: parseCsvStatement(buffer.toString("utf8"), file.name) };
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls") || file.type.includes("spreadsheet") || file.type.includes("excel")) {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
    if (!sheet) return { kind: "excel", rows: [] };
    const csv = XLSX.utils.sheet_to_csv(sheet);
    return { kind: "excel", rows: parseCsvStatement(csv, file.name) };
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    await parser.destroy().catch(() => undefined);
    const text = result.text ?? "";
    const rows = parseCsvStatement(text, file.name);
    return { kind: "pdf", rows: rows.length ? rows : parseLooseText(text) };
  }
  throw new Error(`Unsupported file type: ${file.name}. Use CSV, Excel or PDF.`);
}
