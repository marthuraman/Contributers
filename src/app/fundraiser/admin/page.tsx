"use client";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { contributors, possibleMatches, repeatContributors, totals } from "@/lib/fundraiser/aggregate";
import { formatINR } from "@/lib/fundraiser/money";
import { ocrImageToTransactions } from "@/lib/fundraiser/ocr";
import type { Contribution, ImportBatch, FundraiserSettings, AuditEntry, ParsedTransaction } from "@/lib/fundraiser/types";

interface AdminData {
  actor: string; mode: string; settings: FundraiserSettings;
  contributions: Contribution[]; batches: ImportBatch[]; audit: AuditEntry[];
}

type Tab = "import" | "ledger" | "contributors" | "audit" | "settings";

export default function AdminPage() {
  const [actor, setActor] = useState<string | null>(null);
  const [data, setData] = useState<AdminData | null>(null);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("import");
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [activeBatch, setActiveBatch] = useState<ImportBatch | null>(null);
  const [decisions, setDecisions] = useState<Record<string, { action: "verify" | "pending" | "exclude" | "refund"; consent: boolean; senderName: string | null }>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/fundraiser/admin/data");
    if (res.ok) {
      const next = await res.json() as AdminData;
      setData(next); setActor(next.actor);
      return next;
    }
    setActor(null); setData(null);
    return null;
  }, []);

  useEffect(() => { // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(); }, [load]);

  async function login(e: React.FormEvent) {
    e.preventDefault(); setError(null); setBusy("login");
    const res = await fetch("/api/fundraiser/admin/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, ...(email ? { email } : {}) }),
    });
    setBusy(null);
    if (res.ok) { setPassword(""); await load(); } else setError("Those credentials don’t match. Check them and try again.");
  }

  async function upload(file: File) {
    setBusy("upload"); setError(null);
    const form = new FormData(); form.set("file", file);
    const res = await fetch("/api/fundraiser/admin/upload", { method: "POST", body: form });
    setBusy(null);
    if (!res.ok) { setError("We couldn’t read that file. Use a CSV, Excel or text-layer PDF statement."); return; }
    const next = await res.json() as { batch: ImportBatch; alreadyKnown: number; candidates: number };
    setActiveBatch(next.batch);
    setDecisions(Object.fromEntries(next.batch.rows.map((r) => [
      r.fingerprint,
      { action: (r.suggestion === "contribution" ? "verify" : r.suggestion === "refund" ? "refund" : "exclude") as "verify" | "pending" | "exclude" | "refund", consent: false, senderName: r.senderName },
    ])));
    setTab("import");
    await load();
  }

  async function ocrUpload(file: File) {
    setBusy("ocr"); setError(null);
    try {
      const rows = await ocrImageToTransactions(file);
      if (!rows.length) { setError("OCR found no transactions in that image. Try a clearer photo or the CSV export."); return; }
      // OCR rows are previewed locally; publish goes through the same decision flow.
      const batch: ImportBatch = { id: `ocr-${Date.now()}`, filename: file.name, importedAt: new Date().toISOString(), rows, publishedFingerprints: [] };
      setActiveBatch(batch);
      setDecisions(Object.fromEntries(rows.map((r) => [r.fingerprint, { action: r.suggestion === "contribution" ? "verify" : "exclude", consent: false, senderName: r.senderName }])));
    } catch { setError("OCR failed on that image. Try the CSV export instead."); }
    setBusy(null);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (/\.(png|jpe?g|webp)$/i.test(file.name)) void ocrUpload(file); else void upload(file);
  }

  async function publish() {
    if (!activeBatch) return;
    setBusy("publish");
    const res = await fetch("/api/fundraiser/admin/publish", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ batchId: activeBatch.id, decisions: Object.entries(decisions).map(([fingerprint, d]) => ({ fingerprint, ...d })) }),
    });
    setBusy(null);
    if (res.ok) {
      const result = await res.json() as { added: number; duplicates: number };
      setError(null);
      setActiveBatch(null);
      await load();
      setTab("ledger");
      alert(`Published ${result.added} contribution(s). ${result.duplicates} duplicate(s) skipped.`);
    } else setError("Publish failed — the preview may have expired. Upload again.");
  }

  async function patchContribution(c: Contribution, patch: Record<string, unknown>) {
    setBusy(c.id);
    const res = await fetch(`/api/fundraiser/admin/contributions/${encodeURIComponent(c.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
    });
    setBusy(null);
    if (res.ok) await load(); else setError("That change couldn’t be saved.");
  }

  if (!actor) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-5">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Leader only</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Fundraiser dashboard</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">Import a bank statement and the ledger updates itself. Sign in to continue.</p>
        <form onSubmit={login} className="mt-8 space-y-3">
          <label className="block text-sm">Admin email <span className="text-muted">(Supabase Auth, if configured)</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" placeholder="you@example.org" />
          </label>
          <label className="block text-sm">Password
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required autoFocus className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" />
          </label>
          {error && <p role="alert" className="text-sm text-[#c2410c]">{error}</p>}
          <button disabled={busy === "login"} className="w-full rounded-lg bg-[#c2410c] px-4 py-3 font-medium text-white disabled:opacity-50">{busy === "login" ? "Signing in…" : "Sign in"}</button>
        </form>
        <p className="mt-6 text-sm"><Link className="underline underline-offset-4" href="/">← View public ledger</Link></p>
      </main>
    );
  }

  const t = data ? totals(data.contributions) : null;
  const repeatList = data ? repeatContributors(data.contributions) : [];
  const matches = data ? possibleMatches(data.contributions) : [];
  const allContributors = data ? contributors(data.contributions) : [];

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-5 pb-24 pt-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Leader dashboard · {data?.mode ?? "…"}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Import once. Ledger updates itself.</h1>
        </div>
        <div className="flex gap-3 text-sm">
          <Link className="underline underline-offset-4" href="/">Public ledger</Link>
          <button className="underline underline-offset-4" onClick={async () => { await fetch("/api/fundraiser/admin/login", { method: "DELETE" }); setActor(null); setData(null); }}>Sign out ({actor})</button>
        </div>
      </header>

      {t && (
        <dl className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ["Verified total", formatINR(t.totalPaise)],
            ["Contributions", String(t.count)],
            ["Unique contributors", String(t.uniqueContributors)],
            ["Repeat contributors", String(repeatList.length)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line p-4"><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-2xl font-semibold">{value}</dd></div>
          ))}
        </dl>
      )}

      <nav className="mt-8 flex gap-1 border-b border-line" aria-label="Dashboard sections">
        {(["import", "ledger", "contributors", "audit", "settings"] as Tab[]).map((name) => (
          <button key={name} onClick={() => setTab(name)} aria-pressed={tab === name}
            className={`rounded-t-lg px-4 py-2.5 text-sm font-medium capitalize ${tab === name ? "border-b-2 border-[#c2410c] text-ink" : "text-muted"}`}>
            {name}{name === "ledger" && data ? ` (${data.contributions.length})` : ""}
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="mt-4 rounded-lg bg-[#c2410c]/10 px-4 py-3 text-sm text-[#c2410c]">{error}</p>}

      {tab === "import" && (
        <section className="mt-8">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)} onDrop={onDrop}
            onClick={() => fileInput.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${dragging ? "border-[#c2410c] bg-[#c2410c]/5" : "border-line"}`}
            role="button" tabIndex={0} aria-label="Upload a bank statement"
          >
            <p className="text-lg font-semibold">Drop a bank statement here</p>
            <p className="mt-1 text-sm text-muted">CSV · Excel · PDF with a text layer · scanned photo (OCR)</p>
            <p className="mt-3 text-sm font-medium underline underline-offset-4">or click to choose a file</p>
            <input ref={fileInput} type="file" accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (/\.(png|jpe?g|webp)$/i.test(f.name)) void ocrUpload(f); else void upload(f); }} />
            {busy === "upload" && <p className="mt-3 text-sm">Reading statement…</p>}
            {busy === "ocr" && <p className="mt-3 text-sm">Running OCR in your browser…</p>}
          </div>
          <p className="mt-3 text-sm text-muted">Navi CSV, HDFC / SBI / Paytm exports and similar formats are auto-detected. The original file is never stored or shown publicly — only parsed rows, with account numbers and transaction references stripped.</p>

          {activeBatch && (
            <div className="mt-8">
              <h2 className="text-lg font-semibold">Preview — {activeBatch.filename}</h2>
              <p className="mt-1 text-sm text-muted">Check each row. Credits become contributions; debits, self-transfers and recharges stay excluded. Nothing is public until you publish.</p>
              <div className="mt-4 overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-field text-muted"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Sender / narration</th><th className="px-3 py-2">Method</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Decision</th><th className="px-3 py-2">Show name publicly</th></tr></thead>
                  <tbody>
                    {activeBatch.rows.map((r: ParsedTransaction) => (
                      <PreviewRow key={r.fingerprint} row={r} decision={decisions[r.fingerprint]} onChange={(d) => setDecisions((prev) => ({ ...prev, [r.fingerprint]: d }))} />
                    ))}
                  </tbody>
                </table>
              </div>
              <button onClick={publish} disabled={busy === "publish"} className="mt-5 rounded-lg bg-[#c2410c] px-5 py-3 font-medium text-white disabled:opacity-50">
                {busy === "publish" ? "Publishing…" : "Publish selected to the public ledger"}
              </button>
            </div>
          )}

          {data && data.batches.length > 0 && !activeBatch && (
            <div className="mt-8">
              <h2 className="font-semibold">Recent imports</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {data.batches.map((b) => <li key={b.id}>{b.filename} · {b.rows.length} rows · {new Date(b.importedAt).toLocaleString("en-IN")} · {b.publishedFingerprints.length} published</li>)}
              </ul>
            </div>
          )}
        </section>
      )}

      {tab === "ledger" && data && (
        <section className="mt-8">
          <div className="flex flex-wrap gap-3">
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=csv">Export CSV</a>
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=pdf">Export PDF</a>
            <a className="rounded-lg border border-line px-4 py-2 text-sm font-medium" href="/api/fundraiser/admin/export?format=csv&scope=all">All rows (CSV)</a>
          </div>
          <div className="mt-5 divide-y divide-line/60">
            {data.contributions.length === 0 && <p className="py-6 text-muted">No contributions yet. Import a statement on the Import tab.</p>}
            {data.contributions.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="w-24 tabular-nums">{c.dateISO}</span>
                <span className="min-w-44 flex-1">{c.senderName ?? "Anonymous (no name in narration)"}
                  {c.reviewReasons.length > 0 && <span className="block text-xs text-[#c2410c]">{c.reviewReasons.join(" ")}</span>}
                </span>
                <span className="tabular-nums">{formatINR(c.amountPaise)}</span>
                <select aria-label="Status" value={c.status} disabled={busy === c.id}
                  onChange={(e) => void patchContribution(c, { status: e.target.value })}
                  className="rounded-md border border-line bg-field px-2 py-1">
                  <option value="verified">Verified</option><option value="pending">Pending</option><option value="excluded">Excluded</option><option value="refund">Refund</option>
                </select>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={c.consent} onChange={(e) => void patchContribution(c, { consent: e.target.checked })} /> Public name</label>
                <input aria-label="Corrected sender name" defaultValue={c.senderName ?? ""} placeholder="Correct name…"
                  onBlur={(e) => { const v = e.target.value.trim(); if (v !== (c.senderName ?? "")) void patchContribution(c, { senderName: v || null }); }}
                  className="w-40 rounded-md border border-line bg-field px-2 py-1" />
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
              <div key={c.senderKey} className="flex flex-wrap justify-between gap-2 rounded-xl border border-line p-4 text-sm">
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
        <SettingsForm settings={data.settings} onSaved={load} />
      )}
    </main>
  );
}

