/**
 * The key that links a refund row back to the payment it reverses.
 *
 * Most payments here are cash and carry no reference, so we fall back to the
 * original payment's UUID. That keeps every refund row uniquely tied to one
 * original and lets the `payments_refund_per_original_unique` partial index
 * (drizzle/0010) enforce one-refund-per-original at the DB level.
 *
 * BOTH sides must use this: the server when inserting the refund row, and the
 * payments table when deciding whether a row still offers a Refund button.
 * They were computed differently once — the table checked `reference` alone,
 * which is NULL for cash — so already-refunded cash payments kept showing a
 * live Refund button and the admin got "already been refunded" on click.
 */
export type RefundKeyable = { id: string; reference: string | null };

export function refundKeyFor(payment: RefundKeyable): string {
  // `||` (not `??`) so an empty-string reference also falls back to the id.
  return payment.reference || payment.id;
}

/**
 * Has this payment already been reversed?
 *
 * `refundedKeys` is the set of `reference` values carried by existing rows
 * with status='refunded' — i.e. the refund keys of the originals they reverse.
 */
export function isAlreadyRefunded(
  payment: RefundKeyable,
  refundedKeys: ReadonlySet<string>,
): boolean {
  return refundedKeys.has(refundKeyFor(payment));
}
