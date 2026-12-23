import { maskName, publicDisplayName } from "./parse";
import { isCalendarDate } from "./zero-days";
import type {
  Contribution, ContributorSummary, DayGroup, FundraiserSettings, PublicContribution, PublicLeader,
} from "./types";

/** Only verified, incoming, non-refund rows ever count publicly. */
export function verifiedContributions(all: Contribution[]): Contribution[] {
  return all.filter((c) => c.status === "verified" && c.direction === "credit" && !c.isRefund);
}

export function toPublic(c: Contribution, repeatKeys: Set<string>): PublicContribution {
  return {
    id: c.id,
    dateISO: c.dateISO,
    time: c.time,
    amountPaise: c.amountPaise,
    method: c.method,
    displayName: publicDisplayName(c),
    isRepeat: c.senderKey ? repeatKeys.has(c.senderKey) : false,
  };
}

export function repeatKeysFor(list: Contribution[]): Set<string> {
  const counts = new Map<string, number>();
  for (const c of list) if (c.senderKey) counts.set(c.senderKey, (counts.get(c.senderKey) ?? 0) + 1);
  return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k));
}

export function groupByDay(all: Contribution[], includeLeaders = false, zeroDays: string[] = []): DayGroup[] {
  const verified = verifiedContributions(all);
  const repeats = repeatKeysFor(verified);
  const byDay = new Map<string, DayGroup>();
  const dailyRows = new Map<string, Contribution[]>();
  for (const c of [...verified].sort((a, b) => b.dateISO.localeCompare(a.dateISO) || (b.time ?? "").localeCompare(a.time ?? ""))) {
    const group = byDay.get(c.dateISO) ?? { dateISO: c.dateISO, totalPaise: 0, count: 0, contributions: [] };
    group.contributions.push(toPublic(c, repeats));
    group.totalPaise += c.amountPaise;
    group.count += 1;
    byDay.set(c.dateISO, group);
    if (includeLeaders) { const rows = dailyRows.get(c.dateISO) ?? []; rows.push(c); dailyRows.set(c.dateISO, rows); }
  }
  for (const dateISO of zeroDays) {
    if (isCalendarDate(dateISO) && !byDay.has(dateISO)) byDay.set(dateISO, { dateISO, totalPaise: 0, count: 0, contributions: [], zeroCollection: true });
  }
  const maskedKeys = includeLeaders ? privateNameKeys(verified) : new Set<string>();
  const sorted = [...byDay.values()].sort((a, b) => b.dateISO.localeCompare(a.dateISO));
  const start = sorted.at(-1)?.dateISO;
  return sorted.map((day) => ({
    ...day,
    dayNumber: start ? Math.round((Date.parse(day.dateISO) - Date.parse(start)) / 86400000) + 1 : undefined,
    ...(includeLeaders ? { topContributors: topPublicContributors(dailyRows.get(day.dateISO) ?? [], 3, maskedKeys) } : {}),
  }));
}

export function totals(all: Contribution[]) {
  const verified = verifiedContributions(all);
  return {
    totalPaise: verified.reduce((sum, c) => sum + c.amountPaise, 0),
    count: verified.length,
    uniqueContributors: new Set(verified.map((c) => c.senderKey ?? `anon:${c.id}`)).size,
    refundsPaise: all.filter((c) => c.status === "refund").reduce((s, c) => s + c.amountPaise, 0),
    pendingCount: all.filter((c) => c.status === "pending").length,
    excludedCount: all.filter((c) => c.status === "excluded").length,
  };
}

