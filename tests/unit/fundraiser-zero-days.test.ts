import { describe, expect, it, vi } from "vitest";
import { collectionDateRange, isCalendarDate } from "@/lib/fundraiser/zero-days";
import { chartSeries, groupByDay, topPublicContributors, totals } from "@/lib/fundraiser/aggregate";
import { buildTransaction } from "@/lib/fundraiser/parse";
import type { Contribution } from "@/lib/fundraiser/types";

const row = buildTransaction({ dateRaw: "23 Dec 2026", details: "Received from Example Person\nUPI txn ID: 100000000001", amountRaw: "100" })!;
const gift: Contribution = { ...row, id: row.fingerprint, status: "verified", consent: false, sourceFile: "fixture.xlsx", createdAt: "", updatedAt: "" };

describe("zero-collection calendar dates", () => {
  it("accepts a single day and inclusive consecutive dates", () => {
    expect(collectionDateRange("2026-12-21", "2026-12-23", "2026-12-23")).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(collectionDateRange("2026-12-23", "2026-12-23", "2026-12-23")).toEqual(["2026-12-23"]);
  });
  it("rejects invalid, future, reversed and oversized dates", () => {
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(collectionDateRange("2026-12-24", "2026-12-24", "2026-12-23")).toBeNull();
    expect(collectionDateRange("2026-12-24", "2026-12-23", "2026-12-25")).toBeNull();
    expect(collectionDateRange("2020-01-01", "2026-12-23", "2026-12-23")).toBeNull();
  });
  it("includes day 1 and 2 as zero, followed by day 3 with a real gift", () => {
    const days = groupByDay([gift], true, ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-21"]);
    expect(days.map(d => [d.dateISO, d.dayNumber, d.totalPaise, d.count, !!d.zeroCollection])).toEqual([
      ["2026-12-23", 3, 10000, 1, false], ["2026-12-22", 2, 0, 0, true], ["2026-12-21", 1, 0, 0, true],
    ]);
    expect(days[1]?.topContributors).toEqual([]);
    expect(totals([gift])).toMatchObject({ count: 1, totalPaise: 10000, uniqueContributors: 1 });
    expect(topPublicContributors([gift])).toHaveLength(1);
  });
  it("does not assume missing dates are zero and preserves the real calendar day number", () => {
    const days = groupByDay([gift], false, ["2026-12-20"]);
    expect(days.map(d => d.dayNumber)).toEqual([4, 1]);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-23T09:00:00Z"));
      expect(chartSeries([gift], 4, ["2026-12-20"])).toEqual([
        { dateISO: "2026-12-20", totalPaise: 0, recorded: true },
        { dateISO: "2026-12-21", totalPaise: 0, recorded: false },
        { dateISO: "2026-12-22", totalPaise: 0, recorded: false },
        { dateISO: "2026-12-23", totalPaise: 10000, recorded: true },
      ]);
    } finally { vi.useRealTimers(); }
  });
});
