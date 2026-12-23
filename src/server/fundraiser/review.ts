import "server-only";
import { z } from "zod";
import { ApiError } from "@/server/errors";
import { canVerify } from "@/lib/fundraiser/review";
import type { ImportBatch, ReviewDecision } from "@/lib/fundraiser/types";

export const reviewSchema = z.object({
  decisions: z.array(z.object({
    fingerprint: z.string().min(1).max(128),
    action: z.enum(["verify", "pending", "exclude", "refund"]),
    consent: z.boolean(),
    senderName: z.string().trim().max(120).nullable(),
  })).max(10_000),
  discardedFingerprints: z.array(z.string().min(1).max(128)).max(10_000).default([]),
});

export function validateReview(batch: ImportBatch, input: z.infer<typeof reviewSchema>) {
  if (batch.finalizedAt) throw new ApiError("invalid_request", { message: "This import has already been finalized. Open a new import." });
  const rows = new Map(batch.rows.map((r) => [r.fingerprint, r]));
  const discarded = new Set(input.discardedFingerprints);
  const decisions: Record<string, ReviewDecision> = Object.create(null);
  for (const fingerprint of discarded) {
    if (!rows.has(fingerprint) || batch.publishedFingerprints.includes(fingerprint)) {
      throw new ApiError("invalid_request", { message: "Only unpublished rows from this import can be removed." });
    }
  }
  for (const entry of input.decisions) {
    const row = rows.get(entry.fingerprint);
    if (!row || Object.hasOwn(decisions, entry.fingerprint)) throw new ApiError("invalid_request");
    if (!discarded.has(entry.fingerprint) && entry.action === "verify" && !canVerify(row)) {
      throw new ApiError("invalid_request", { message: "Only incoming, non-refund transactions can become verified contributions." });
    }
    decisions[entry.fingerprint] = { action: entry.action, senderName: entry.senderName || null, consent: !!entry.senderName && entry.consent };
  }
  return { decisions, discarded: [...discarded] };
}
