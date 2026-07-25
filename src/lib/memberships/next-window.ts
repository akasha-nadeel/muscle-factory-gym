import { addDays, format, parseISO } from "date-fns";
import { computeMembershipWindow } from "./window";

export type NextWindowInput = {
  today: string; // YYYY-MM-DD
  durationDays: number; // positive integer
  latestActiveEndDate: string | null; // YYYY-MM-DD or null
};

export type NextWindowResult = {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (inclusive last day)
};

/**
 * For a new membership being added on `today`:
 *  - If no prior active membership: start = today.
 *  - If prior active membership ends in the future (or today): start = prior.end + 1.
 *  - If prior active membership already ended (before today): start = today.
 *
 * Delegates the end-date maths to `computeMembershipWindow` so both helpers
 * agree on calendar-cycle billing — a 30-day plan ends the day before the
 * next monthly anniversary, keeping the member's renewal day fixed. Passing
 * `prior.end + 1` as `startOn` reproduces the rules above exactly, because
 * that helper clamps any requested start that isn't after today.
 */
export function computeNextMembershipWindow(
  input: NextWindowInput,
): NextWindowResult {
  const startOn = input.latestActiveEndDate
    ? format(addDays(parseISO(input.latestActiveEndDate), 1), "yyyy-MM-dd")
    : undefined;
  return computeMembershipWindow({
    today: input.today,
    durationDays: input.durationDays,
    startOn,
  });
}
