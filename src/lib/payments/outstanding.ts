import {
  countCyclesElapsed,
  type CyclePeriod,
} from "./next-due";

export type PaymentForOutstanding = {
  id: string;
  amountLkr: string; // numeric string from Drizzle
  kind: "membership" | "admission";
  status: "pending" | "succeeded" | "failed" | "refunded";
  membershipId: string | null;
};

/** Optional context for cycle-aware (recurring) outstanding. */
export type CycleContext = {
  startDate: string; // YYYY-MM-DD, when the membership started
  today: string; // YYYY-MM-DD
  cyclePeriod: CyclePeriod;
};

/**
 * Outstanding = expectedTotal - sum(payments where kind='membership',
 * status IN ('succeeded', 'refunded'), membershipId matches).
 * Clamped to >= 0. Refunds contribute via their negative amountLkr.
 *
 * When `cycleContext` is provided, the membership is treated as recurring:
 * expectedTotal = planPrice * cycles_elapsed_so_far. So a monthly plan
 * starting May 23 with one payment of 4500 shows:
 *   - May 23 → Jun 22: cycles=1, expected=4500, outstanding=0 (Settled)
 *   - Jun 23 → Jul 22: cycles=2, expected=9000, outstanding=4500
 *   - Jul 23 → Aug 22: cycles=3, expected=13500, outstanding=9000
 *
 * Without `cycleContext` the original single-cycle math applies
 * (planPrice - paid) — preserves backward compat for tests.
 */
export function computeOutstanding(input: {
  planPriceLkr: string;
  payments: PaymentForOutstanding[];
  membershipId: string;
  cycleContext?: CycleContext;
}): string {
  const planPrice = Number(input.planPriceLkr);
  const paid = input.payments
    .filter(
      (p) =>
        p.kind === "membership" &&
        p.membershipId === input.membershipId &&
        (p.status === "succeeded" || p.status === "refunded"),
    )
    .reduce((sum, p) => sum + Number(p.amountLkr), 0);
  const cycles = input.cycleContext
    ? Math.max(
        1,
        countCyclesElapsed({
          membershipStart: input.cycleContext.startDate,
          cyclePeriod: input.cycleContext.cyclePeriod,
          today: input.cycleContext.today,
        }),
      )
    : 1;
  const expectedTotal = planPrice * cycles;
  const outstanding = expectedTotal - paid;
  return (outstanding > 0 ? outstanding : 0).toFixed(2);
}

/**
 * "Settled" = nothing owed on the current cycle up to today.
 *
 * When this is true, any further membership payment can only be for a FUTURE
 * cycle — so recording it against the current membership would strand the
 * money on a cycle that's already paid, exactly the mistake that had to be
 * unpicked by hand on the live site. The Record-payment button uses this to
 * divert the admin to Renew instead.
 *
 * Deliberately lives next to the maths that produces the number, so the
 * button's gate and the figure on screen can never disagree.
 *
 * `null` means the member has no active membership at all — a different case,
 * already handled by the payment form (which falls back to admission-only).
 */
export function isSettledForCurrentCycle(
  outstandingLkr: string | null,
): boolean {
  if (outstandingLkr === null) return false;
  const raw = outstandingLkr.trim();
  // `Number("")` is 0, not NaN — without this an empty/whitespace value would
  // read as "settled" and lock the admin out of the only way to take money.
  // This gate fails OPEN: anything it can't read lets the payment form through.
  if (raw === "") return false;
  const n = Number(raw);
  return Number.isFinite(n) && n <= 0;
}
