import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, parseJson, route } from "@/server/http";
import { ApiError } from "@/server/errors";
import { currentAdmin } from "@/server/fundraiser/auth";
import { getStore } from "@/server/fundraiser/store";
import { reviewSchema, validateReview } from "@/server/fundraiser/review";
import { normalizeSenderKey } from "@/lib/fundraiser/parse";
import type { Contribution, ContributionStatus } from "@/lib/fundraiser/types";

const bodySchema = reviewSchema.extend({ batchId: z.string().min(1) });

export const POST = route(async (request: NextRequest) => {
  const actor = await currentAdmin();
  if (!actor) throw new ApiError("admin_sign_in_required");
  const parsed = bodySchema.safeParse(parseJson(await request.text()));
  if (!parsed.success) throw new ApiError("invalid_request");
  const store = getStore();
  const data = await store.load();
  const batch = data.batches.find((b) => b.id === parsed.data.batchId);
  if (!batch) throw new ApiError("invalid_request", { message: "That preview has expired. Upload the file again." });
  const { decisions, discarded } = validateReview(batch, parsed.data);
  const removed = new Set(discarded);
  const existing = new Set(data.contributions.map((c) => c.id));
  const candidates: Contribution[] = [];
  let duplicates = 0;
  const now = new Date().toISOString();

  for (const row of batch.rows) {
    const decision = decisions[row.fingerprint];
    if (!decision || removed.has(row.fingerprint)) continue;
    if (existing.has(row.fingerprint)) { duplicates++; continue; }
    existing.add(row.fingerprint);
    const status: ContributionStatus = decision.action === "verify" ? "verified" :
      decision.action === "exclude" ? "excluded" : decision.action === "refund" ? "refund" : "pending";
    candidates.push({
      ...row, id: row.fingerprint, status,
      consent: decision.consent && status === "verified",
      senderName: decision.senderName,
      senderKey: decision.senderName ? normalizeSenderKey(decision.senderName) : null,
      sourceFile: batch.filename, createdAt: now, updatedAt: now,
    });
  }

  // Persist and validate the new draft columns before making anything public.
  batch.discardedFingerprints = discarded;
  batch.reviewDecisions = decisions;
  await store.saveBatch(batch);

  // Insert only new fingerprints: concurrent/overlapping imports must not overwrite old rows.
  const inserted = new Set(await store.insertContributions(candidates));
  const verifiedAdded = candidates.filter((c) => inserted.has(c.fingerprint) && c.status === "verified").length;
  duplicates += candidates.length - inserted.size;
  batch.publishedFingerprints = [...new Set([...batch.publishedFingerprints, ...inserted])];
  batch.discardedFingerprints = discarded;
  batch.reviewDecisions = decisions;
  batch.finalizedAt = now;
  await store.saveBatch(batch);
  if (verifiedAdded) await store.markVerified(now);
  await store.audit(actor, "batch.published",
    `${verifiedAdded} verified public contributions; ${inserted.size - verifiedAdded} private ledger rows; ${duplicates} duplicates skipped; ${discarded.length} removed from ${batch.filename}.`);
  return json({ ok: true, added: inserted.size, verifiedAdded, duplicates, removed: discarded.length, updated: 0 });
});
