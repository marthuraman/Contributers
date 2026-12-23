import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { formatINR, parseAmountToPaise } from "@/lib/fundraiser/money";
import {
  buildTransaction, maskName, normalizeSenderKey, parseCsvStatement, parseDateTime, parseLooseText, publicDisplayName,
} from "@/lib/fundraiser/parse";
import { chartSeries, contributors, groupByDay, progress, repeatContributors, totals } from "@/lib/fundraiser/aggregate";
import type { Contribution } from "@/lib/fundraiser/types";

const fixture = readFileSync(new URL("../fixtures/navi-sample.csv", import.meta.url), "utf8");

describe("money", () => {
  it("parses paise exactly, including Indian grouping and decimals", () => {
    expect(parseAmountToPaise("₹1,444.05")).toBe(144405);
    expect(parseAmountToPaise("₹0.50")).toBe(50);
    expect(parseAmountToPaise("₹2,000")).toBe(200000);
    expect(parseAmountToPaise("₹8,300")).toBe(830000);
    expect(parseAmountToPaise("1.5")).toBe(150);
    expect(parseAmountToPaise("abc")).toBeNull();
    expect(formatINR(144405)).toBe("₹1,444.05");
    expect(formatINR(380900)).toBe("₹3,809.00");
  });

  it("parses Navi-style dates with embedded times", () => {
    expect(parseDateTime("20 Dec 2026\n4:08 PM")).toEqual({ dateISO: "2026-12-20", time: "4:08 PM" });
    expect(parseDateTime("2026-12-12")).toEqual({ dateISO: "2026-12-12", time: null });
    expect(parseDateTime("12/12/2026")).toEqual({ dateISO: "2026-12-12", time: null });
  });
});

describe("Navi statement parsing", () => {
  const rows = parseCsvStatement(fixture);
  it("keeps only credits as contribution candidates", () => {
    const candidates = rows.filter((r) => r.suggestion === "contribution");
    expect(candidates).toHaveLength(4);
    expect(rows.find((r) => r.amountPaise === 144405)?.direction).toBe("debit");
    expect(rows.find((r) => r.amountPaise === 30000)?.direction).toBe("self_transfer");
    expect(rows.find((r) => r.amountPaise === 200000)?.senderName).toBe("ANITA SHARMA");
  });

  it("never invents a name and flags business-like senders", () => {
    const missing = buildTransaction({
      dateRaw: "10 Dec 2026", details: "UPI txn ID: 123456789012\nNote: UPI", creditRaw: "₹500",
    });
    expect(missing?.senderName).toBeNull();
    expect(missing?.reviewReasons.join(" ")).toMatch(/No sender name/);
    const shop = buildTransaction({
      dateRaw: "15 Dec 2026", details: "Received from SANTOSH WATCH NALAND\nUPI txn ID: 131422271667", amountRaw: "₹2,000",
    });
    expect(shop?.reviewReasons.join(" ")).toMatch(/business/);
  });

  it("de-duplicates by transaction id, not by amount", () => {
    const a = buildTransaction({ dateRaw: "15 Dec 2026", details: "Received from X Y\nUPI txn ID: 111222333444", amountRaw: "₹10" });
    const b = buildTransaction({ dateRaw: "15 Dec 2026", details: "Received from X Y\nUPI txn ID: 111222333444", amountRaw: "₹10" });
    const c = buildTransaction({ dateRaw: "15 Dec 2026", details: "Received from X Y\nUPI txn ID: 111222333555", amountRaw: "₹10" });
    expect(a?.fingerprint).toBe(b?.fingerprint);
    expect(a?.fingerprint).not.toBe(c?.fingerprint);
  });

  it("masks names without consent and shows Anonymous when unknown", () => {
    expect(maskName("ANITA SHARMA")).toBe("A•••• S••••");
    expect(publicDisplayName({ senderName: null, consent: false })).toBe("Anonymous Contributor");
    expect(publicDisplayName({ senderName: "ANITA SHARMA", consent: true })).toBe("ANITA SHARMA");
  });

  it("parses loose PDF/OCR text", () => {
    const rows2 = parseLooseText("15 Dec 2026\nReceived from ANITA SHARMA\nUPI txn ID: 999\n₹2,000\n12 Dec 2026\nPaid to Cafe\n₹80");
    expect(rows2).toHaveLength(2);
    expect(rows2[0]?.senderName).toBe("ANITA SHARMA");
    expect(rows2[1]?.direction).toBe("debit");
  });
});

function asContribution(row: ReturnType<typeof parseCsvStatement>[number], status: Contribution["status"] = "verified"): Contribution {
  return { ...row, id: row.fingerprint, status, consent: false, sourceFile: "test.csv", createdAt: "", updatedAt: "" };
}

describe("ledger aggregation", () => {
  const all = parseCsvStatement(fixture).filter((r) => r.suggestion === "contribution").map((r) => asContribution(r));
  it("groups by day in integer paise and finds repeat contributors", () => {
    const days = groupByDay(all);
    expect(days[0]).toMatchObject({ dateISO: "2026-12-15", totalPaise: 200000, count: 1 });
    expect(totals(all)).toMatchObject({ totalPaise: 376900, count: 4, uniqueContributors: 3 });
    expect(repeatContributors(all)).toHaveLength(1);
    expect(repeatContributors(all)[0]?.displayName).toBe("R•••• P••••");
    expect(contributors(all).find((c) => c.senderKey === "RAMESH PATEL")?.count).toBe(2);
  });
  it("excluded rows never count", () => {
    const fifth = parseCsvStatement(fixture)[4]; if (!fifth) throw new Error("fixture row missing"); const mixed = [...all, asContribution(fifth, "excluded")];
    expect(totals(mixed).totalPaise).toBe(376900);
  });
  it("computes progress against the goal", () => {
    expect(progress({ goalPaise: 2_500_000 } as never, 380900).pct).toBeCloseTo(15.236);
  });
  it("normalizes keys so 'Ramesh  Patel' matches 'RAMESH PATEL'", () => {
    expect(normalizeSenderKey("Ramesh  Patel")).toBe(normalizeSenderKey("RAMESH PATEL"));
  });
});

describe("daily chart", () => {
  it("ends on the Indian calendar day, even before midnight UTC", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-22T20:00:00Z"));
      expect(chartSeries([], 2).map((point) => point.dateISO)).toEqual(["2026-12-22", "2026-12-23"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
