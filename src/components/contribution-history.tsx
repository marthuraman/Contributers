"use client";

import { CalendarDays, Crown, HeartHandshake, Medal, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatINR } from "@/lib/fundraiser/money";
import type { DayGroup, RecognitionTheme } from "@/lib/fundraiser/types";

const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata",
  });

export function ContributionHistory({ days, theme }: { days: DayGroup[]; theme: RecognitionTheme }) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalized) return days;
    return days.flatMap((day) => {
      const dateMatches = day.dateISO.includes(normalized) || dateLabel(day.dateISO).toLowerCase().includes(normalized) || `day ${day.dayNumber}`.includes(normalized);
      if (day.zeroCollection) return dateMatches || "zero collection no contributions ₹0".includes(normalized) ? [day] : [];
      const contributions = dateMatches ? day.contributions : day.contributions.filter((c) =>
        `${c.displayName} ${c.method}`.toLowerCase().includes(normalized),
      );
      return contributions.length ? [{
        ...day, contributions,
        totalPaise: contributions.reduce((sum, c) => sum + c.amountPaise, 0),
        count: contributions.length,
      }] : [];
    });
  }, [days, normalized]);
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const shown = filtered.reduce((sum, day) => sum + day.count, 0);

  return (
    <section className="history-section" id="contributions" aria-labelledby="history-title">
      <div className="ledger-section-heading history-heading">
        <div><h2 id="history-title">Contribution history</h2><p>Verified gifts and recorded zero-collection days.</p></div>
        <span className="history-count">{total.toLocaleString("en-IN")} {total === 1 ? "contribution" : "contributions"}</span>
      </div>
      {days.length > 0 && (
        <div className="history-toolbar">
          <label className="history-search">
            <Search size={18} aria-hidden />
            <span className="sr-only">Search by public name, date or payment method</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, date or day" />
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={17} aria-hidden /></button>}
          </label>
          <span className="history-results" aria-live="polite">{normalized ? `${filtered.length} matching days · ${shown} gifts` : "Newest first"}</span>
        </div>
      )}
      {days.length === 0 ? (
        <div className="ledger-empty">
          <span className="empty-icon"><HeartHandshake size={29} aria-hidden /></span>
          <h3>No verified contributions yet</h3>
          <p>After a bank statement is reviewed, each verified gift will appear here, down to the last paise.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ledger-empty"><Search size={25} aria-hidden /><h3>No matching contributions</h3><p>Try another name, date or method.</p><button className="clear-filter" onClick={() => setQuery("")}>Clear search</button></div>
      ) : (
        <div className="history-list">
          {filtered.map((day) => (
            <article key={day.dateISO} className="ledger-day">
              <header className="ledger-day-header">
                <div className="day-label"><span className="day-icon"><CalendarDays size={17} aria-hidden /></span><div><h3>{day.dayNumber ? `Day ${day.dayNumber} · ` : ""}{dateLabel(day.dateISO)}</h3><p>{day.count} {day.count === 1 ? "contribution" : "contributions"}</p></div></div>
                <div className="day-total"><span>{normalized ? "Matching total" : "Day total"}</span><strong>{formatINR(day.totalPaise)}</strong></div>
              </header>
              {!normalized && !!day.topContributors?.length && (
                <div className={`daily-winners recognition-${theme}`}>
                  <h4><Crown size={18} aria-hidden /> Daily top contributors</h4>
                  <ol>
                    {day.topContributors.map((leader, i) => (
                      <li key={i} className={leader.rank === 1 ? "daily-winner-first" : ""}>
                        <span className="daily-award" aria-hidden>{leader.rank === 1 ? <Crown size={18} /> : <Medal size={18} />}</span>
                        <span className="daily-winner-name"><small>Rank {leader.rank}</small><strong>{leader.displayName}</strong></span>
                        <strong className="daily-winner-amount">{formatINR(leader.totalPaise)}</strong>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {day.zeroCollection ? <div className="zero-collection-note"><HeartHandshake size={19} aria-hidden /><span><strong>No collections recorded</strong><small>₹0 collected on this day.</small></span></div> : <ul className="day-rows">
                {day.contributions.map((c) => (
                  <li key={c.id} className="ledger-row">
                    <span className="donor-icon" aria-hidden>{c.displayName === "Anonymous Contributor" ? <HeartHandshake size={17} /> : (c.displayName.trim().charAt(0).toUpperCase() || "•")}</span>
                    <div className="donor-details">
                      <div className="donor-name">{c.displayName}</div>
                      <span className="donor-method">{c.method}{c.time ? ` · ${c.time}` : ""}{c.isRepeat && <span className="repeat-label">Repeat gift</span>}</span>
                    </div>
                    <strong className="donor-amount">{formatINR(c.amountPaise)}</strong>
                  </li>
                ))}
              </ul>}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
