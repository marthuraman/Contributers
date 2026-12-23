import { describe, expect, it, vi } from "vitest";
import { applyDeletion } from "@/server/fundraiser/deletion";
import { DEFAULT_SETTINGS, type Contribution, type ImportBatch, type StoreData } from "@/lib/fundraiser/types";
import { groupByDay, topPublicContributors, totals } from "@/lib/fundraiser/aggregate";
import { buildTransaction } from "@/lib/fundraiser/parse";
vi.mock("server-only", () => ({}));

function fixture() {
  const a = buildTransaction({ dateRaw: "20 Dec 2026", details: "Received from Example Person\nUPI txn ID: 100000000001", amountRaw: "100" })!;
  const b = buildTransaction({ dateRaw: "21 Dec 2026", details: "Received from Other Person\nUPI txn ID: 100000000002", amountRaw: "200" })!;
  const c = buildTransaction({ dateRaw: "21 Dec 2026", details: "Paid to Shop\nUPI txn ID: 100000000003", amountRaw: "50" })!;
  const asContribution = (r: typeof a, status: Contribution["status"]): Contribution => ({ ...r, status, consent: false, id: r.fingerprint, sourceFile: "fixture.xlsx", createdAt: "", updatedAt: "" });
  const batch = (id: string, rows: typeof a[], publishedFingerprints: string[]): ImportBatch => ({ id, filename: id + ".xlsx", importedAt: "", rows, publishedFingerprints, discardedFingerprints: [c.fingerprint], reviewDecisions: { [a.fingerprint]: { action: "verify", consent: false, senderName: "Example Person" } } });
  const data: StoreData = { version: 1, settings: { ...DEFAULT_SETTINGS, goalPaise: 3000000 }, contributions: [asContribution(a, "verified"), asContribution(b, "verified"), asContribution(c, "excluded")], batches: [batch("first", [a, c], [a.fingerprint, c.fingerprint]), batch("overlap", [a,b,c], [b.fingerprint]), batch("draft", [a,b], [])], audit: [{ id: "old", at: "", actor: "admin", action: "contribution.updated", detail: "Private name", fingerprint: a.fingerprint }] };
  return { data, a, b, c };
}

describe("admin deletion", () => {
  it("removes one ledger row, all its preview copies and private audit details", () => {
    const { data, a } = fixture();
    expect(applyDeletion(data, { kind: "transaction", id: a.fingerprint }, "admin")).toMatchObject({ found: true, transactionsDeleted: 1, verifiedDeleted: 1 });
    expect(data.batches.every(b => !b.rows.some(r => r.fingerprint === a.fingerprint) && !b.publishedFingerprints.includes(a.fingerprint) && !b.reviewDecisions?.[a.fingerprint])).toBe(true);
    expect(data.audit.some(a => a.detail === "Private name")).toBe(false);
    expect(totals(data.contributions).totalPaise).toBe(20000);
    expect(topPublicContributors(data.contributions)).toHaveLength(1);
    expect(groupByDay(data.contributions, true)).toHaveLength(1);
    expect(data.settings.goalPaise).toBe(3000000);
  });
  it("deletes statement and only transactions it originally inserted, not overlap", () => {
    const { data, b } = fixture();
    expect(applyDeletion(data, { kind: "statement", id: "first", removeLinked: true }, "admin")).toMatchObject({ statementsDeleted: 1, transactionsDeleted: 2, verifiedDeleted: 1 });
    expect(data.batches.map(b => b.id)).toEqual(["overlap", "draft"]);
    expect(data.contributions.map(c => c.fingerprint)).toEqual([b.fingerprint]);
  });
  it("can delete only a statement while retaining the ledger", () => {
    const { data } = fixture();
    expect(applyDeletion(data, { kind: "statement", id: "first", removeLinked: false }, "admin")).toMatchObject({ statementsDeleted: 1, transactionsDeleted: 0 });
    expect(data.contributions).toHaveLength(3);
    expect(totals(data.contributions).totalPaise).toBe(30000);
  });
  it("can permanently delete a row present only in an unpublished statement", () => {
    const { data, a } = fixture();
    data.contributions = data.contributions.filter(c => c.fingerprint !== a.fingerprint);
    expect(applyDeletion(data, { kind: "transaction", id: a.fingerprint }, "admin")).toMatchObject({ found: true, transactionsDeleted: 0 });
    expect(data.batches.every(b => !b.rows.some(r => r.fingerprint === a.fingerprint))).toBe(true);
  });
  it("rejects missing IDs without mutating data", () => {
    const { data } = fixture();
    const before = JSON.stringify(data);
    expect(applyDeletion(data, { kind: "transaction", id: "unknown" }, "admin").found).toBe(false);
    expect(JSON.stringify(data)).toBe(before);
  });
});
