"use client";

import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { istTodayISO } from "@/lib/fundraiser/aggregate";
import type { ZeroDayResult } from "@/lib/fundraiser/zero-days";

export function ZeroDayManager({ dates, busy, onChange }: {
  dates: string[];
  busy: boolean;
  onChange: (start: string, end: string | undefined, remove: boolean) => Promise<ZeroDayResult | null>;
}) {
  const today = istTodayISO();
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [confirmDate, setConfirmDate] = useState<string | null>(null);

  return (
    <section className="mb-5 rounded-xl border border-line bg-field p-4 sm:p-5" aria-labelledby="zero-day-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><CalendarDays size={22} aria-hidden /></span>
          <div><h2 id="zero-day-title" className="font-bold">Zero-collection days</h2><p className="text-sm text-muted">{dates.length} recorded · ₹0 collected</p></div>
        </div>
        <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="flex min-h-10 items-center gap-2 rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-canvas"><Plus size={17} aria-hidden /> {expanded ? "Close" : "Add zero day"}</button>
      </div>
      {expanded && <form className="mt-4 space-y-3 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); void onChange(start, end || undefined, false); }}>
        <p className="text-sm text-muted">Publish ₹0 for a date or consecutive dates without creating a donation. Dates with verified gifts are skipped.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0 text-sm font-medium">Date
            <input type="date" required max={today} value={start} onChange={e => { setStart(e.target.value); if (end && end < e.target.value) setEnd(""); }} disabled={busy} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-3 text-ink" />
          </label>
          <label className="block min-w-0 text-sm font-medium">Through date (optional)
            <input type="date" min={start} max={today} value={end} onChange={e => setEnd(e.target.value)} disabled={busy} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-3 text-ink" />
          </label>
        </div>
        <button type="submit" disabled={busy || !start} className="min-h-11 w-full rounded-lg bg-accent px-4 font-semibold text-canvas disabled:opacity-50 sm:w-auto">{busy ? "Saving…" : "Publish zero-collection dates"}</button>
      </form>}
      {dates.length > 0 && <ul className="mt-4 max-h-72 divide-y divide-line overflow-y-auto border-t border-line">
        {[...dates].sort((a, b) => b.localeCompare(a)).map(date => <li key={date} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span className="font-medium">{new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })} <span className="text-muted">· ₹0.00</span></span>
          {confirmDate === date ? <div className="flex gap-2"><button type="button" onClick={() => setConfirmDate(null)} className="rounded-lg border border-line px-3 py-2">Cancel</button><button type="button" disabled={busy} onClick={async () => { if (await onChange(date, undefined, true)) setConfirmDate(null); }} className="rounded-lg bg-danger px-3 py-2 font-semibold text-canvas">Confirm remove</button></div> : <button type="button" disabled={busy} aria-label={`Remove zero-collection day ${date}`} onClick={() => setConfirmDate(date)} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-danger"><Trash2 size={15} aria-hidden /> Remove</button>}
        </li>)}
      </ul>}
    </section>
  );
}
