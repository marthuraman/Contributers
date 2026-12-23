import { Crown, Medal, Trophy, HeartHandshake } from "lucide-react";
import { formatINR } from "@/lib/fundraiser/money";
import type { PublicLeader, RecognitionTheme } from "@/lib/fundraiser/types";

export function ContributorRecognition({ leaders, theme }: {
  leaders: PublicLeader[];
  theme: RecognitionTheme;
}) {
  return (
    <section className={`recognition-section recognition-${theme}`} aria-labelledby="recognition-title">
      <div className="ledger-section-heading">
        <div><h2 id="recognition-title">Top contributors</h2><p>All-time ranking by verified contributions.</p></div>
        <span className="recognition-section-icon"><Trophy size={22} aria-hidden /></span>
      </div>
      {leaders.length === 0 ? <p className="recognition-note">Your first verified contributions will appear here after you publish the statement.</p> : <ol className="recognition-grid">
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
      </ol>}
      <p className="recognition-note">Every gift matters. Names are masked unless the contributor has consented.</p>
    </section>
  );
}
