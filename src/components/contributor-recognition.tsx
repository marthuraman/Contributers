import { Crown, Medal, Trophy, HeartHandshake } from "lucide-react";
import { formatINR } from "@/lib/fundraiser/money";
import type { RecognitionTheme } from "@/lib/fundraiser/types";
import type { topPublicContributors } from "@/lib/fundraiser/aggregate";

export function ContributorRecognition({ leaders, theme }: {
  leaders: ReturnType<typeof topPublicContributors>;
  theme: RecognitionTheme;
}) {
  if (!leaders.length) return null;
  return (
    <section className={`recognition-section recognition-${theme}`} aria-labelledby="recognition-title">
      <div className="ledger-section-heading">
        <div><h2 id="recognition-title">A special thank you</h2><p>Top contributors by verified gifts with public name consent.</p></div>
        <span className="recognition-section-icon"><Trophy size={22} aria-hidden /></span>
      </div>
      <ol className="recognition-grid">
        {leaders.map((leader, index) => (
          <li key={index} className={`recognition-card ${leader.rank === 1 ? "recognition-first" : ""}`}>
            <div className="recognition-card-top">
              <span className="recognition-medal">{leader.rank === 1 ? <Crown size={23} aria-hidden /> : <Medal size={21} aria-hidden />}</span>
              <span className="recognition-rank">{leader.rank === 1 ? "Top contributor" : `Rank ${leader.rank}`}</span>
            </div>
            <div className="recognition-person"><span className="recognition-avatar" aria-hidden>{leader.displayName.trim().charAt(0).toUpperCase() || "•"}</span><h3>{leader.displayName}</h3></div>
            <p className="recognition-amount">{formatINR(leader.totalPaise)}</p>
            <p className="recognition-gifts"><HeartHandshake size={15} aria-hidden /> {leader.count} verified {leader.count === 1 ? "gift" : "gifts"}</p>
          </li>
        ))}
      </ol>
      <p className="recognition-note">Every contribution matters, regardless of size. Private gifts are not included in this ranking.</p>
    </section>
  );
}
