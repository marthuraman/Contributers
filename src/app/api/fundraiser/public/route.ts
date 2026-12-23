import { NextResponse } from "next/server";
import { chartSeries, groupByDay, progress, todayTotalPaise, totals } from "@/lib/fundraiser/aggregate";
import { route } from "@/server/http";
import { getStore } from "@/server/fundraiser/store";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const store = getStore();
  const data = await store.load();
  const t = totals(data.contributions);
  const { pct, remainingPaise } = progress(data.settings, t.totalPaise);
  return NextResponse.json({
    settings: {
      title: data.settings.title,
      subtitle: data.settings.subtitle,
      goalPaise: data.settings.goalPaise,
      lastVerifiedAt: data.settings.lastVerifiedAt,
    },
    totals: { ...t, remainingPaise, progressPct: Math.round(pct * 10) / 10, todayPaise: todayTotalPaise(data.contributions) },
    chart: chartSeries(data.contributions),
    days: groupByDay(data.contributions),
    storage: store.mode,
  });
});
