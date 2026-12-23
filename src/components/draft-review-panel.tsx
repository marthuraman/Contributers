"use client";

import { Search, Trash2, RotateCcw, Save, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { formatINR } from "@/lib/fundraiser/money";
import { canVerify, reviewSummary } from "@/lib/fundraiser/review";
import type { ImportBatch, ParsedTransaction, ReviewDecision } from "@/lib/fundraiser/types";

interface Props {
  batch: ImportBatch;
  decisions: Record<string, ReviewDecision>;
  discarded: string[];
  busy: boolean;
  onDecision: (fingerprint: string, decision: ReviewDecision) => void;
  onDiscarded: (fingerprints: string[]) => void;
  onDelete: (row: ParsedTransaction) => void;
  onSave: () => void;
  onPublish: () => void;
  onClose: () => void;
}

export function DraftReviewPanel({ batch, decisions, discarded, busy, onDecision, onDiscarded, onDelete, onSave, onPublish, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [showRemoved, setShowRemoved] = useState(false);
  const removed = new Set(discarded);
  const reviewable = batch.rows.filter((r) => Object.hasOwn(decisions, r.fingerprint));
  const summary = reviewSummary(batch, decisions, discarded);
  const active = reviewable.filter((r) => !removed.has(r.fingerprint));
  const stored = batch.rows.length - reviewable.length;
  const search = query.trim().toLowerCase();
  const visible = reviewable.filter((r) => removed.has(r.fingerprint) === showRemoved &&
    (!search || [decisions[r.fingerprint]?.senderName, r.dateISO, r.method, formatINR(r.amountPaise)].some((s) => s?.toLowerCase().includes(search))));
  const excluded = active.filter((r) => decisions[r.fingerprint]?.action === "exclude").map((r) => r.fingerprint);

  return (
    <section className="mt-8" aria-labelledby="review-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 id="review-title" className="text-xl font-bold">Review transactions</h2><p className="mt-1 break-words text-sm text-muted">{batch.filename} · {batch.rows.length} parsed rows{stored > 0 ? ` · ${stored} already in ledger` : ""}</p></div>
        <button type="button" disabled={busy} className="rounded-lg border border-line bg-field px-3 py-2 text-sm font-semibold" onClick={onClose}>Save &amp; close</button>
      </div>
      <div className="mt-4 rounded-xl bg-accent-soft p-4 text-accent">
        <p className="text-sm font-semibold">Ready to publish publicly</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{formatINR(summary.verifiedPaise)}</p>
        <p className="mt-1 text-sm">{summary.verifiedCount} verified gifts · {summary.privateCount} private ledger rows · {summary.removedCount} removed</p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" aria-pressed={!showRemoved} onClick={() => setShowRemoved(false)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${!showRemoved ? "bg-ink text-canvas" : "border border-line bg-field"}`}>To review ({active.length})</button>
        <button type="button" aria-pressed={showRemoved} onClick={() => setShowRemoved(true)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${showRemoved ? "bg-ink text-canvas" : "border border-line bg-field"}`}>Removed ({summary.removedCount})</button>
        {!showRemoved && excluded.length > 0 && <button type="button" disabled={busy} onClick={() => onDiscarded([...new Set([...discarded, ...excluded])])} className="rounded-lg border border-line bg-field px-3 py-2 text-sm font-semibold text-danger">Remove excluded ({excluded.length})</button>}
        {showRemoved && discarded.length > 0 && <button type="button" disabled={busy} onClick={() => onDiscarded([])} className="rounded-lg border border-line bg-field px-3 py-2 text-sm font-semibold text-accent">Restore all</button>}
      </div>
      <label className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-field px-3 py-2.5 text-muted">
        <Search size={18} aria-hidden /><span className="sr-only">Find transactions</span><input type="search" placeholder="Search name, amount or date" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-ink" />
      </label>
      <p className="mt-2 text-xs leading-relaxed text-muted">Remove unrelated transactions before publishing. Removed rows can be restored or deleted permanently in the Removed tab. Only verified incoming gifts are public; names require consent.</p>
      <div className="mt-4 grid gap-3">
        {visible.length === 0 && <div className="rounded-xl border border-line bg-field p-5 text-center text-sm text-muted">{showRemoved ? "No removed rows match." : "No remaining rows match."}</div>}
        {visible.map((row) => {
          const decision = decisions[row.fingerprint]!;
          return (
            <article key={row.fingerprint} className="min-w-0 rounded-xl border border-line bg-field p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted">{row.dateISO}{row.time ? ` · ${row.time}` : ""} · {row.method}</p>
                  <p className="mt-1 font-semibold break-words">{decision.senderName || "No sender name"}</p>
                </div>
                <strong className="max-w-[48%] shrink-0 break-words text-right text-lg font-bold tabular-nums">{formatINR(row.amountPaise)}</strong>
              </div>
              {/* A removed row is not editable until restored. */}
              {showRemoved ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-accent" onClick={() => onDiscarded(discarded.filter((f) => f !== row.fingerprint))}><RotateCcw size={16} aria-hidden /> Restore</button>
                  <button type="button" disabled={busy} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-danger" onClick={() => onDelete(row)}><Trash2 size={16} aria-hidden /> Delete permanently</button>
                </div>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
                  <label className="block text-xs font-semibold text-muted">Sender name
                    <input disabled={busy} maxLength={120} value={decision.senderName ?? ""} placeholder="No name extracted" onChange={(e) => onDecision(row.fingerprint, { ...decision, senderName: e.target.value || null, consent: false })} className="mt-1 block min-h-10 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink" />
                  </label>
                  <label className="block text-xs font-semibold text-muted">Decision
                    <select disabled={busy} value={decision.action} onChange={(e) => onDecision(row.fingerprint, { ...decision, action: e.target.value as ReviewDecision["action"] })} className="mt-1 block min-h-10 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-ink">
                      {canVerify(row) && <option value="verify">Verify publicly</option>}
                      <option value="pending">Hold privately</option><option value="exclude">Exclude privately</option><option value="refund">Refund record</option>
                    </select>
                  </label>
                  <button type="button" disabled={busy} onClick={() => onDiscarded([...discarded, row.fingerprint])} aria-label={`Remove transaction for ${decision.senderName || "unknown sender"} for ${formatINR(row.amountPaise)}`} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-danger"><Trash2 size={16} aria-hidden /> Remove</button>
                  {row.reviewReasons.length > 0 && <p className="text-xs text-danger sm:col-span-3">{row.reviewReasons.join(" ")}</p>}
                  <label className="flex items-center gap-2 text-sm sm:col-span-3">
                    <input type="checkbox" disabled={busy || decision.action !== "verify" || !decision.senderName?.trim()} checked={decision.consent && decision.action === "verify"} onChange={(e) => onDecision(row.fingerprint, { ...decision, consent: e.target.checked })} /> Contributor agreed to display full name
                  </label>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <div className="sticky bottom-0 mt-5 flex flex-wrap gap-2 rounded-xl border border-line bg-field p-3 shadow-sm">
        <button type="button" disabled={busy} onClick={onSave} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm font-semibold text-ink disabled:opacity-50"><Save size={17} aria-hidden /> Save draft</button>
        <button type="button" disabled={busy || reviewable.length === 0} onClick={onPublish} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-ink px-4 text-sm font-semibold text-canvas disabled:opacity-50"><CheckCircle2 size={17} aria-hidden /> {busy ? "Working…" : summary.verifiedCount ? `Publish ${summary.verifiedCount} gifts` : "Finalize review"}</button>
      </div>
    </section>
  );
}
