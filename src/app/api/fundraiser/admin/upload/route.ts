import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError } from "@/server/errors";
import { route } from "@/server/http";
import { currentAdmin } from "@/server/fundraiser/auth";
import { extractTransactions } from "@/server/fundraiser/extract";
import { parseLooseText } from "@/lib/fundraiser/parse";
import { getStore } from "@/server/fundraiser/store";
import { statementDatabaseError } from "@/server/fundraiser/import-errors";
import type { StoreData } from "@/lib/fundraiser/types";
import type { FundraiserStore } from "@/server/fundraiser/store";

export const maxDuration = 60;

export const POST = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");

  let form: FormData;
  try { form = await request.formData(); }
  catch { throw new ApiError("invalid_request", { message: "The upload did not arrive as a valid file. Choose the statement again and retry." }); }
  const file = form.get("file");
  const ocrText = form.get("ocrText");
  let filename: string;
  let rows;
  try {
    if (typeof ocrText === "string") {
      if (!ocrText.trim() || ocrText.length > 1_000_000) throw new ApiError("invalid_request");
      filename = String(form.get("filename") ?? "scanned-statement");
      rows = parseLooseText(ocrText);
    } else {
      if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) {
        throw new ApiError("invalid_request", { message: "Choose a CSV, Excel or PDF statement under 10 MB." });
      }
      filename = file.name;
      ({ rows } = await extractTransactions(file));
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("upload_unreadable");
  }
  rows = [...new Map(rows.map((row) => [row.fingerprint, row])).values()];
  if (!rows.length) throw new ApiError("upload_unreadable");
  if (rows.length > 10_000) throw new ApiError("invalid_request", { message: "Import up to 10,000 transactions per file. Split longer statements into smaller date ranges." });

  let store: FundraiserStore;
  let data: StoreData;
  try {
    store = getStore();
    data = await store.load();
  } catch (error) { throw statementDatabaseError(error, "load"); }
  const existing = new Set(data.contributions.map((c) => c.fingerprint));
  const batch = {
    id: randomUUID(),
    filename: filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80),
    importedAt: new Date().toISOString(),
    rows,
    publishedFingerprints: [],
    discardedFingerprints: [],
    reviewDecisions: {},
    finalizedAt: null,
  };
  try { await store.saveBatch(batch); }
  catch (error) { throw statementDatabaseError(error, "save"); }
  try { await store.audit(actor, "statement.uploaded", `${batch.rows.length} transactions parsed from ${batch.filename} (preview only — nothing published yet)`); }
  catch (error) { throw statementDatabaseError(error, "audit"); }

  return NextResponse.json({
    batch,
    alreadyKnown: rows.filter((r) => existing.has(r.fingerprint)).length,
    candidates: rows.filter((r) => r.suggestion === "contribution" && !existing.has(r.fingerprint)).length,
  });
});
