"use client";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Eye, EyeOff, HeartHandshake, LogOut, ShieldCheck, Trash2, UploadCloud, Search, UserPlus } from "lucide-react";
import { contributors, possibleMatches, repeatContributors, totals } from "@/lib/fundraiser/aggregate";
import { formatINR } from "@/lib/fundraiser/money";
import { ocrImageToText } from "@/lib/fundraiser/ocr";
import { type ManualContributionInput } from "@/lib/fundraiser/manual";
import { RECOGNITION_THEMES, type Contribution, type ImportBatch, type FundraiserSettings, type AuditEntry, type ReviewDecision, type RecognitionTheme, type ParsedTransaction, type PaymentMethod } from "@/lib/fundraiser/types";
import { initialReview, canVerify } from "@/lib/fundraiser/review";
import { DraftReviewPanel } from "@/components/draft-review-panel";
import { ZeroDayManager } from "@/components/zero-day-manager";
import type { ZeroDayResult } from "@/lib/fundraiser/zero-days";

interface AdminData {
  actor: string; mode: string; settings: FundraiserSettings;
  contributions: Contribution[]; batches: ImportBatch[]; audit: AuditEntry[]; zeroDays?: string[];
}

type DeleteTarget = { kind: "statement"; batch: ImportBatch } | { kind: "transaction"; contribution: ParsedTransaction };

type Tab = "import" | "ledger" | "contributors" | "audit" | "settings";

