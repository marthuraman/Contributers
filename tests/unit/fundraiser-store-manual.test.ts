import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rm } from "node:fs/promises";
import path from "node:path";

vi.mock("server-only", () => ({}));

import { buildManualContribution } from "@/lib/fundraiser/manual";
import { getStore } from "@/server/fundraiser/store";

const STORE_FILE = path.join(process.cwd(), "data", "fundraiser-store.json");
const NOW = new Date("2026-12-23T10:00:00.000Z");

async function cleanup() {
  await rm(STORE_FILE, { force: true });
}

function manual(id: string, name: string, amount: string) {
  const result = buildManualContribution(
    { senderName: name, amountRupees: amount, dateISO: "2026-12-23", status: "verified" },
    id, NOW, "2026-12-23",
  );
  if ("error" in result) throw new Error(result.error);
  return result.contribution;
}

describe("manual contributions in the local store", () => {
  beforeEach(async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("VERCEL", "");
    await cleanup();
  });
  afterEach(async () => {
    await cleanup();
    vi.unstubAllEnvs();
  });

  it("adds a single contribution without any statement import", async () => {
    const store = getStore();
    expect(store.mode).toBe("local");
    await store.addContribution(manual("manual-1", "Priya Sharma", "1500"));
    const data = await store.load();
    expect(data.contributions).toHaveLength(1);
    expect(data.contributions[0]).toMatchObject({
      id: "manual-1", senderName: "Priya Sharma", amountPaise: 150000,
      status: "verified", sourceFile: "Manual entry",
    });
  });

  it("rejects a duplicate fingerprint", async () => {
    const store = getStore();
    await store.addContribution(manual("manual-1", "Priya Sharma", "1500"));
    await expect(store.addContribution(manual("manual-1", "Priya Sharma", "1500"))).rejects.toThrow();
    expect((await store.load()).contributions).toHaveLength(1);
  });

  it("shows and hides every name at once", async () => {
    const store = getStore();
    await store.addContribution(manual("manual-1", "Priya Sharma", "1500"));
    await store.addContribution(manual("manual-2", "Rahul Verma", "2000"));

    expect(await store.setAllConsent(true)).toEqual({ updated: 2 });
    expect((await store.load()).contributions.every((c) => c.consent)).toBe(true);
    // Already shown — a second call changes nothing.
    expect(await store.setAllConsent(true)).toEqual({ updated: 0 });

    expect(await store.setAllConsent(false)).toEqual({ updated: 2 });
    expect((await store.load()).contributions.every((c) => !c.consent)).toBe(true);
  });
});
