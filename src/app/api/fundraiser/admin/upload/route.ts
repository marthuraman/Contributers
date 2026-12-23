import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError } from "@/server/errors";
import { route } from "@/server/http";
import { currentAdmin } from "@/server/fundraiser/auth";
import { extractTransactions } from "@/server/fundraiser/extract";
import { getStore } from "@/server/fundraiser/store";

export const maxDuration = 60;

export const POST = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 10 * 1024 * 1024) {
    throw new ApiError("invalid_request", { message: "Choose a CSV, Excel or PDF statement under 10 MB." });
  }
  let rows;
  try {
    ({ rows } = await extractTransactions(file));
  } catch (error) {
    throw new ApiError("upload_unreadable", { detail: error instanceof Error ? error.message : undefined });
  }
  if (!rows.length) throw new ApiError("upload_unreadable");

  const store = getStore();
  const data = await store.load();
  const existing = new Set(data.contributions.map((c) => c.fingerprint));
  const batch = {
    id: randomUUID(),
    filename: file.name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80),
    importedAt: new Date().toISOString(),
    rows,
    publishedFingerprints: [],
  };
  data.batches.unshift(batch);
  data.batches = data.batches.slice(0, 20);
  await store.save(data);
  await store.audit(actor, "statement.uploaded", `${batch.rows.length} transactions parsed from ${batch.filename} (preview only — nothing published yet)`);

  return NextResponse.json({
    batch,
    alreadyKnown: rows.filter((r) => existing.has(r.fingerprint)).length,
    candidates: rows.filter((r) => r.suggestion === "contribution" && !existing.has(r.fingerprint)).length,
  });
});
