import { randomUUID } from "node:crypto";
import type { StoreData } from "@/lib/fundraiser/types";
import { ApiError } from "@/server/errors";

export type DeletionRequest = { kind: "transaction"; id: string } | { kind: "statement"; id: string; removeLinked: boolean };
export interface DeletionResult {
  found: boolean;
  transactionsDeleted: number;
  verifiedDeleted: number;
  statementsDeleted: number;
}

/** Local equivalent of the production deletion transaction. The caller persists this once. */
export function applyDeletion(data: StoreData, request: DeletionRequest, actor: string, now = new Date().toISOString()): DeletionResult {
  const batch = request.kind === "statement" ? data.batches.find((b) => b.id === request.id) : undefined;
  const found = request.kind === "statement" ? Boolean(batch) : (data.contributions.some((c) => c.fingerprint === request.id) || data.batches.some((b) => b.rows.some((r) => r.fingerprint === request.id)));
  if (!found) return { found: false, transactionsDeleted: 0, verifiedDeleted: 0, statementsDeleted: 0 };
  // Only remove ledger rows actually created by this import, never rows merely present
  // in an overlapping statement. A single ledger deletion removes its copies in all drafts.
  const fingerprints = new Set(request.kind === "transaction" ? [request.id] : request.removeLinked ? batch!.publishedFingerprints : []);
  const deleted = data.contributions.filter((c) => fingerprints.has(c.fingerprint));
  const verifiedDeleted = deleted.filter((c) => c.status === "verified" && c.direction === "credit" && !c.isRefund).length;
  data.contributions = data.contributions.filter((c) => !fingerprints.has(c.fingerprint));
  data.batches = data.batches.filter((b) => b !== batch).map((b) => ({
    ...b,
    rows: b.rows.filter((r) => !fingerprints.has(r.fingerprint)),
    publishedFingerprints: b.publishedFingerprints.filter((f) => !fingerprints.has(f)),
    discardedFingerprints: b.discardedFingerprints?.filter((f) => !fingerprints.has(f)),
    reviewDecisions: Object.fromEntries(Object.entries(b.reviewDecisions ?? {}).filter(([f]) => !fingerprints.has(f))),
  }));
  // Historical name-change entries may contain a sender's private name.
  data.audit = data.audit.filter((a) => !a.fingerprint || !fingerprints.has(a.fingerprint));
  if (verifiedDeleted) data.settings.lastVerifiedAt = now;
  data.audit.unshift({ id: randomUUID(), at: now, actor, action: request.kind + ".deleted", detail: `${deleted.length} ledger transactions removed; ${verifiedDeleted} verified gifts removed.` });
  return { found: true, transactionsDeleted: deleted.length, verifiedDeleted, statementsDeleted: batch ? 1 : 0 };
}

export function deletionError(error: unknown): ApiError {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  if (code === "PGRST202" || code === "42883" || code === "PGRST204" || code === "42703") {
    return new ApiError("database_unavailable", { message: "Deletion requires the new Supabase migration: 20261223020000_admin_deletion.sql. Run it in SQL Editor, then retry." });
  }
  return new ApiError("database_unavailable", { message: "Could not delete from the database. Check your connection and try again." });
}
