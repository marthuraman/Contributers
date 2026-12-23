import { chartSeries, groupByDay, progress, todayTotalPaise, totals, topPublicContributors } from "@/lib/fundraiser/aggregate";
import { json, route } from "@/server/http";
import { getStore } from "@/server/fundraiser/store";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const store = getStore();
  const data = await store.load(true);
  const t = totals(data.contributions);
  const { pct, remainingPaise } = progress(data.settings, t.totalPaise);
  return json({
    settings: {
      title: data.settings.title,
      subtitle: data.settings.subtitle,
      goalPaise: data.settings.goalPaise,
      lastVerifiedAt: data.settings.lastVerifiedAt,
      showTopContributors: data.settings.showTopContributors,
      recognitionTheme: data.settings.recognitionTheme,
    },
    totals: { totalPaise: t.totalPaise, count: t.count, uniqueContributors: t.uniqueContributors, remainingPaise, progressPct: Math.round(pct * 10) / 10, todayPaise: todayTotalPaise(data.contributions) },
    chart: chartSeries(data.contributions, 14, data.zeroDays),
    topContributors: data.settings.showTopContributors ? topPublicContributors(data.contributions) : [],
    days: groupByDay(data.contributions, data.settings.showTopContributors, data.zeroDays),
    storage: store.mode,
  });
});
