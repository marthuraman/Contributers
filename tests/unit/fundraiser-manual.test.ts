import { describe, expect, it } from "vitest";
import { buildManualContribution } from "@/lib/fundraiser/manual";

const NOW = new Date("2026-12-23T10:00:00.000Z");
const TODAY = "2026-12-23";
const base = { senderName: "Priya Sharma", amountRupees: "1500", dateISO: "2026-12-23" };

describe("manual contribution entry", () => {
  it("builds a verified, consented gift with a normalized identity key", () => {
    const result = buildManualContribution(
      { ...base, amountRupees: "1,500.50", time: "4:08 PM", method: "UPI", status: "verified", consent: true },
      "manual-test-1", NOW, TODAY,
    );
    expect(result).toMatchObject({
      contribution: {
        id: "manual-test-1",
        fingerprint: "manual-test-1",
        dateISO: "2026-12-23",
        time: "4:08 PM",
        amountPaise: 150050,
        direction: "credit",
        method: "UPI",
        senderName: "Priya Sharma",
        senderKey: "PRIYA SHARMA",
        isRefund: false,
        suggestion: "contribution",
        status: "verified",
        consent: true,
        sourceFile: "Manual entry",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
    });
  });

  it("defaults to pending, UPI, private and no time", () => {
    const result = buildManualContribution(base, "manual-test-2", NOW, TODAY);
    expect(result).toMatchObject({
      contribution: { status: "pending", method: "UPI", consent: false, time: null, amountPaise: 150000 },
    });
  });

  it("rejects a missing or one-letter name", () => {
    expect(buildManualContribution({ ...base, senderName: "  " }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, senderName: "A" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, senderName: "x".repeat(121) }, "m", NOW, TODAY)).toHaveProperty("error");
  });

  it("rejects zero, negative and non-numeric amounts", () => {
    expect(buildManualContribution({ ...base, amountRupees: "0" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, amountRupees: "-50" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, amountRupees: "abc" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, amountRupees: "99999999999" }, "m", NOW, TODAY)).toHaveProperty("error");
  });

  it("rejects invalid and future dates but allows today", () => {
    expect(buildManualContribution({ ...base, dateISO: "2026-02-30" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, dateISO: "2026-12-24" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution(base, "m", NOW, TODAY)).toHaveProperty("contribution");
  });

  it("rejects a malformed time", () => {
    expect(buildManualContribution({ ...base, time: "noon" }, "m", NOW, TODAY)).toHaveProperty("error");
    expect(buildManualContribution({ ...base, time: "16:08" }, "m", NOW, TODAY)).toHaveProperty("contribution");
  });
});
