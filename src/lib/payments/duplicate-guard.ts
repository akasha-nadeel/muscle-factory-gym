/**
 * Warns when a second membership payment is about to be recorded moments
 * after the first one.
 *
 * The live failure this exists for: an admin recorded a payment at 09:36 via
 * "Record payment", then two minutes later opened "Renew membership", whose
 * dialog pre-ticks "Record renewal payment" and pre-fills the plan price.
 * One handover of cash became two payment rows, on two different membership
 * cycles, and the duplicate then had to be refunded by hand. The two entry
 * points know nothing about each other, so nothing warned.
 *
 * This is deliberately a WARNING, never a block. Taking two genuine payments
 * from one member in half an hour is unusual but legitimate (a partial
 * payment topped up, say), and the admin is the one who knows.
 *
 * Admission fees are ignored — a joining fee recorded alongside the first
 * membership payment is the normal signup flow, not a duplicate.
 */
export const DUPLICATE_WINDOW_MINUTES = 30;

export type PaymentForDuplicateCheck = {
  amountLkr: string;
  kind: "membership" | "admission";
  status: "pending" | "succeeded" | "failed" | "refunded";
  paidAt: string | Date;
};

export type RecentMembershipPayment = {
  amountLkr: string;
  /** ISO string, so it survives the server → client props boundary. */
  paidAt: string;
  minutesAgo: number;
};

/** Whole minutes between two instants. Never negative. */
export function minutesBetween(
  earlier: string | Date,
  later: string | Date,
): number {
  const a = earlier instanceof Date ? earlier : new Date(earlier);
  const b = later instanceof Date ? later : new Date(later);
  const diff = b.getTime() - a.getTime();
  if (!Number.isFinite(diff) || diff < 0) return 0;
  return Math.floor(diff / 60_000);
}

/**
 * The most recent succeeded membership payment, but only if it landed inside
 * the duplicate window. Returns null otherwise — callers render nothing.
 *
 * `now` is passed in rather than read from the clock so the decision stays
 * deterministic and testable, and so the SERVER owns it (a wrong client clock
 * can't suppress or fake the warning).
 */
export function findRecentMembershipPayment(
  payments: PaymentForDuplicateCheck[],
  now: string | Date,
  windowMinutes: number = DUPLICATE_WINDOW_MINUTES,
): RecentMembershipPayment | null {
  let best: { row: PaymentForDuplicateCheck; minutesAgo: number } | null = null;

  for (const p of payments) {
    if (p.kind !== "membership" || p.status !== "succeeded") continue;
    const minutesAgo = minutesBetween(p.paidAt, now);
    if (minutesAgo > windowMinutes) continue;
    // A payment dated in the future clamps to 0 in minutesBetween, so it
    // still counts as "just now" rather than being silently skipped.
    if (!best || minutesAgo < best.minutesAgo) best = { row: p, minutesAgo };
  }

  if (!best) return null;
  const paidAt =
    best.row.paidAt instanceof Date
      ? best.row.paidAt.toISOString()
      : new Date(best.row.paidAt).toISOString();
  return {
    amountLkr: best.row.amountLkr,
    paidAt,
    minutesAgo: best.minutesAgo,
  };
}

/** "just now" / "2 minutes ago" / "1 minute ago" — shared by both dialogs. */
export function describeMinutesAgo(minutesAgo: number): string {
  if (minutesAgo <= 0) return "just now";
  if (minutesAgo === 1) return "1 minute ago";
  return `${minutesAgo} minutes ago`;
}
