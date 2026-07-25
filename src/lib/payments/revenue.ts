/**
 * Which payment rows count toward money actually taken.
 *
 * A refund is stored as a SEPARATE row with a negative `amountLkr` and
 * status='refunded'; the original 'succeeded' row is deliberately preserved
 * for the audit trail. So every revenue figure must sum BOTH statuses —
 * filtering to 'succeeded' alone counts refunded money as income forever.
 *
 * The reports page, the CSV export and `computeOutstanding` always did this
 * correctly. The dashboard revenue cards, the member "Total paid" card and
 * the member's portal total did not, so after any refund the Dashboard and
 * Reports pages disagreed about the same month's revenue.
 *
 * Import these rather than re-writing the filter at each call site.
 */
export type PaymentStatusLike =
  | "pending"
  | "succeeded"
  | "failed"
  | "refunded";

/** For Drizzle: `inArray(payments.status, REVENUE_STATUSES)`. */
export const REVENUE_STATUSES: PaymentStatusLike[] = ["succeeded", "refunded"];

export type RevenueRow = { amountLkr: string; status: PaymentStatusLike };

/** In-memory equivalent of the `REVENUE_STATUSES` filter. */
export function isRevenueRow(row: { status: PaymentStatusLike }): boolean {
  return row.status === "succeeded" || row.status === "refunded";
}

/**
 * Net of refunds, because refund rows carry a negative amount.
 * Returns a plain number — callers format it.
 */
export function sumNetRevenue(rows: RevenueRow[]): number {
  return rows
    .filter(isRevenueRow)
    .reduce((sum, r) => sum + Number(r.amountLkr), 0);
}
