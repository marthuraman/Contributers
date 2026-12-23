import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, CalendarDays, HeartHandshake, ShieldCheck, UsersRound, Wallet } from "lucide-react";
import { ContributorRecognition } from "@/components/contributor-recognition";
import { ContributionHistory } from "@/components/contribution-history";
import { chartSeries, groupByDay, progress, todayTotalPaise, totals, topPublicContributors } from "@/lib/fundraiser/aggregate";
import { formatINR } from "@/lib/fundraiser/money";
import { getStore } from "@/server/fundraiser/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Fundraiser Ledger — Every Rupee, Accounted For",
  description: "Transparent day-by-day contribution ledger, verified against imported bank statements.",
};

const shortDate = (dateISO: string) =>
  new Date(`${dateISO}T12:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", timeZone: "Asia/Kolkata",
  });

export default async function LedgerPage() {
  const data = await getStore().load(true);
  const t = totals(data.contributions);
  const { pct, remainingPaise } = progress(data.settings, t.totalPaise);
  const days = groupByDay(data.contributions, data.settings.showTopContributors, data.zeroDays);
  const chart = chartSeries(data.contributions, 14, data.zeroDays);
  const maxChart = Math.max(1, ...chart.map((p) => p.totalPaise));
  const today = todayTotalPaise(data.contributions);

  return (
    <main className="ledger-shell">
      <header className="ledger-nav">
        <Link href="/" className="ledger-brand" aria-label="Fundraiser home">
          <span className="brand-icon"><HeartHandshake size={22} aria-hidden /></span>
          <span>Contributers<span className="brand-dot">.</span></span>
        </Link>
      </header>

      <section className="campaign-hero" aria-labelledby="campaign-title">
        <div className="campaign-intro">
          <div className="verification-label"><ShieldCheck size={17} aria-hidden /> Bank-verified contributions</div>
          <h1 id="campaign-title">{data.settings.title}</h1>
          {data.settings.subtitle && <p className="campaign-description">{data.settings.subtitle}</p>}
          <a href="#contributions" className="ledger-primary-link">View contributions <ArrowDown size={17} aria-hidden /></a>
        </div>
        <div className="funding-panel">
          <div className="funding-panel-heading"><span>Amount raised</span><span className="funding-percent">{Math.round(pct * 10) / 10}% of goal</span></div>
          <p className="funding-amount">{formatINR(t.totalPaise)}</p>
          <p className="funding-goal">of {formatINR(data.settings.goalPaise)} goal</p>
          <progress className="funding-progress" value={pct} max={100} aria-label="Fundraising goal progress" />
          <div className="funding-bottom">
            <div><span>Remaining</span><strong>{formatINR(remainingPaise)}</strong></div>
            <div className="funding-status"><ShieldCheck size={19} aria-hidden /> Verified total</div>
          </div>
        </div>
      </section>

      {data.settings.showTopContributors && <ContributorRecognition leaders={topPublicContributors(data.contributions)} theme={data.settings.recognitionTheme} />}

      <dl className="ledger-metrics">
        <div className="ledger-metric metric-peach"><div className="metric-icon"><UsersRound size={20} aria-hidden /></div><div><dt>Contributors</dt><dd>{t.uniqueContributors.toLocaleString("en-IN")}</dd></div></div>
        <div className="ledger-metric metric-lilac"><div className="metric-icon"><HeartHandshake size={20} aria-hidden /></div><div><dt>Contributions</dt><dd>{t.count.toLocaleString("en-IN")}</dd></div></div>
        <div className="ledger-metric metric-yellow"><div className="metric-icon"><Wallet size={20} aria-hidden /></div><div><dt>Raised today</dt><dd>{formatINR(today)}</dd></div></div>
      </dl>

      <section className="daily-section" aria-labelledby="daily-title">
        <div className="ledger-section-heading">
          <div>
            <h2 id="daily-title">Daily fundraising</h2>
            <p>{days.length > 0 && chart[0] && chart.at(-1) ? `${shortDate(chart[0].dateISO)} – ${shortDate(chart.at(-1)!.dateISO)}` : "Your verified daily totals will appear here."}</p>
          </div>
          <span className="section-icon"><CalendarDays size={20} aria-hidden /></span>
        </div>
        {days.length > 0 ? (
          <div>
          <div className="daily-chart" aria-label="Daily contribution totals, starting from the latest day" tabIndex={0}>
            {[...chart].reverse().map((point) => (
              <div key={point.dateISO} className="daily-column">
                <span className="daily-value">{point.recorded ? formatINR(point.totalPaise) : "—"}</span>
                <progress className="daily-bar" max={maxChart} value={point.totalPaise} aria-label={`${shortDate(point.dateISO)}: ${point.recorded ? formatINR(point.totalPaise) : "Not recorded"}`} />
                <span className="daily-date">{shortDate(point.dateISO)}</span>
              </div>
            ))}
          </div>
          <p className="chart-hint">Scroll for earlier days · — means not recorded</p>
          </div>
        ) : (
          <div className="chart-empty">
            <span className="chart-empty-mark"><Wallet size={26} aria-hidden /></span>
            <p>No verified funds to chart yet.</p>
          </div>
        )}
      </section>

      <ContributionHistory days={days} theme={data.settings.recognitionTheme} />

      <footer className="ledger-footer">
        <span className="footer-shield"><ShieldCheck size={22} aria-hidden /></span>
        <div>
          <p className="footer-title">Transparency &amp; privacy</p>
          <p>Only selected, verified fundraiser contributions are listed; unrelated bank transactions stay private. Names are displayed only with consent; otherwise they are masked or anonymous. Bank statements, account numbers, UPI IDs and transaction references are never published.</p>
          {data.settings.lastVerifiedAt && <p className="verified-date">Last verified: {new Date(data.settings.lastVerifiedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })} IST</p>}
        </div>
      </footer>
    </main>
  );
}
