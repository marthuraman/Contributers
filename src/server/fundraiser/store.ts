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

import { applyDeletion, type DeletionRequest, type DeletionResult } from "./deletion";
import { ApiError } from "@/server/errors";
import { type ZeroDayResult } from "@/lib/fundraiser/zero-days";
import { verifiedContributions } from "@/lib/fundraiser/aggregate";

export type StorageMode = "supabase" | "local";

export function storageMode(): StorageMode {
  if (process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return "supabase";
  // Never silently substitute an empty local ledger for a misconfigured deployment.
  if (process.env.VERCEL === "1" || process.env.SUPABASE_URL || process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase storage requires both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  return "local";
}

export interface ReviewWriteResult { ok: boolean; added: number; verifiedAdded: number; duplicates: number; removed: number; updated: number; }
const reviewChanged = () => new ApiError("invalid_request", { message: "This import changed or was deleted. Reload the dashboard and open the latest draft." });

export interface FundraiserStore {
  readonly mode: StorageMode;
  load(publicOnly?: boolean): Promise<StoreData>;
  changeZeroDays(dates: string[], remove: boolean, actor: string): Promise<ZeroDayResult>;
  saveSettings(settings: FundraiserSettings): Promise<FundraiserSettings>;
  saveBatch(batch: ImportBatch): Promise<void>;
  writeReview(batch: ImportBatch, candidates: Contribution[], actor: string, publish: boolean, duplicates?: number): Promise<ReviewWriteResult>;
  deleteRecords(request: DeletionRequest, actor: string): Promise<DeletionResult>;
  addContribution(contribution: Contribution): Promise<void>;
  setAllConsent(consent: boolean): Promise<{ updated: number }>;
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
  return { version: 1, settings: { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() }, contributions: [], batches: [], audit: [], zeroDays: [] };
}

const LOCAL_FILE = path.join(process.cwd(), "data", "fundraiser-store.json");

class LocalStore implements FundraiserStore {
  readonly mode: StorageMode = "local";
  async load(publicOnly = false): Promise<StoreData> {
    try {
      const parsed = JSON.parse(await readFile(LOCAL_FILE, "utf8")) as StoreData;
      const data = parsed.version === 1 ? { ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings }, zeroDays: parsed.zeroDays ?? [] } : emptyData();
      return publicOnly ? { ...data, contributions: data.contributions.filter((c) => c.status === "verified" && c.direction === "credit" && !c.isRefund), batches: [], audit: [] } : data;
    } catch {
      return emptyData();
    }
  }
  async save(data: StoreData): Promise<void> {
    const funded = new Set(verifiedContributions(data.contributions).map(c => c.dateISO));
    data.zeroDays = (data.zeroDays ?? []).filter(date => !funded.has(date));
    await mkdir(path.dirname(LOCAL_FILE), { recursive: true });
    const tmp = `${LOCAL_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await rename(tmp, LOCAL_FILE);
  }
  async changeZeroDays(dates: string[], remove: boolean, actor: string): Promise<ZeroDayResult> {
    const data = await this.load();
    const existing = new Set(data.zeroDays ?? []);
    const funded = new Set(verifiedContributions(data.contributions).map(c => c.dateISO));
    const result = { added: 0, removed: 0, alreadyRecorded: 0, skippedWithContributions: 0 };
    for (const date of new Set(dates)) {
      if (remove) { if (existing.delete(date)) result.removed++; }
      else if (funded.has(date)) result.skippedWithContributions++;
      else if (existing.has(date)) result.alreadyRecorded++;
      else { existing.add(date); result.added++; }
    }
    if (result.added || result.removed) {
      data.zeroDays = [...existing].sort();
      data.audit.unshift({ id: randomUUID(), at: new Date().toISOString(), actor, action: "collection_days.updated", detail: `${result.added} zero-collection dates added; ${result.removed} removed.` });
      await this.save(data);
    }
    return result;
  }
  async saveSettings(settings: FundraiserSettings) {
    const data = await this.load();
    data.settings = { ...settings, lastVerifiedAt: data.settings.lastVerifiedAt };
    await this.save(data);
    return data.settings;
  }
  async saveBatch(batch: ImportBatch) {
    const data = await this.load();
    data.batches = [batch, ...data.batches.filter((b) => b.id !== batch.id)].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
    await this.save(data);
  }
  async deleteRecords(request: DeletionRequest, actor: string) {
    const data = await this.load();
    const result = applyDeletion(data, request, actor);
    if (result.found) await this.save(data);
    return result;
  }
  async writeReview(batch: ImportBatch, candidates: Contribution[], actor: string, publish: boolean, duplicates = 0): Promise<ReviewWriteResult> {
    const data = await this.load();
    const current = data.batches.find((b) => b.id === batch.id);
    const known = new Set(current?.rows.map((r) => r.fingerprint) ?? []);
    if (!current || current.finalizedAt || [...Object.keys(batch.reviewDecisions ?? {}), ...(batch.discardedFingerprints ?? []), ...candidates.map(c => c.fingerprint)].some(f => !known.has(f))) throw reviewChanged();
    const existing = new Set(data.contributions.map((c) => c.fingerprint));
    const inserted = publish ? candidates.filter((c) => !existing.has(c.fingerprint) && !current.publishedFingerprints.includes(c.fingerprint)) : [];
    const verifiedAdded = inserted.filter((c) => c.status === "verified").length;
    const now = new Date().toISOString();
    current.reviewDecisions = batch.reviewDecisions;
    current.discardedFingerprints = batch.discardedFingerprints;
    if (publish) {
      current.publishedFingerprints.push(...inserted.map((c) => c.fingerprint));
      current.finalizedAt = now;
      data.contributions.unshift(...inserted);
      if (verifiedAdded) data.settings.lastVerifiedAt = now;
    }
    const removed = current.discardedFingerprints?.length ?? 0;
    const duplicateCount = duplicates + (publish ? candidates.length - inserted.length : 0);
    data.audit.unshift({ id: randomUUID(), at: now, actor, action: publish ? "batch.published" : "draft.saved", detail: publish ? `${verifiedAdded} verified public contributions; ${inserted.length - verifiedAdded} private ledger rows; ${duplicateCount} duplicates skipped.` : `${removed} transactions removed from the draft; nothing published.` });
    await this.save(data);
    return { ok: true, added: inserted.length, verifiedAdded, duplicates: duplicateCount, removed, updated: 0 };
  }
  async addContribution(contribution: Contribution) {
    const data = await this.load();
    if (data.contributions.some((c) => c.id === contribution.id)) {
      throw new ApiError("invalid_request", { message: "That contribution is already in the ledger." });
    }
    data.contributions.unshift(contribution);
    await this.save(data);
  }
  async setAllConsent(consent: boolean) {
    const data = await this.load();
    const at = new Date().toISOString();
    let updated = 0;
    for (const c of data.contributions) {
      if (c.consent !== consent) { c.consent = consent; c.updatedAt = at; updated++; }
    }
    if (updated) await this.save(data);
    return { updated };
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
  async load(publicOnly = false): Promise<StoreData> {
    const client = this.client();
    const [settingsResult, auditResult] = await Promise.all([
      client.from("fundraiser_settings").select("*").eq("id", "default").single(),
      publicOnly ? Promise.resolve({ data: [], error: null }) : client.from("fundraiser_audit").select("*").order("at", { ascending: false }).limit(200),
    ]);
    // A failed query is not an empty database. Never render the default goal on error.
    if (settingsResult.error) throw settingsResult.error;
    if (auditResult.error) throw auditResult.error;
    const batches: Record<string, unknown>[] = [];
    for (let offset = 0; !publicOnly; offset += 100) {
      const { data, error } = await client.from("import_batches").select("*")
        .order("imported_at", { ascending: false }).order("id").range(offset, offset + 99);
      if (error) throw error;
      batches.push(...(data ?? []));
      if (!data || data.length < 100) break;
    }
    const contributions: Contribution[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const query = client.from("contributions").select("*");
      const scoped = publicOnly ? query.eq("status", "verified").eq("direction", "credit").eq("is_refund", false) : query;
      const { data: rows, error } = await scoped.order("date_iso", { ascending: false }).order("fingerprint").range(offset, offset + pageSize - 1);
      if (error) throw error;
      contributions.push(...(rows ?? []).map((row) => rowToContribution(row as Record<string, unknown>)));
      if (!rows || rows.length < pageSize) break;
    }
    const zeroDays: string[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await client.from("fundraiser_zero_days").select("date_iso").order("date_iso").range(offset, offset + 499);
      // The optional feature must not take down existing deployments awaiting the migration.
      if (error && offset === 0 && ["PGRST205", "42P01"].includes(error.code)) break;
      if (error) throw error;
      zeroDays.push(...(data ?? []).map(row => String(row.date_iso)));
      if (!data || data.length < 500) break;
    }
    return {
      version: 1,
      settings: this.settingsFromRow(settingsResult.data),
      contributions, zeroDays,
      audit: (auditResult.data ?? []).map((r) => ({
        id: String(r.id), at: String(r.at), actor: String(r.actor), action: String(r.action),
        detail: String(r.detail), fingerprint: (r.fingerprint as string | null) ?? undefined,
      })),
      batches: batches.map((b) => ({
        id: String(b.id), filename: String(b.filename), importedAt: String(b.imported_at),
        rows: (b.rows as ImportBatch["rows"]) ?? [], publishedFingerprints: (b.published_fingerprints as string[]) ?? [],
        discardedFingerprints: (b.discarded_fingerprints as string[]) ?? [],
        reviewDecisions: (b.review_decisions as ImportBatch["reviewDecisions"]) ?? {},
        finalizedAt: (b.finalized_at as string | null) ?? null,
      })),
    };
  }
  async changeZeroDays(dates: string[], remove: boolean, actor: string): Promise<ZeroDayResult> {
    const { data, error } = await this.client().rpc("fundraiser_change_zero_days", { p_dates: dates, p_remove: remove, p_actor: actor });
    if (error) {
      if (["PGRST202", "PGRST205", "42883", "42P01"].includes(error.code)) throw new ApiError("database_unavailable", { message: "Run 20261223030000_zero_collection_days.sql in Supabase SQL Editor to enable zero-collection days." });
      throw error;
    }
    return data as ZeroDayResult;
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
    const { error } = await this.client().from("import_batches").insert({
      id: batch.id, filename: batch.filename, imported_at: batch.importedAt, rows: batch.rows,
      published_fingerprints: batch.publishedFingerprints, discarded_fingerprints: batch.discardedFingerprints ?? [],
      review_decisions: batch.reviewDecisions ?? {}, finalized_at: batch.finalizedAt ?? null,
    });
    if (error) throw error;
  }
  async deleteRecords(request: DeletionRequest, actor: string): Promise<DeletionResult> {
    const { data, error } = await this.client().rpc("fundraiser_delete_records", {
      p_kind: request.kind, p_id: request.id,
      p_remove_linked: request.kind === "statement" && request.removeLinked, p_actor: actor,
    });
    if (error) throw error;
    return data as DeletionResult;
  }
  async writeReview(batch: ImportBatch, candidates: Contribution[], actor: string, publish: boolean, duplicates = 0): Promise<ReviewWriteResult> {
    const { data, error } = await this.client().rpc("fundraiser_write_review", {
      p_batch_id: batch.id, p_decisions: batch.reviewDecisions ?? {}, p_discarded: batch.discardedFingerprints ?? [],
      p_candidates: candidates.map(contributionToRow), p_publish: publish, p_actor: actor, p_at: new Date().toISOString(), p_duplicates: duplicates,
    });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") throw new ApiError("database_unavailable", { message: "Saving or publishing reviews requires the new 20261223020000_admin_deletion.sql migration. Run it in Supabase SQL Editor." });
      throw error;
    }
    if (!data?.ok) throw reviewChanged();
    return data as ReviewWriteResult;
  }
  async addContribution(contribution: Contribution): Promise<void> {
    const { error } = await this.client().from("contributions").insert(contributionToRow(contribution));
    if (error) {
      if (error.code === "23505") throw new ApiError("invalid_request", { message: "That contribution is already in the ledger." });
      throw error;
    }
  }
  async setAllConsent(consent: boolean): Promise<{ updated: number }> {
    const { count, error } = await this.client().from("contributions")
      .update({ consent, updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("consent", !consent);
    if (error) throw error;
    return { updated: count ?? 0 };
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
