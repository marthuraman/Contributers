/** A zero-collection record represents a calendar day, not a bank transaction. */
export const MAX_ZERO_DAY_RANGE = 366;

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value && value >= "1900-01-01";
}

export function collectionDateRange(start: string, end: string, today: string): string[] | null {
  if (!isCalendarDate(start) || !isCalendarDate(end) || start > end || end > today) return null;
  const cursor = new Date(`${start}T00:00:00Z`);
  const days: string[] = [];
  while (cursor.toISOString().slice(0, 10) <= end) {
    if (days.length === MAX_ZERO_DAY_RANGE) return null;
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export interface ZeroDayResult {
  added: number;
  removed: number;
  alreadyRecorded: number;
  skippedWithContributions: number;
}
