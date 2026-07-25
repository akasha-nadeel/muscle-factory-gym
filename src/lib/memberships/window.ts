import { addDays, addMonths, format, parseISO } from "date-fns";

export type WindowInput = {
  today: string; // YYYY-MM-DD
  durationDays: number; // positive integer
  startOn?: string; // YYYY-MM-DD, optional; clamped to >= today
};

export type WindowResult = {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive last day)
};

/**
 * Plans store a duration in days, but the gym bills on calendar cycles: a
 * member who joins on the 2nd should renew on the 2nd, every month, forever.
 *
 * A fixed 30-day window can't hold that anchor, because calendar months are
 * 28-31 days. Each renewal starts the day after the previous ends, so the
 * anchor walked backwards a little every cycle:
 *
 *   Jul 2 → Jul 31   (next starts Aug 1)
 *   Aug 1 → Aug 30   (next starts Aug 31)
 *   Aug 31 → Sep 29  (next starts Sep 30)
 *
 * — about 11 days of drift a year, for every member. It also opened a gap:
 * the membership expired Jul 31 while the payment wasn't due until Aug 2, so
 * a fully-paid member was locked out of the kiosk for a day.
 *
 * So a duration that plainly stands for a calendar cycle is treated as one,
 * and the window ends the day before the next anniversary. Anything else
 * (a 1-day Daily Pass, a custom 45-day plan) keeps exact-day arithmetic.
 *
 * Returns null when the duration isn't a recognised calendar cycle.
 */
function calendarCycleMonths(durationDays: number): number | null {
  if (durationDays >= 28 && durationDays <= 31) return 1;
  if (durationDays >= 89 && durationDays <= 92) return 3;
  if (durationDays >= 180 && durationDays <= 184) return 6;
  if (durationDays >= 365 && durationDays <= 366) return 12;
  return null;
}

export function computeMembershipWindow(input: WindowInput): WindowResult {
  if (!Number.isInteger(input.durationDays) || input.durationDays < 1) {
    throw new Error("durationDays must be a positive integer");
  }
  const todayDate = parseISO(input.today);
  let startDate = todayDate;
  if (input.startOn) {
    const requested = parseISO(input.startOn);
    if (requested > todayDate) startDate = requested;
  }

  const cycleMonths = calendarCycleMonths(input.durationDays);
  // Calendar cycle: end the day before the next anniversary, so the following
  // membership starts exactly on it. Note date-fns clamps a short month
  // (Jan 31 + 1 month = Feb 28), so a member who joins on the 31st settles
  // onto the 28th — unavoidable, since there is no Feb 31.
  // Exact-day fallback is inclusive: a 1-day plan starting today ends today.
  const endDate = cycleMonths
    ? addDays(addMonths(startDate, cycleMonths), -1)
    : addDays(startDate, input.durationDays - 1);

  return {
    startDate: format(startDate, "yyyy-MM-dd"),
    endDate: format(endDate, "yyyy-MM-dd"),
  };
}