export default function AdminPage() {
  const [actor, setActor] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [data, setData] = useState<AdminData | null>(null);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("import");
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [activeBatch, setActiveBatch] = useState<ImportBatch | null>(null);
  const [decisions, setDecisions] = useState<Record<string, ReviewDecision>>({});
  const [discarded, setDiscarded] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [ledgerQuery, setLedgerQuery] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/fundraiser/admin/data", { cache: "no-store" });
      if (res.ok) {
        const next = await res.json() as AdminData;
        setData(next); setActor(next.actor);
        return next;
      }
      if (res.status === 401) { setActor(null); setData(null); }
      else setError("Dashboard data could not be loaded. Check Supabase credentials and apply the latest SQL migration.");
      return null;
    } catch {
      setError("Couldn’t connect to the dashboard. Check your connection and try again.");
      return null;
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => { // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(); }, [load]);

  async function login(e: React.FormEvent) {
    e.preventDefault(); setError(null); setBusy("login");
    try {
      const res = await fetch("/api/fundraiser/admin/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Sign-in failed. Check your admin credentials."));
      setPassword("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function openReview(batch: ImportBatch, known: Contribution[]) {
    const nextDecisions = initialReview(batch, new Set(known.map((c) => c.fingerprint)));
    setActiveBatch(batch);
    setDecisions(nextDecisions);
    setDiscarded((batch.discardedFingerprints ?? []).filter((f) => Object.hasOwn(nextDecisions, f)));
    setTab("import");
  }

  async function submitUpload(form: FormData) {
    const res = await fetch("/api/fundraiser/admin/upload", { method: "POST", body: form });
    if (!res.ok) throw new Error(await responseMessage(res, "Couldn’t import this statement. Check the file and database setup."));
    const next = await res.json() as { batch: ImportBatch };
    const fresh = await load();
    openReview(next.batch, fresh?.contributions ?? data?.contributions ?? []);
  }

  async function upload(file: File) {
    if (busy || activeBatch) return;
    setBusy("upload"); setError(null); setNotice(null);
    try {
      const form = new FormData(); form.set("file", file);
      await submitUpload(form);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t upload this statement.");
    } finally { setBusy(null); if (fileInput.current) fileInput.current.value = ""; }
  }

  async function ocrUpload(file: File) {
    if (busy || activeBatch) return;
    setBusy("ocr"); setError(null); setNotice(null);
    try {
      const text = await ocrImageToText(file);
      if (!text.trim()) throw new Error("OCR found no text. Try a clearer photo or a bank CSV.");
      const form = new FormData();
      form.set("ocrText", text);
      form.set("filename", file.name);
      await submitUpload(form);
    } catch (e) {
      setError(e instanceof Error ? e.message : "OCR failed. Try a bank CSV instead.");
    } finally { setBusy(null); if (fileInput.current) fileInput.current.value = ""; }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (/\.(png|jpe?g|webp)$/i.test(file.name)) void ocrUpload(file); else void upload(file);
  }

  function draftPayload() {
    return { decisions: Object.entries(decisions).map(([fingerprint, d]) => ({ fingerprint, ...d })), discardedFingerprints: discarded };
  }

  async function saveDraft(close = false) {
    if (!activeBatch || busy) return;
    setBusy("draft"); setError(null); setNotice(null);
    try {
      const res = await fetch(`/api/fundraiser/admin/batches/${encodeURIComponent(activeBatch.id)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftPayload()),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Draft could not be saved. Run the latest SQL migration."));
      const result = await res.json() as { batch: ImportBatch };
      setActiveBatch(close ? null : result.batch);
      setNotice("Draft saved. No contributions were published.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Draft save failed."); }
    finally { setBusy(null); }
  }

  async function publish() {
    if (!activeBatch || busy) return;
    setBusy("publish"); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/fundraiser/admin/publish", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: activeBatch.id, ...draftPayload() }),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Publishing failed. Save the draft and retry."));
      const result = await res.json() as { added: number; verifiedAdded: number; duplicates: number; removed: number };
      setActiveBatch(null);
      await load();
      setTab("ledger");
      setNotice(`${result.verifiedAdded} verified gifts published, ${result.added - result.verifiedAdded} private rows, ${result.removed} removed and ${result.duplicates} duplicates skipped.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Publishing failed."); }
    finally { setBusy(null); }
  }

  async function patchContribution(c: Contribution, patch: Record<string, unknown>) {
    if (busy) return;
    setBusy(c.id);
    const res = await fetch(`/api/fundraiser/admin/contributions/${encodeURIComponent(c.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
    });
    setBusy(null);
    if (res.ok) await load(); else setError("That change couldn’t be saved.");
  }

  async function confirmDeletion(target: DeleteTarget, removeLinked: boolean) {
    if (busy) return;
    setBusy("delete"); setError(null); setNotice(null);
    const isStatement = target.kind === "statement";
    const id = isStatement ? target.batch.id : target.contribution.fingerprint;
    try {
      const res = await fetch(`/api/fundraiser/admin/${isStatement ? "batches" : "contributions"}/${encodeURIComponent(id)}`, {
        method: "DELETE",
        ...(isStatement ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ removeLinked }) } : {}),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Deletion failed. Check Supabase and apply the new SQL migration."));
      const result = await res.json() as { transactionsDeleted: number; verifiedDeleted: number };
      setDeleteTarget(null);
      const fresh = await load();
      // Do not leave a stale preview open after removing its underlying records.
      if (activeBatch) {
        const updated = fresh?.batches.find((b) => b.id === activeBatch.id);
        if (!updated) { setActiveBatch(null); setDecisions({}); setDiscarded([]); }
        else {
          const remaining = new Set(updated.rows.map((row) => row.fingerprint));
          setActiveBatch(updated);
          setDecisions((previous) => Object.fromEntries(Object.entries(previous).filter(([f]) => remaining.has(f))));
          setDiscarded((previous) => previous.filter((f) => remaining.has(f)));
        }
      }
      setNotice(`${isStatement ? "Statement deleted." : "Transaction deleted from saved records."} ${result.transactionsDeleted} ledger rows removed; ${result.verifiedDeleted} verified gifts removed from public totals.`);
    } catch (e) {
      // Keep the confirmation open only until the request completes; show actionable errors in the dashboard.
      setDeleteTarget(null);
      setError(e instanceof Error ? e.message : "Could not delete the record.");
    } finally { setBusy(null); }
  }

  async function changeZeroDays(start: string, end: string | undefined, remove: boolean): Promise<ZeroDayResult | null> {
    if (busy) return null;
    setBusy("zero-days"); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/fundraiser/admin/zero-days", {
        method: remove ? "DELETE" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, end }),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Could not save zero-collection dates. Check the new Supabase migration."));
      const result = await res.json() as ZeroDayResult;
      await load();
      setNotice(remove ? (result.removed ? "Zero-collection date removed." : "This date was already removed.") :
        `${result.added} zero-collection ${result.added === 1 ? "day" : "days"} published.${result.alreadyRecorded ? ` ${result.alreadyRecorded} already recorded.` : ""}${result.skippedWithContributions ? ` ${result.skippedWithContributions} skipped because verified gifts exist.` : ""}`);
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save collection dates.");
      return null;
    } finally { setBusy(null); }
  }

  async function addManualContribution(input: ManualContributionInput): Promise<boolean> {
    if (busy) return false;
    setBusy("manual-add"); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/fundraiser/admin/contributions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Could not add this contribution. Check the name, amount and date."));
      const result = await res.json() as { contribution: Contribution };
      await load();
      setNotice(`${result.contribution.senderName} added — ${formatINR(result.contribution.amountPaise)} on ${result.contribution.dateISO} (${result.contribution.status}).`);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add this contribution.");
      return false;
    } finally { setBusy(null); }
  }

  async function setAllVisibility(consent: boolean) {
    if (busy) return;
    setBusy("visibility"); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/fundraiser/admin/visibility", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent }),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Could not update name visibility."));
      const result = await res.json() as { updated: number };
      await load();
      setNotice(consent ? `All names are now public (${result.updated} rows updated).` : `All names are now hidden (${result.updated} rows updated).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update name visibility.");
    } finally { setBusy(null); }
  }

  if (checkingSession) {
    return <main className="mx-auto grid min-h-svh place-items-center px-5"><p className="text-muted" role="status">Checking your session…</p></main>;
  }

  if (!actor) {
    return (
      <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-8">
        <Link href="/" className="ledger-brand mb-5 self-start"><span className="brand-icon"><HeartHandshake size={22} aria-hidden /></span><span>Contributers<span className="brand-dot">.</span></span></Link>
        <section className="rounded-2xl border border-line bg-field p-6 sm:p-8">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-accent"><ShieldCheck size={18} aria-hidden /> Leader access</div>
        <h1 className="text-3xl font-bold tracking-tight">Fundraiser dashboard</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">Sign in to manage and verify contributions.</p>
        <form onSubmit={login} className="mt-8 space-y-3">
          <label className="block text-sm">Admin email
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required autoComplete="username" className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" placeholder="you@example.org" />
          </label>
          <label className="block text-sm">Password
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required autoComplete="current-password" className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" />
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button disabled={busy === "login"} className="w-full rounded-lg bg-ink px-4 py-3 font-medium text-canvas disabled:opacity-50">{busy === "login" ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="mt-6 text-sm"><Link className="font-semibold text-accent underline underline-offset-4" href="/">← Back to public ledger</Link></p>
        </section>
      </main>
    );
  }

  const t = data ? totals(data.contributions) : null;
  const repeatList = data ? repeatContributors(data.contributions) : [];
  const matches = data ? possibleMatches(data.contributions) : [];
  const allContributors = data ? contributors(data.contributions) : [];

  return (
    <main className="mx-auto min-h-svh w-full max-w-6xl px-4 pb-16 pt-4 sm:px-8">
      <header className="ledger-nav flex-wrap">
        <Link href="/" className="ledger-brand"><span className="brand-icon"><HeartHandshake size={22} aria-hidden /></span><span>Contributers<span className="brand-dot">.</span></span></Link>
        <div className="flex items-center gap-3 sm:gap-5">
          <Link className="ledger-nav-link" href="/">Public ledger <ArrowUpRight size={15} aria-hidden /></Link>
          <button aria-label={`Sign out (${actor})`} title="Sign out" className="grid size-10 place-items-center rounded-lg border border-line bg-field text-muted hover:text-ink" onClick={async () => { await fetch("/api/fundraiser/admin/login", { method: "DELETE" }); setActor(null); setData(null); setDeleteTarget(null); setActiveBatch(null); setDecisions({}); setDiscarded([]); }}><LogOut size={17} aria-hidden /></button>
        </div>
      </header>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Leader dashboard</h1>
        <span className="rounded-md bg-accent-soft px-3 py-1.5 text-sm font-semibold text-accent">{data?.mode === "supabase" ? "Supabase storage" : "Local storage"}</span>
      </div>

      {t && (
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Verified total", formatINR(t.totalPaise), "bg-accent-soft text-accent"],
            ["Contributions", String(t.count), "bg-peach text-peach-ink"],
            ["Unique contributors", String(t.uniqueContributors), "bg-lilac text-lilac-ink"],
            ["Repeat contributors", String(repeatList.length), "bg-yellow text-yellow-ink"],
          ].map(([label, value, colors]) => (
            <div key={label} className={`min-w-0 rounded-xl p-4 ${colors}`}><dt className="text-sm font-medium">{label}</dt><dd className="mt-1 break-words text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value}</dd></div>
          ))}
        </dl>
      )}

      <nav className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-line bg-field p-1.5" aria-label="Dashboard sections">
        {(["import", "ledger", "contributors", "audit", "settings"] as Tab[]).map((name) => (
          <button key={name} onClick={() => setTab(name)} aria-pressed={tab === name}
            className={`min-h-11 shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold capitalize sm:flex-1 ${tab === name ? "bg-accent-soft text-accent" : "text-muted hover:bg-canvas hover:text-ink"}`}>
            {name}{name === "ledger" && data ? ` (${data.contributions.length})` : ""}
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="mt-4 rounded-lg bg-peach px-4 py-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-lg bg-accent-soft px-4 py-3 text-sm text-accent">{notice}</p>}

      {deleteTarget && <DeleteConfirmation key={deleteTarget.kind === "statement" ? deleteTarget.batch.id : deleteTarget.contribution.fingerprint}
        target={deleteTarget} busy={busy === "delete"} onClose={() => setDeleteTarget(null)} onConfirm={(removeLinked) => void confirmDeletion(deleteTarget, removeLinked)} />}

      {tab === "import" && (
        <section className="mt-8">
          {!activeBatch && <>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)} onDrop={onDrop}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition sm:p-10 ${dragging ? "border-accent bg-accent-soft" : "border-edge bg-field"}`}
          >
            <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent"><UploadCloud size={26} aria-hidden /></span>
            <p className="text-xl font-bold">Import bank statement</p>
            <p className="mt-2 text-sm text-muted">CSV, Excel, PDF or scanned photo</p>
            <button type="button" disabled={!!busy} onClick={() => fileInput.current?.click()} className="mt-5 rounded-lg bg-ink px-5 py-3 font-semibold text-canvas disabled:opacity-50">Choose a file</button>
            <p className="mt-2 text-xs text-muted">Or drag and drop here</p>
            <input ref={fileInput} type="file" accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (/\.(png|jpe?g|webp)$/i.test(f.name)) void ocrUpload(f); else void upload(f); }} />
            {busy === "upload" && <p className="mt-3 text-sm">Reading statement…</p>}
            {busy === "ocr" && <p className="mt-3 text-sm">Running OCR in your browser…</p>}
          </div>
          <p className="mt-3 text-sm text-muted">Navi CSV, HDFC / SBI / Paytm exports and similar formats are auto-detected. The original file is never stored or shown publicly — only parsed rows, with account numbers and transaction references stripped.</p>
          </>}

          {activeBatch && (
            <>
              <div className="mb-3 flex justify-end"><button type="button" disabled={!!busy} onClick={() => setDeleteTarget({ kind: "statement", batch: activeBatch })} className="flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-danger disabled:opacity-50"><Trash2 size={16} aria-hidden /> Delete statement</button></div>
            <DraftReviewPanel key={activeBatch.id} batch={activeBatch} decisions={decisions} discarded={discarded} busy={!!busy}
              onDecision={(fingerprint, decision) => setDecisions((previous) => ({ ...previous, [fingerprint]: decision }))}
              onDiscarded={setDiscarded} onDelete={(row) => setDeleteTarget({ kind: "transaction", contribution: row })} onSave={() => void saveDraft()} onPublish={() => void publish()} onClose={() => void saveDraft(true)} />
            </>
          )}

          {data && data.batches.length > 0 && !activeBatch && (
            <div className="mt-8">
              <h2 className="text-lg font-bold">Imported statements</h2>
              <ul className="mt-3 grid gap-2">
                {data.batches.map((b) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-field p-4 text-sm">
                  <div className="min-w-0"><p className="break-words font-semibold">{b.filename}</p><p className="mt-1 text-muted">{b.rows.length} rows · {b.discardedFingerprints?.length ?? 0} removed · {new Date(b.importedAt).toLocaleDateString("en-IN")}</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                  {b.finalizedAt ? <span className="rounded-md bg-accent-soft px-3 py-1.5 font-medium text-accent">Finalized</span> : <button type="button" disabled={!!busy} onClick={() => openReview(b, data.contributions)} className="rounded-lg border border-line px-3 py-2 font-semibold text-accent">Resume review</button>}
                  <button type="button" disabled={!!busy} onClick={() => setDeleteTarget({ kind: "statement", batch: b })} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 py-2 font-semibold text-danger disabled:opacity-50" aria-label={`Delete statement ${b.filename}`}><Trash2 size={16} aria-hidden /> Delete</button>
                  </div>
                </li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      {tab === "ledger" && data && (
        <section className="mt-8">
          <ZeroDayManager dates={data.zeroDays ?? []} busy={!!busy} onChange={changeZeroDays} />
          <ManualAddForm busy={busy === "manual-add"} onAdd={addManualContribution} />
          <div className="flex flex-wrap gap-3">
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=csv">Export CSV</a>
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=pdf">Export PDF</a>
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=csv&scope=all">All rows (CSV)</a>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-field px-3 py-2.5 text-sm"><Search size={17} aria-hidden /><input aria-label="Search ledger transactions" value={ledgerQuery} onChange={(e) => setLedgerQuery(e.target.value)} placeholder="Search name, date or amount" className="min-w-0 flex-1 bg-transparent outline-none" /></label>
            <button type="button" onClick={() => setTab("import")} className="rounded-lg border border-line px-3 py-2.5 text-sm font-semibold">Manage statements</button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-field px-4 py-3">
            <p className="text-sm text-muted">{data.contributions.filter((c) => c.consent && c.senderName).length} of {data.contributions.filter((c) => c.senderName).length} names currently public</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!!busy || data.contributions.every((c) => !c.senderName || c.consent)} onClick={() => void setAllVisibility(true)} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-50"><Eye size={16} aria-hidden /> Show all names</button>
              <button type="button" disabled={!!busy || data.contributions.every((c) => !c.consent)} onClick={() => void setAllVisibility(false)} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-50"><EyeOff size={16} aria-hidden /> Hide all names</button>
            </div>
          </div>
          <div className="mt-3 divide-y divide-line/60 rounded-xl border border-line bg-field px-4">
            {data.contributions.length === 0 && <p className="py-6 text-muted">No contributions yet. Import a statement on the Import tab.</p>}
            {data.contributions.filter((c) => `${c.senderName ?? "Anonymous"} ${c.dateISO} ${c.amountPaise / 100} ${formatINR(c.amountPaise)} ${c.status} ${c.method} ${c.sourceFile}`.toLowerCase().includes(ledgerQuery.trim().toLowerCase())).map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="w-24 tabular-nums">{c.dateISO}</span>
                <span className="min-w-0 flex-1 break-words sm:min-w-44">{c.senderName ?? "Anonymous (no name in narration)"}
                  {c.reviewReasons.length > 0 && <span className="block text-xs text-danger">{c.reviewReasons.join(" ")}</span>}
                </span>
                <span className="tabular-nums">{formatINR(c.amountPaise)}</span>
                <select aria-label="Status" value={c.status} disabled={!!busy}
                  onChange={(e) => void patchContribution(c, { status: e.target.value })}
                  className="rounded-md border border-line bg-field px-2 py-1">
                  {(canVerify(c) || c.status === "verified") && <option value="verified">Verified</option>}<option value="pending">Pending</option><option value="excluded">Excluded</option><option value="refund">Refund</option>
                </select>
                <label className="flex items-center gap-1.5"><input type="checkbox" disabled={!!busy} checked={c.consent} onChange={(e) => void patchContribution(c, { consent: e.target.checked })} /> Public name</label>
                <input aria-label="Corrected sender name" disabled={!!busy} defaultValue={c.senderName ?? ""} placeholder="Correct name…"
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.senderName ?? "")) void patchContribution(c, { senderName: v || null, consent: false }); }}
                  className="w-40 rounded-md border border-line bg-field px-2 py-1" />
                <button type="button" disabled={!!busy} onClick={() => setDeleteTarget({ kind: "transaction", contribution: c })} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-danger font-semibold disabled:opacity-50" aria-label={`Delete transaction ${c.senderName ?? "anonymous"} ${formatINR(c.amountPaise)}`}><Trash2 size={16} aria-hidden /> Delete</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "contributors" && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Repeat contributors</h2>
          <p className="mt-1 text-sm text-muted">Matched by normalized sender name — never by guessing. The same person sending again appears once, with every gift counted.</p>
          {repeatList.length === 0 && <p className="mt-4 text-muted">No repeat contributors yet.</p>}
          <div className="mt-4 space-y-2">
            {repeatList.map((c) => (
              <div key={c.senderKey} className="flex flex-wrap justify-between gap-2 rounded-xl border border-line bg-field p-4 text-sm">
                <span><strong>{c.displayName}</strong> · {c.count} gifts · {c.firstDateISO} → {c.lastDateISO}</span>
                <strong>{formatINR(c.totalPaise)}</strong>
              </div>
            ))}
          </div>
          {matches.length > 0 && (
            <div className="mt-8">
              <h3 className="font-semibold">Possible matches — your call</h3>
              <p className="text-sm text-muted">Similar names that may be one person. The system never merges identities on its own.</p>
              {matches.map(([a, b], i) => (
                <p key={i} className="mt-2 text-sm">{a.displayName} ({a.count}×) ↔ {b.displayName} ({b.count}×) — correct the name on the Ledger tab to merge.</p>
              ))}
            </div>
          )}
          <h3 className="mt-10 font-semibold">All contributors</h3>
          <ul className="mt-3 space-y-1 text-sm">
            {allContributors.map((c) => <li key={c.senderKey} className="flex justify-between gap-4"><span>{c.displayName} · {c.count} gift{c.count > 1 ? "s" : ""}</span><strong>{formatINR(c.totalPaise)}</strong></li>)}
          </ul>
        </section>
      )}

      {tab === "audit" && data && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Audit history</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {data.audit.length === 0 && <li className="text-muted">No changes yet.</li>}
            {data.audit.map((a) => (
              <li key={a.id} className="border-b border-line/60 pb-3"><strong>{a.action}</strong> — {a.detail}<span className="block text-xs text-muted">{a.actor} · {new Date(a.at).toLocaleString("en-IN")}</span></li>
            ))}
          </ul>
        </section>
      )}

      {tab === "settings" && data && (
        <SettingsForm settings={data.settings} mode={data.mode} onSaved={load} />
      )}
    </main>
  );
}

function DeleteConfirmation({ target, busy, onClose, onConfirm }: { target: DeleteTarget; busy: boolean; onClose: () => void; onConfirm: (removeLinked: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [removeLinked, setRemoveLinked] = useState(true);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const statement = target.kind === "statement";
  return (
    <dialog ref={dialog} aria-labelledby="delete-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-field p-5 text-ink shadow-xl backdrop:bg-black/50">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-peach text-danger"><Trash2 size={21} aria-hidden /></span>
        <div className="min-w-0"><h2 id="delete-title" className="text-xl font-bold">Delete {statement ? "statement" : "transaction"}?</h2>
          <p className="mt-1 break-words text-sm text-muted">{statement ? target.batch.filename : `${target.contribution.senderName ?? "Anonymous"} · ${formatINR(target.contribution.amountPaise)} · ${target.contribution.dateISO}`}</p>
        </div>
      </div>
      {statement ? (
        <fieldset className="mt-5 space-y-3 text-sm">
          <legend className="mb-2 font-semibold">Choose what to remove</legend>
          <label className="flex items-start gap-3 rounded-lg border border-line p-3"><input type="radio" name="delete-scope" checked={removeLinked} onChange={() => setRemoveLinked(true)} disabled={busy} /><span><strong>Statement and linked transactions</strong><span className="mt-1 block text-muted">Remove the ledger rows created by this import ({target.batch.publishedFingerprints.length} recorded). Other imports stay intact.</span></span></label>
          <label className="flex items-start gap-3 rounded-lg border border-line p-3"><input type="radio" name="delete-scope" checked={!removeLinked} onChange={() => setRemoveLinked(false)} disabled={busy} /><span><strong>Statement only</strong><span className="mt-1 block text-muted">Delete the saved preview and keep existing ledger transactions.</span></span></label>
        </fieldset>
      ) : <p className="mt-4 text-sm">This removes the transaction from the ledger, all saved import previews and public rankings if verified.</p>}
      <p className="mt-4 rounded-lg bg-peach p-3 text-sm text-danger">This cannot be undone. Uploading the original statement again can bring deleted rows back for review. Your bank account is not changed.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus disabled={busy} onClick={onClose} className="min-h-11 rounded-lg border border-line px-4 font-semibold">Cancel</button>
        <button type="button" disabled={busy} onClick={() => onConfirm(removeLinked)} className="min-h-11 rounded-lg bg-danger px-4 font-semibold text-canvas disabled:opacity-60">{busy ? "Deleting…" : statement ? "Delete statement" : "Delete transaction"}</button>
      </div>
    </dialog>
  );
}

function ManualAddForm({ busy, onAdd }: { busy: boolean; onAdd: (input: ManualContributionInput) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const [time, setTime] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("UPI");
  const [status, setStatus] = useState<"verified" | "pending">("verified");
  const [consent, setConsent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const saved = await onAdd({ senderName: name, amountRupees: amount, dateISO: date, time: time.trim() || null, method, status, consent });
    if (saved) { setName(""); setAmount(""); setTime(""); setConsent(false); }
  }

  const inputClass = "mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2.5";
  return (
    <form onSubmit={submit} className="mb-6 rounded-xl border border-line bg-field p-5 sm:p-6">
      <div className="flex items-center gap-2 text-sm font-semibold text-accent"><UserPlus size={18} aria-hidden /> Add a contribution by hand</div>
      <p className="mt-1 text-sm text-muted">No statement needed — type in one gift and it joins the ledger immediately.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-sm font-medium">Contributor name
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} placeholder="e.g. Priya Sharma" className={inputClass} />
        </label>
        <label className="text-sm font-medium">Amount (₹)
          <input value={amount} onChange={(e) => setAmount(e.target.value)} required inputMode="decimal" placeholder="e.g. 1500" className={`${inputClass} tabular-nums`} />
        </label>
        <label className="text-sm font-medium">Date
          <input value={date} onChange={(e) => setDate(e.target.value)} required type="date" max={new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} className={inputClass} />
        </label>
        <label className="text-sm font-medium">Time <span className="font-normal text-muted">(optional)</span>
          <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="4:08 PM" className={inputClass} />
        </label>
        <label className="text-sm font-medium">Method
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={inputClass}>
            {(["UPI", "IMPS", "NEFT", "RTGS", "Card", "Cash", "Bank transfer", "Unknown"] as PaymentMethod[]).map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Status
          <select value={status} onChange={(e) => setStatus(e.target.value as "verified" | "pending")} className={inputClass}>
            <option value="verified">Verified (public)</option>
            <option value="pending">Pending (private)</option>
          </select>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Show name publicly (consent given)</label>
        <button disabled={busy} className="rounded-lg bg-ink px-5 py-2.5 font-semibold text-canvas disabled:opacity-50">{busy ? "Adding…" : "Add contribution"}</button>
      </div>
    </form>
  );
}

async function responseMessage(response: Response, fallback: string) {
  try {
    const payload = await response.json() as { error?: { message?: string } };
    return payload.error?.message === "Something broke on our side. Try again." ? fallback : payload.error?.message || fallback;
  } catch { return fallback; }
}

const themeNames: Record<RecognitionTheme, string> = { gold: "Royal Gold", emerald: "Emerald", violet: "Royal Violet" };

function SettingsForm({ settings, mode, onSaved }: { settings: FundraiserSettings; mode: string; onSaved: () => Promise<unknown> }) {
  const [title, setTitle] = useState(settings.title);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [goal, setGoal] = useState(String(settings.goalPaise / 100));
  const [showRecognition, setShowRecognition] = useState(settings.showTopContributors);
  const [theme, setTheme] = useState<RecognitionTheme>(settings.recognitionTheme);
  const [savedGoal, setSavedGoal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setSavedGoal(null); setError(null); setSaving(true);
    try {
      const res = await fetch("/api/fundraiser/admin/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, subtitle, goalRupees: Number(goal), showTopContributors: showRecognition, recognitionTheme: theme }),
      });
      if (!res.ok) throw new Error(await responseMessage(res, "Could not save settings. Check Supabase and run the latest SQL migration."));
      const result = await res.json() as { settings: FundraiserSettings };
      setGoal(String(result.settings.goalPaise / 100));
      setSavedGoal(result.settings.goalPaise);
      await onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "Settings could not be saved."); }
    finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} className="mt-6 max-w-2xl space-y-5 rounded-xl border border-line bg-field p-5 sm:p-6">
      <div><h2 className="text-xl font-bold">Fundraiser settings</h2><p className="mt-1 text-sm text-muted">Saved directly to {mode === "supabase" ? "Supabase" : "local development storage"}.</p></div>
      <label className="block text-sm font-medium">Headline<input value={title} minLength={3} maxLength={120} onChange={(e) => { setTitle(e.target.value); setSavedGoal(null); }} className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2.5" required /></label>
      <label className="block text-sm font-medium">Description<textarea value={subtitle} maxLength={240} rows={3} onChange={(e) => { setSubtitle(e.target.value); setSavedGoal(null); }} className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2.5" /></label>
      <label className="block text-sm font-medium">Fundraising goal (₹)<input value={goal} onChange={(e) => { setGoal(e.target.value); setSavedGoal(null); }} type="number" min="1" max="100000000" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2.5 text-lg font-bold tabular-nums" required /></label>
      <fieldset className="space-y-3 border-t border-line pt-5">
        <legend className="font-bold">Contributor recognition</legend>
        <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" checked={showRecognition} onChange={(e) => { setShowRecognition(e.target.checked); setSavedGoal(null); }} /> Show overall and daily top contributors</label>
        {showRecognition && <div className="grid grid-cols-3 gap-2">
          {RECOGNITION_THEMES.map((item) => <label key={item} className={`recognition-${item} cursor-pointer rounded-lg border p-2 text-center text-xs font-semibold ${theme === item ? "border-accent" : "border-line"}`}>
            <span className={`mb-2 block h-10 rounded-md ${item === "gold" ? "bg-[#514018]" : item === "emerald" ? "bg-[#174b38]" : "bg-[#492e70]"}`} />
            <span className="flex flex-wrap items-center justify-center gap-1"><input type="radio" name="recognition" value={item} checked={theme === item} onChange={() => { setTheme(item); setSavedGoal(null); }} /> {themeNames[item]}</span>
          </label>)}
        </div>}
        <p className="text-xs text-muted">Both overall and daily rankings include verified donations. Names remain masked unless consented.</p>
      </fieldset>
      <button disabled={saving} className="w-full rounded-lg bg-ink px-5 py-3 font-semibold text-canvas disabled:opacity-50 sm:w-auto">{saving ? "Saving…" : "Save settings"}</button>
      {error && <p role="alert" className="rounded-lg bg-peach p-3 text-sm text-danger">{error}</p>}
      {savedGoal !== null && <div role="status" className="rounded-lg bg-accent-soft p-3 text-sm text-accent">Goal saved: <strong>{formatINR(savedGoal)}</strong>. <Link href="/" className="font-semibold underline">View public ledger</Link></div>}
    </form>
  );
}
