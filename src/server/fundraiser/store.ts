import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SETTINGS, RECOGNITION_THEMES, type Contribution, type FundraiserSettings, type ImportBatch, type StoreData, type RecognitionTheme } from "@/lib/fundraiser/types";

/**
 * Persistence. When SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set, every
 * change is pushed to Supabase (the production path). Without them, the same
 * interface runs against a local JSON file so the app is usable and testable
 * offline — the UI says which mode it is in, and nothing is silently lost.
 * The raw bank statement is never stored: only parsed, sanitized rows.
 */

export type StorageMode = "supabase" | "local";

export function storageMode(): StorageMode {
  if (process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return "supabase";
  // Never silently substitute an empty local ledger for a misconfigured deployment.
  if (process.env.VERCEL === "1" || process.env.SUPABASE_URL || process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase storage requires both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  return "local";
}

export interface FundraiserStore {
  readonly mode: StorageMode;
  load(): Promise<StoreData>;
  saveSettings(settings: FundraiserSettings): Promise<FundraiserSettings>;
  saveBatch(batch: ImportBatch): Promise<void>;
  insertContributions(contributions: Contribution[]): Promise<string[]>;
  updateContribution(contribution: Contribution): Promise<void>;
  markVerified(at: string): Promise<void>;
  audit(actor: string, action: string, detail: string, fingerprint?: string): Promise<void>;
}

let cachedSupabase: SupabaseClient | null = null;
export function supabaseAdmin(): SupabaseClient | null {
  if (storageMode() !== "supabase") return null;
  if (!cachedSupabase) {
    cachedSupabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
    });
  }
  return cachedSupabase;
}

function emptyData(): StoreData {
  return { version: 1, settings: { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() }, contributions: [], batches: [], audit: [] };
}

const LOCAL_FILE = path.join(process.cwd(), "data", "fundraiser-store.json");

