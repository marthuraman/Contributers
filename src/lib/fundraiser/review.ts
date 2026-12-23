import type { ImportBatch, ParsedTransaction, ReviewDecision } from "./types";

export function canVerify(row: ParsedTransaction) {
  return row.direction === "credit" && !row.isRefund;
}

export function initialDecision(row: ParsedTransaction): ReviewDecision {
  return {
    action: row.suggestion === "contribution" && canVerify(row) ? "verify" : row.suggestion === "refund" ? "refund" : "exclude",
    consent: false,
    senderName: row.senderName,
  };
}

export function initialReview(batch: ImportBatch, known: Set<string> = new Set()) {
  return Object.fromEntries(
    batch.rows.filter((row) => !known.has(row.fingerprint) && !batch.publishedFingerprints.includes(row.fingerprint))
      .map((row) => [row.fingerprint, batch.reviewDecisions?.[row.fingerprint] ?? initialDecision(row)]),
  );
}

export function reviewSummary(batch: ImportBatch, decisions: Record<string, ReviewDecision>, discarded: string[]) {
  const removed = new Set(discarded);
  let verifiedCount = 0, verifiedPaise = 0, privateCount = 0, removedCount = 0;
  for (const row of batch.rows) {
    if (removed.has(row.fingerprint)) { removedCount++; continue; }
    const decision = decisions[row.fingerprint];
    if (!decision) continue;
    if (decision.action === "verify" && canVerify(row)) {
      verifiedCount++; verifiedPaise += row.amountPaise;
    } else {
      privateCount++;
    }
  }
  return { verifiedCount, verifiedPaise, privateCount, removedCount };
}