function PreviewRow({ row, decision, onChange }: {
  row: ParsedTransaction;
  decision?: { action: "verify" | "pending" | "exclude" | "refund"; consent: boolean; senderName: string | null };
  onChange: (d: { action: "verify" | "pending" | "exclude" | "refund"; consent: boolean; senderName: string | null }) => void;
}) {
  const d = decision ?? { action: "exclude", consent: false, senderName: row.senderName };
  return (
    <tr className={row.suggestion !== "contribution" ? "opacity-60" : ""}>
      <td className="px-3 py-2 whitespace-nowrap">{row.dateISO}{row.time ? <span className="block text-xs text-muted">{row.time}</span> : ""}</td>
      <td className="px-3 py-2">
        <input aria-label="Sender name" value={d.senderName ?? ""} placeholder="No name extracted"
          onChange={(e) => onChange({ ...d, senderName: e.target.value || null })} className="w-48 rounded-md border border-line bg-field px-2 py-1" />
        {row.narrationSummary && <span className="block text-xs text-muted">{row.narrationSummary}</span>}
        {row.reviewReasons.length > 0 && <span className="block text-xs text-[#c2410c]">{row.reviewReasons.join(" ")}</span>}
      </td>
      <td className="px-3 py-2">{row.method}</td>
      <td className="px-3 py-2 tabular-nums">{formatINR(row.amountPaise)}</td>
      <td className="px-3 py-2">
        <select aria-label="Decision" value={d.action} onChange={(e) => onChange({ ...d, action: e.target.value as typeof d.action })} className="rounded-md border border-line bg-field px-2 py-1">
          <option value="verify">Verify</option><option value="pending">Hold</option><option value="exclude">Exclude</option><option value="refund">Refund</option>
        </select>
      </td>
      <td className="px-3 py-2"><input type="checkbox" checked={d.consent} onChange={(e) => onChange({ ...d, consent: e.target.checked })} aria-label="Show name publicly" /></td>
    </tr>
  );
}

function SettingsForm({ settings, onSaved }: { settings: FundraiserSettings; onSaved: () => Promise<unknown> }) {
  const [title, setTitle] = useState(settings.title);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [goal, setGoal] = useState(String(settings.goalPaise / 100));
  const [saved, setSaved] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaved(false);
    const res = await fetch("/api/fundraiser/admin/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, subtitle, goalRupees: Number(goal) }),
    });
    if (res.ok) { setSaved(true); await onSaved(); }
  }
  return (
    <form onSubmit={save} className="mt-8 max-w-lg space-y-4">
      <label className="block text-sm">Headline<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" required /></label>
      <label className="block text-sm">Description<input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" /></label>
      <label className="block text-sm">Goal (₹)<input value={goal} onChange={(e) => setGoal(e.target.value)} type="number" min="1" step="0.01" className="mt-1 w-full rounded-lg border border-line bg-field px-3 py-2.5" required /></label>
      <button className="rounded-lg bg-[#c2410c] px-5 py-3 font-medium text-white">Save settings</button>
      {saved && <p className="text-sm text-[#15803d]">Saved.</p>}
    </form>
  );
}
