import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";
import type { Contribution, ContributionStatus } from "@/lib/fundraiser/types";

const bodySchema = z.object({
  batchId: z.string().min(1),
  decisions: z.array(z.object({
    fingerprint: z.string().min(1),
    action: z.enum(["verify", "pending", "exclude", "refund"]),
    consent: z.boolean().optional(),
    senderName: z.string().max(120).nullable().optional(),
  })).max(500),
});

export const POST = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");

  const store = getStore();
  const data = await store.load();
  const batch = data.batches.find((b) => b.id === parsed.data.batchId);
  if (!batch) throw new ApiError("invalid_request", { message: "That preview has expired. Upload the file again." });
  const byFingerprint = new Map(batch.rows.map((r) => [r.fingerprint, r]));
  const existing = new Map(data.contributions.map((c) => [c.id, c]));
  let added = 0; let duplicates = 0; const updated = 0;

  for (const decision of parsed.data.decisions) {
    const row = byFingerprint.get(decision.fingerprint);
    if (!row) continue;
    if (existing.has(decision.fingerprint)) {
      // Re-uploading an overlapping statement: never count it twice.
      duplicates += 1;
      continue;
    }
    const status: ContributionStatus =
      decision.action === "verify" ? "verified" : decision.action === "exclude" ? "excluded" :
      decision.action === "refund" ? "refund" : "pending";
    const now = new Date().toISOString();
    const contribution: Contribution = {
      ...row,
      id: row.fingerprint,
      status,
      consent: decision.consent ?? false,
      senderName: decision.senderName !== undefined ? decision.senderName : row.senderName,
      sourceFile: batch.filename,
      createdAt: now,
      updatedAt: now,
    };
    if (decision.senderName !== undefined && decision.senderName) {
      const { normalizeSenderKey } = await import("@/lib/fundraiser/parse");
      contribution.senderKey = normalizeSenderKey(decision.senderName);
    }
    data.contributions.unshift(contribution);
    batch.publishedFingerprints.push(row.fingerprint);
    added += 1;
  }
  // Anything in the batch the admin did not decide stays out of the ledger.
  data.settings.lastVerifiedAt = added ? new Date().toISOString() : data.settings.lastVerifiedAt;
  data.settings.updatedAt = new Date().toISOString();
  await store.save(data);
  await store.audit(actor, "batch.published",
    `${added} new contributions published, ${duplicates} duplicates skipped, ${updated} updated from ${batch.filename}`);
  return NextResponse.json({ ok: true, added, duplicates, updated });
});