export function contributors(all: Contribution[]): ContributorSummary[] {
  const verified = verifiedContributions(all);
  const byKey = new Map<string, ContributorSummary>();
  for (const c of verified) {
    const key = c.senderKey ?? `anon:${c.id}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalPaise += c.amountPaise;
      existing.lastDateISO = c.dateISO < existing.lastDateISO ? existing.lastDateISO : c.dateISO;
      existing.firstDateISO = c.dateISO > existing.firstDateISO ? existing.firstDateISO : c.dateISO;
    } else {
      byKey.set(key, {
        senderKey: key,
        displayName: publicDisplayName(c),
        count: 1,
        totalPaise: c.amountPaise,
        firstDateISO: c.dateISO,
        lastDateISO: c.dateISO,
        isRepeat: false,
      });
    }
  }
  const list = [...byKey.values()];
  for (const item of list) item.isRepeat = item.count > 1;
  return list.sort((a, b) => b.totalPaise - a.totalPaise || b.count - a.count);
}

/** Contributors who gave more than once — the repeat-donor view. */
export function repeatContributors(all: Contribution[]): ContributorSummary[] {
  return contributors(all).filter((c) => c.isRepeat);
}

/**
 * Possible matches that are NOT auto-merged: different keys sharing a rare
 * token (e.g. "NAGIREDDI" vs "NAGIREDDIGARI HARSHITHA"). The admin decides.
 */
export function possibleMatches(all: Contribution[]): Array<[ContributorSummary, ContributorSummary]> {
  const list = contributors(all).filter((c) => !c.senderKey.startsWith("anon:"));
  const pairs: Array<[ContributorSummary, ContributorSummary]> = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]; const b = list[j];
      if (!a || !b) continue;
      const tokensA = new Set(a.senderKey.toUpperCase().split(/\s+/));
      const shared = b.senderKey.toUpperCase().split(/\s+/).filter((t) => tokensA.has(t) && t.length > 3);
      const prefixMatch = a.senderKey.startsWith(b.senderKey) || b.senderKey.startsWith(a.senderKey);
      if (shared.length >= 1 && prefixMatch) pairs.push([a, b]);
    }
  }
  return pairs;
}

export function chartSeries(all: Contribution[], days = 14, zeroDays: string[] = []) {
  const groups = groupByDay(all, false, zeroDays);
  const byDate = new Map(groups.map((g) => [g.dateISO, g.totalPaise]));
  const out: Array<{ dateISO: string; totalPaise: number; recorded: boolean }> = [];
  const today = new Date(`${istTodayISO()}T12:00:00Z`);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const iso = d.toISOString().slice(0, 10);
    out.push({ dateISO: iso, totalPaise: byDate.get(iso) ?? 0, recorded: byDate.has(iso) });
  }
  // If the data is older than the window (e.g. a December statement viewed later),
  // fall back to the actual contribution days so the chart is never empty.
  if (out.every((p) => !p.recorded) && groups.length) {
    return groups.slice(0, days).reverse().map((g) => ({ dateISO: g.dateISO, totalPaise: g.totalPaise, recorded: true }));
  }
  return out;
}

export function istTodayISO(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function todayTotalPaise(all: Contribution[]): number {
  const today = istTodayISO();
  return verifiedContributions(all).filter((c) => c.dateISO === today).reduce((s, c) => s + c.amountPaise, 0);
}

export function progress(settings: FundraiserSettings, totalPaise: number) {
  const pct = settings.goalPaise > 0 ? Math.min(100, (totalPaise / settings.goalPaise) * 100) : 0;
  return { pct, remainingPaise: Math.max(0, settings.goalPaise - totalPaise) };
}

export { maskName };

/** Full names are public only if every verified gift for that identity permits it.
 * Apply the same conservative rule to daily and all-time recognition; no raw keys leave this helper.
 */
function privateNameKeys(all: Contribution[]): Set<string> {
  return new Set(all.filter((c) => !c.consent || !c.senderName?.trim()).map((c) => c.senderKey ?? `anon:${c.id}`));
}

export function topPublicContributors(all: Contribution[], limit = 3, maskedKeys?: Set<string>): PublicLeader[] {
  const eligible = verifiedContributions(all);
  const masked = maskedKeys ?? privateNameKeys(eligible);
  const grouped = contributors(eligible);
  // Any mixed-consent identity must stay masked even when the earliest gift consented.
  const names = new Map(eligible.filter((c) => c.senderName).map((c) => [c.senderKey ?? `anon:${c.id}`, c.senderName]));
  const sorted = grouped.sort((a, b) => b.totalPaise - a.totalPaise || b.count - a.count || a.senderKey.localeCompare(b.senderKey)).slice(0, limit);
  let rank = 0;
  return sorted.map((c, i) => {
    if (i === 0 || sorted[i - 1]?.totalPaise !== c.totalPaise) rank = i + 1;
    const displayName = masked.has(c.senderKey) ? maskName(names.get(c.senderKey) ?? null) : c.displayName;
    return { rank, displayName, totalPaise: c.totalPaise, count: c.count };
  });
}
