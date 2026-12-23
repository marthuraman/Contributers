import * as XLSX from "xlsx";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { statementDatabaseError } from "@/server/fundraiser/import-errors";
import { DEFAULT_SETTINGS } from "@/lib/fundraiser/types";

vi.mock("server-only", () => ({}));
vi.mock("@/server/fundraiser/auth", () => ({ currentAdmin: vi.fn(async () => "admin") }));
const store = vi.hoisted(() => ({
  load: vi.fn(),
  saveBatch: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("@/server/fundraiser/store", () => ({ getStore: () => store }));

import { extractTransactions } from "@/server/fundraiser/extract";
import { POST } from "@/app/api/fundraiser/admin/upload/route";

function sampleWorkbook() {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Statement summary"], ["Exported transactions"]]), "Summary");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["Transaction history"],
    ["Date", "Transaction details", "Account", "Amount"],
    ["21 Dec 2026\r\n4:05 PM", "Received from EXAMPLE ALPHA\r\nUPI txn ID: 100000000001\r\nNote: gift", "Example Bank - 0000", "₹1,234.05"],
    ["21 Dec 2026\r\n4:06 PM", "Paid to EXAMPLE SHOP\r\nUPI txn ID: 100000000002", "Example Bank - 0000", "₹25"],
    ["Date", "Transaction details", "Account", "Amount"],
    ["21 Dec 2026\r\n4:07 PM", "Self Transferred to, Example Bank - 0000\r\nUPI txn ID: 100000000003", "Example Bank - 0000", "₹300"],
    ["21 Dec 2026\r\n4:08 PM", "Recharge of example number\r\nUPI txn ID: 100000000004", "Example Bank - 0000", "₹99"],
    ["21 Dec 2026\r\n4:09 PM", "Received from EXAMPLE BETA\r\nUPI txn ID: 100000000005", "Example Bank - 0000", 10.5],
  ]), "Transactions");
  // Use synthetic values only. Never commit a real bank statement.
  return new File([XLSX.write(workbook, { type: "array", bookType: "xlsx" })], "Navi_Statement.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
function request(file: File) {
  const form = new FormData();
  form.set("file", file);
  return new NextRequest("http://localhost/api/fundraiser/admin/upload", { method: "POST", body: form });
}

describe("Navi XLSX imports", () => {
  it("reads multiline CRLF cells, a summary worksheet, repeated headers and numeric amounts", async () => {
    const { rows } = await extractTransactions(sampleWorkbook());
    expect(rows.map(r => r.direction)).toEqual(["credit", "debit", "self_transfer", "debit", "credit"]);
    expect(rows[0]).toMatchObject({ dateISO: "2026-12-21", time: "4:05 PM", amountPaise: 123405, senderName: "EXAMPLE ALPHA" });
    expect(rows[4]?.amountPaise).toBe(1050);
    expect(rows.filter(r => r.suggestion === "contribution")).toHaveLength(2);
  });

  it("saves only an unpublished review batch", async () => {
    store.load.mockResolvedValue({ settings: DEFAULT_SETTINGS, contributions: [], batches: [], audit: [], version: 1 });
    store.saveBatch.mockResolvedValue(undefined);
    store.audit.mockResolvedValue(undefined);
    const response = await POST(request(sampleWorkbook()));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.candidates).toBe(2);
    expect(result.batch.rows).toHaveLength(5);
    expect(store.saveBatch).toHaveBeenCalledWith(expect.objectContaining({ publishedFingerprints: [], reviewDecisions: {}, finalizedAt: null }));
  });

  it("identifies a missing Supabase migration after successfully reading the workbook", async () => {
    store.saveBatch.mockRejectedValueOnce({ code: "PGRST204", message: "Private database details" });
    const response = await POST(request(sampleWorkbook()));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error.code).toBe("database_unavailable");
    expect(body.error.message).toContain("20261223010000_review_and_recognition.sql");
    expect(body.error.message).not.toContain("Private database details");
  });

  it("distinguishes an unreadable file from database failure", async () => {
    const response = await POST(request(new File(["no transaction data"], "empty.csv")));
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("upload_unreadable");
  });

  it("reports permission errors and saved drafts without exposing raw errors", () => {
    const denied = statementDatabaseError({ code: "42501", message: "private data" }, "save");
    expect(denied.message).toContain("denied database access");
    expect(denied.message).not.toContain("private data");
    expect(statementDatabaseError({ code: "42501" }, "audit").message).toContain("draft was saved");
  });
});