class LocalStore implements FundraiserStore {
  readonly mode: StorageMode = "local";
  async load(): Promise<StoreData> {
    try {
      const parsed = JSON.parse(await readFile(LOCAL_FILE, "utf8")) as StoreData;
      return parsed.version === 1 ? { ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } } : emptyData();
    } catch {
      return emptyData();
    }
  }
  async save(data: StoreData): Promise<void> {
    await mkdir(path.dirname(LOCAL_FILE), { recursive: true });
    const tmp = `${LOCAL_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await rename(tmp, LOCAL_FILE);
  }
  async saveSettings(settings: FundraiserSettings) {
    const data = await this.load();
    data.settings = { ...settings, lastVerifiedAt: data.settings.lastVerifiedAt };
    await this.save(data);
    return data.settings;
  }
  async saveBatch(batch: ImportBatch) {
    const data = await this.load();
    data.batches = [batch, ...data.batches.filter((b) => b.id !== batch.id)].sort((a, b) => b.importedAt.localeCompare(a.importedAt)).slice(0, 20);
    await this.save(data);
  }
  async insertContributions(contributions: Contribution[]) {
    const data = await this.load();
    const existing = new Set(data.contributions.map((c) => c.fingerprint));
    const added = contributions.filter((c) => {
      if (existing.has(c.fingerprint)) return false;
      existing.add(c.fingerprint);
      return true;
    });
    data.contributions.unshift(...added);
    await this.save(data);
    return added.map((c) => c.fingerprint);
  }
  async updateContribution(contribution: Contribution) {
    const data = await this.load();
    data.contributions = data.contributions.map((c) => c.id === contribution.id ? contribution : c);
    await this.save(data);
  }
  async markVerified(at: string) {
    const data = await this.load();
    data.settings.lastVerifiedAt = at;
    await this.save(data);
  }
  async audit(actor: string, action: string, detail: string, fingerprint?: string): Promise<void> {
    const data = await this.load();
    data.audit.unshift({ id: randomUUID(), at: new Date().toISOString(), actor, action, detail, fingerprint });
    data.audit = data.audit.slice(0, 500);
    await this.save(data);
  }
}

function rowToContribution(row: Record<string, unknown>): Contribution {
  return {
    id: String(row.fingerprint),
    fingerprint: String(row.fingerprint),
    dateISO: String(row.date_iso),
    time: (row.time as string | null) ?? null,
    amountPaise: Number(row.amount_paise),
    direction: row.direction as Contribution["direction"],
    method: row.method as Contribution["method"],
    senderName: (row.sender_name as string | null) ?? null,
    senderKey: (row.sender_key as string | null) ?? null,
    accountLast4: null,
    narrationSummary: (row.narration_summary as string | null) ?? null,
    isRefund: Boolean(row.is_refund),
    reviewReasons: Array.isArray(row.review_reasons) ? (row.review_reasons as string[]) : [],
    suggestion: row.suggestion as Contribution["suggestion"],
    status: row.status as Contribution["status"],
    consent: Boolean(row.consent),
    sourceFile: String(row.source_file ?? ""),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function contributionToRow(c: Contribution) {
  return {
    fingerprint: c.fingerprint,
    date_iso: c.dateISO,
    time: c.time,
    amount_paise: c.amountPaise,
    direction: c.direction,
    method: c.method,
    sender_name: c.senderName,
    sender_key: c.senderKey,
    narration_summary: c.narrationSummary,
    is_refund: c.isRefund,
    review_reasons: c.reviewReasons,
    suggestion: c.suggestion,
    status: c.status,
    consent: c.consent,
    source_file: c.sourceFile,
    updated_at: c.updatedAt,
  };
}

class SupabaseStore implements FundraiserStore {
  readonly mode: StorageMode = "supabase";
  private client(): SupabaseClient {
    const client = supabaseAdmin();
    if (!client) throw new Error("Supabase is not configured.");
    return client;
  }
  private settingsFromRow(row: Record<string, unknown>): FundraiserSettings {
    return {
      title: String(row.title ?? DEFAULT_SETTINGS.title),
      subtitle: String(row.subtitle ?? DEFAULT_SETTINGS.subtitle),
      goalPaise: Number(row.goal_paise ?? DEFAULT_SETTINGS.goalPaise),
      showTopContributors: typeof row.show_top_contributors === "boolean" ? row.show_top_contributors : true,
      recognitionTheme: RECOGNITION_THEMES.includes(row.recognition_theme as RecognitionTheme) ? row.recognition_theme as RecognitionTheme : "gold",
      lastVerifiedAt: (row.last_verified_at as string | null) ?? null,
      updatedAt: String(row.updated_at ?? new Date().toISOString()),
    };
  }
  async load(): Promise<StoreData> {
    const client = this.client();
    const [settingsResult, auditResult, batchResult] = await Promise.all([
      client.from("fundraiser_settings").select("*").eq("id", "default").single(),
      client.from("fundraiser_audit").select("*").order("at", { ascending: false }).limit(200),
      client.from("import_batches").select("*").order("imported_at", { ascending: false }).limit(20),
    ]);
    // A failed query is not an empty database. Never render the default goal on error.
    if (settingsResult.error) throw settingsResult.error;
    if (auditResult.error) throw auditResult.error;
    if (batchResult.error) throw batchResult.error;
    const contributions: Contribution[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data: rows, error } = await client.from("contributions").select("*")
        .order("date_iso", { ascending: false }).order("fingerprint").range(offset, offset + pageSize - 1);
      if (error) throw error;
      contributions.push(...(rows ?? []).map((row) => rowToContribution(row as Record<string, unknown>)));
      if (!rows || rows.length < pageSize) break;
    }
    return {
      version: 1,
      settings: this.settingsFromRow(settingsResult.data),
      contributions,
      audit: (auditResult.data ?? []).map((r) => ({
        id: String(r.id), at: String(r.at), actor: String(r.actor), action: String(r.action),
        detail: String(r.detail), fingerprint: (r.fingerprint as string | null) ?? undefined,
      })),
      batches: (batchResult.data ?? []).map((b) => ({
        id: String(b.id), filename: String(b.filename), importedAt: String(b.imported_at),
        rows: (b.rows as ImportBatch["rows"]) ?? [], publishedFingerprints: (b.published_fingerprints as string[]) ?? [],
        discardedFingerprints: (b.discarded_fingerprints as string[]) ?? [],
        reviewDecisions: (b.review_decisions as ImportBatch["reviewDecisions"]) ?? {},
        finalizedAt: (b.finalized_at as string | null) ?? null,
      })),
    };
  }
  async saveSettings(settings: FundraiserSettings): Promise<FundraiserSettings> {
    // Update configuration only; publishing or importing must never overwrite it.
    const { data, error } = await this.client().from("fundraiser_settings").update({
      title: settings.title, subtitle: settings.subtitle, goal_paise: settings.goalPaise,
      show_top_contributors: settings.showTopContributors, recognition_theme: settings.recognitionTheme,
      updated_at: settings.updatedAt,
    }).eq("id", "default").select("*").single();
    if (error) throw error;
    return this.settingsFromRow(data);
  }
  async saveBatch(batch: ImportBatch): Promise<void> {
    const { error } = await this.client().from("import_batches").upsert({
      id: batch.id, filename: batch.filename, imported_at: batch.importedAt,
      rows: batch.rows, published_fingerprints: batch.publishedFingerprints,
      discarded_fingerprints: batch.discardedFingerprints ?? [],
      review_decisions: batch.reviewDecisions ?? {},
      finalized_at: batch.finalizedAt ?? null,
    });
    if (error) throw error;
  }
  async insertContributions(contributions: Contribution[]): Promise<string[]> {
    if (!contributions.length) return [];
    const inserted: string[] = [];
    for (let i = 0; i < contributions.length; i += 250) {
      const { data, error } = await this.client().from("contributions")
        .upsert(contributions.slice(i, i + 250).map(contributionToRow), { onConflict: "fingerprint", ignoreDuplicates: true })
        .select("fingerprint");
      if (error) throw error;
      inserted.push(...(data ?? []).map((row) => String(row.fingerprint)));
    }
    return inserted;
  }
  async updateContribution(contribution: Contribution): Promise<void> {
    const { error } = await this.client().from("contributions").update(contributionToRow(contribution))
      .eq("fingerprint", contribution.fingerprint);
    if (error) throw error;
  }
  async markVerified(at: string): Promise<void> {
    const { error } = await this.client().from("fundraiser_settings")
      .update({ last_verified_at: at }).eq("id", "default");
    if (error) throw error;
  }
  async audit(actor: string, action: string, detail: string, fingerprint?: string): Promise<void> {
    const client = this.client();
    const { error } = await client.from("fundraiser_audit").insert({ actor, action, detail, fingerprint: fingerprint ?? null });
    if (error) throw error;
  }
}

export function getStore(): FundraiserStore {
  return storageMode() === "supabase" ? new SupabaseStore() : new LocalStore();
}
