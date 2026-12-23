import type { EndingPeriod } from "@cardealer/contracts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Midnight at the start of `now`'s day, in Ghana time (UTC, no daylight saving). */
const startOfDay = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);
/** The last millisecond before `date`: end-of-period times are inclusive. */
const justBefore = (date: Date) => new Date(date.getTime() - 1);

/** End times of the period `when`, from `now` on. `from` is null when the period starts now. */
export function endingRange(
  period: EndingPeriod,
  amount: number | null,
  now: Date,
): { from: Date | null; by: Date } | null {
  const today = startOfDay(now);
  // Weeks run Monday to Sunday: days since this week's Monday.
  const sinceMonday = (today.getUTCDay() + 6) % 7;
  const nextMonday = addDays(today, 7 - sinceMonday);
  const later = (start: Date) => (start > now ? start : null);

  switch (period) {
    case "TODAY":
      return { from: null, by: justBefore(addDays(today, 1)) };
    case "TOMORROW":
      return { from: addDays(today, 1), by: justBefore(addDays(today, 2)) };
    case "THIS_WEEK":
      return { from: null, by: justBefore(nextMonday) };
    case "THIS_WEEKEND":
      return { from: later(addDays(nextMonday, -2)), by: justBefore(nextMonday) };
    case "NEXT_WEEK":
      return { from: nextMonday, by: justBefore(addDays(nextMonday, 7)) };
    case "THIS_MONTH":
      return { from: null, by: justBefore(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))) };
    case "WITHIN_HOURS":
      return amount === null ? null : { from: null, by: new Date(now.getTime() + amount * HOUR) };
    case "WITHIN_DAYS":
      return amount === null ? null : { from: null, by: new Date(now.getTime() + amount * DAY) };
  }
}
