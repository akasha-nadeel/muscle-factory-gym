import { AlertTriangle } from "lucide-react";
import {
  describeMinutesAgo,
  type RecentMembershipPayment,
} from "@/lib/payments/duplicate-guard";

/**
 * Amber heads-up shown in BOTH payment entry points — "Record payment" and
 * the renewal dialog's "Record renewal payment" — when a membership payment
 * for this member was recorded minutes ago.
 *
 * One component so the two surfaces can't drift into saying different things
 * about the same situation. It never blocks: the admin may well be taking a
 * second, genuine payment.
 */
export function DuplicatePaymentWarning({
  recent,
  context,
}: {
  recent: RecentMembershipPayment | null;
  /** Tailors the closing sentence to whichever dialog is showing it. */
  context: "record" | "renew";
}) {
  if (!recent) return null;

  const amount = `LKR ${Number(recent.amountLkr).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;

  return (
    <div
      role="status"
      className="rounded-md border border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2.5 text-sm"
    >
      <div className="flex gap-2">
        <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">
          <div className="font-medium text-amber-800 dark:text-amber-300">
            A membership payment of {amount} was recorded{" "}
            {describeMinutesAgo(recent.minutesAgo)}.
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {context === "renew"
              ? "Only record another payment here if the member handed over money a second time — otherwise untick the box below and just renew."
              : "Only continue if this is a second, separate payment."}
          </p>
        </div>
      </div>
    </div>
  );
}
