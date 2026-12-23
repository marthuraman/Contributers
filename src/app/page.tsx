import type { Metadata } from "next";
import Link from "next/link";
import { chartSeries, groupByDay, progress, todayTotalPaise, totals } from "@/lib/fundraiser/aggregate";
import { formatINR, formatRupeesShort } from "@/lib/fundraiser/money";
import { getStore } from "@/server/fundraiser/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Fundraiser Ledger — Every Rupee, Accounted For",
  description: "Transparent day-by-day contribution ledger, verified against imported bank statements.",
};

export default async function LedgerPage() {
  const store = getStore();
  const data = await store.load();
  const t = totals(data.contributions);
  const { pct, remainingPaise } = progress(data.settings, t.totalPaise);
  const days = groupByDay(data.contributions);
  const chart = chartSeries(data.contributions);
  const maxChart = Math.max(1, ...chart.map((p) => p.totalPaise));

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-5 pb-24 pt-10 sm:px-8">
      <header className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">Fundraiser · Transparency Ledger</p>
        <Link href="/fundraiser/admin" className="text-xs font-medium underline underline-offset-4">Leader dashboard →</Link>
      </header>

      <h1 className="mt-8 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">{data.settings.title}</h1>
      <p className="mt-3 max-w-xl text-base leading-relaxed text-muted">{data.settings.subtitle}</p>

      <section className="mt-10 border-y border-line py-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Total funds raised · verified only</p>
        <p className="mt-2 text-5xl font-semibold tracking-tight sm:text-6xl">{formatINR(t.totalPaise)}</p>
        <div className="mt-6 h-2 overflow-hidden rounded-full bg-line/60" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-[#c2410c] transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span><strong>{Math.round(pct * 10) / 10}%</strong> raised</span>
          <span>Goal: <strong>{formatINR(data.settings.goalPaise)}</strong></span>
          <span>Remaining: <strong>{formatINR(remainingPaise)}</strong></span>
        </div>
        <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-line pt-6 text-sm">
          <div><dt className="text-muted">Unique contributors</dt><dd className="mt-1 text-xl font-semibold">{t.uniqueContributors}</dd></div>
          <div><dt className="text-muted">Contributions</dt><dd className="mt-1 text-xl font-semibold">{t.count}</dd></div>
          <div><dt className="text-muted">Today</dt><dd className="mt-1 text-xl font-semibold">{formatINR(todayTotalPaise(data.contributions))}</dd></div>
        </dl>
        {data.settings.lastVerifiedAt && (
          <p className="mt-6 text-sm text-muted">Last verified update · {new Date(data.settings.lastVerifiedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · Storage: {store.mode}</p>
        )}
      </section>

      {chart.length > 0 && (
        <section className="mt-12">
          <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-muted">Daily fundraising</h2>
          <div className="mt-4 flex h-36 items-end gap-1.5 sm:gap-2" aria-hidden>
            {chart.map((p) => (
              <div key={p.dateISO} title={`${p.dateISO}: ${formatINR(p.totalPaise)}`} className="group flex flex-1 flex-col items-center gap-2">
                <span className="text-[11px] text-muted opacity-0 transition group-hover:opacity-100">{formatRupeesShort(p.totalPaise)}</span>
                <div className="w-full rounded-t-sm bg-[#c2410c]/85" style={{ height: `${Math.max(2, (p.totalPaise / maxChart) * 110)}px` }} />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Each bar is one day. Hover for the amount — the full day-by-day list follows.</p>
        </section>
      )}

      <section className="mt-12">
        <h2 className="text-lg font-semibold">Day-by-day contribution history</h2>
        {days.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-line p-6 text-muted">
            No verified contributions yet. When the leader imports a bank statement and verifies it, every contribution — down to ₹0.50 — will appear here.
          </p>
        ) : (
          <div className="mt-6 space-y-10">
            {days.map((day) => (
              <div key={day.dateISO}>
                <div className="flex items-baseline justify-between border-b border-line pb-2">
                  <h3 className="font-semibold">{new Date(`${day.dateISO}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long", year: "numeric" })}</h3>
                  <p className="text-sm"><strong>{formatINR(day.totalPaise)}</strong> · {day.count} {day.count === 1 ? "contribution" : "contributions"}</p>
                </div>
                <ul>
                  {day.contributions.map((c) => (
                    <li key={c.id} className="flex items-baseline justify-between gap-4 border-b border-line/60 py-3">
                      <span>
                        {c.displayName}
                        {c.isRepeat && <span className="ml-2 rounded-full bg-[#c2410c]/10 px-2 py-0.5 text-[11px] font-medium text-[#c2410c]">Repeat contributor</span>}
                        <span className="block text-xs text-muted">{c.method}{c.time ? ` · ${c.time}` : ""}</span>
                      </span>
                      <span className="font-medium tabular-nums">{formatINR(c.amountPaise)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="mt-16 border-t border-line pt-6 text-sm leading-relaxed text-muted">
        <p>Verified against imported bank transactions. Names are shown only with the contributor&apos;s consent — otherwise a masked name or “Anonymous Contributor”. Original bank statements, account numbers, UPI IDs and transaction references are never published.</p>
      </footer>
    </main>
  );
}
