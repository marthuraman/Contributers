import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseCsvStatement } from "@/lib/fundraiser/parse";
import { initialReview, reviewSummary, canVerify } from "@/lib/fundraiser/review";
import { groupByDay, topPublicContributors } from "@/lib/fundraiser/aggregate";
import type { Contribution, ImportBatch } from "@/lib/fundraiser/types";
vi.mock("server-only", () => ({}));
import { validateReview } from "@/server/fundraiser/review";

const rows = parseCsvStatement(readFileSync(new URL("../fixtures/navi-sample.csv", import.meta.url), "utf8"));
function batch(): ImportBatch {
  return { id: "test", filename: "fixture", importedAt: "", rows, publishedFingerprints: [] };
}
function entries(b: ImportBatch) {
  return Object.entries(initialReview(b)).map(([fingerprint, decision]) => ({ fingerprint, ...decision }));
}

describe("private review drafts", () => {
  it("removing and restoring a middle transaction changes only the proposed total", () => {
    const b = batch();
    const d = initialReview(b);
    const removed = rows[1]!;
    expect(reviewSummary(b, d, []).verifiedPaise).toBe(376900);
    expect(reviewSummary(b, d, [removed.fingerprint])).toMatchObject({ verifiedPaise: 226900, verifiedCount: 3, removedCount: 1 });
    expect(reviewSummary(b, d, []).verifiedPaise).toBe(376900);
  });
  it("retains saved edits and ignores already published or known transactions", () => {
    const b = batch();
    b.reviewDecisions = { [rows[0]!.fingerprint]: { action: "pending", consent: false, senderName: "Corrected name" } };
    b.publishedFingerprints = [rows[1]!.fingerprint];
    const d = initialReview(b, new Set([rows[2]!.fingerprint]));
    expect(d[rows[0]!.fingerprint]?.action).toBe("pending");
    expect(d[rows[1]!.fingerprint]).toBeUndefined();
    expect(d[rows[2]!.fingerprint]).toBeUndefined();
  });
  it("accepts removed rows but rejects a fingerprint from another import", () => {
    const b = batch();
    const f = rows[0]!.fingerprint;
    expect(validateReview(b, { decisions: entries(b), discardedFingerprints: [f] }).discarded).toEqual([f]);
    expect(() => validateReview(b, { decisions: entries(b), discardedFingerprints: ["other"] })).toThrow();
  });
  it("blocks verifying a debit and prevents reopening finalized imports", () => {
    const b = batch();
    const debit = rows.find((r) => r.direction === "debit")!;
    expect(canVerify(debit)).toBe(false);
    expect(() => validateReview(b, { decisions: [{ fingerprint: debit.fingerprint, action: "verify", consent: false, senderName: debit.senderName }], discardedFingerprints: [] })).toThrow();
    b.finalizedAt = "2026-12-23T00:00:00Z";
    expect(() => validateReview(b, { decisions: entries(b), discardedFingerprints: [] })).toThrow();
  });
});

describe("public contributor recognition", () => {
  const gifts = rows.filter(canVerify).map((r): Contribution => ({ ...r, id: r.fingerprint, status: "verified", consent: true, sourceFile: "", createdAt: "", updatedAt: "" }));
  it("ranks verified gifts with masked names and never returns identity keys", () => {
    const all = gifts.map((c, i) => i === 0 ? { ...c, consent: false } : c);
    const leaders = topPublicContributors(all);
    expect(leaders[0]).toMatchObject({ displayName: "A•••• S••••", totalPaise: 200000, rank: 1 });
    expect(leaders.find((c) => c.displayName === "ANITA SHARMA")).toBeUndefined();
    expect(leaders.find((c) => c.displayName === "RAMESH PATEL")).toMatchObject({ count: 2, totalPaise: 26900 });
    expect(leaders.every((c) => !Object.hasOwn(c, "senderKey"))).toBe(true);
  });
  it("masks mixed-consent repeat gifts", () => {
    const all = gifts.map((c) => c.amountPaise === 7700 ? { ...c, consent: false } : c);
    expect(topPublicContributors(all).find((c) => c.displayName === "RAMESH PATEL")).toBeUndefined();
    expect(topPublicContributors(all).find((c) => c.displayName === "R•••• P••••")).toMatchObject({ count: 2, totalPaise: 26900 });
  });
  it("shows up to three actual verified donors per day even when no names have consent", () => {
    const all = gifts.map(c => ({ ...c, consent: false }));
    const days = groupByDay(all, true);
    expect(days.every(day => !!day.topContributors?.length && day.topContributors.length <= 3)).toBe(true);
    expect(days[0]?.topContributors?.[0]).toMatchObject({ displayName: "A•••• S••••", totalPaise: 200000 });
    expect(groupByDay(all)[0]?.topContributors).toBeUndefined();
    expect(topPublicContributors(all.map(c => ({ ...c, status: "excluded" })))).toEqual([]);
  });
});
