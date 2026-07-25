"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCcw,
  RotateCcw,
} from "lucide-react";
import {
  recordPayment,
  undoRecentPayment,
  type PaymentActionResult,
} from "@/app/admin/payments/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UndoCountdownRing } from "@/components/admin/undo-countdown-ring";
import { DuplicatePaymentWarning } from "@/components/admin/duplicate-payment-warning";
import type { RecentMembershipPayment } from "@/lib/payments/duplicate-guard";
import { isSettledForCurrentCycle } from "@/lib/payments/outstanding";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type PaymentContext = {
  outstandingLkr: string | null;
  nextPaymentDue: string | null;
  planPriceLkr: string | null;
  planName: string | null;
  /** End date of the member's currently-active membership (YYYY-MM-DD).
   * Used elsewhere for the upfront renewal safeguard confirmation. */
  currentEndDate: string | null;
  lastPayment: {
    amountLkr: string;
    paidAt: string;
    method: "cash" | "bank_transfer" | "payhere";
    kind: "membership" | "admission";
  } | null;
  /** The single succeeded admission payment, if one exists. The DB enforces
   * uniqueness via a partial index, so this is at most one row. */
  admissionPaid: { amountLkr: string; paidAt: string } | null;
  /** Set when a membership payment landed in the last 30 minutes — drives
   * the duplicate heads-up. Null the rest of the time. */
  recentMembershipPayment: RecentMembershipPayment | null;
};

/**
 * Shared payment form. Used by:
 *  - the dashboard "Record payment" modal (member chosen in a picker)
 *  - the member detail page button (single member context)
 *
 * Self-contained: manages its own amount/kind state, fetches the member's
 * payment context on mount, and renders the outstanding panel + quick-fill
 * pill inside the form so both surfaces look the same.
 *
 * Reset behavior: the parent should pass `key={memberId}` when the member
 * can change inside the same dialog (the dashboard modal does this) so the
 * form remounts with fresh state.
 */
export function RecordPaymentForm({
  memberId,
  currentMembershipId,
  initialOutstandingLkr,
  successToastName,
  onSuccess,
  onCancel,
}: {
  memberId: string;
  currentMembershipId: string | null;
  /** The member's current-cycle dues, when the caller already knows them —
   * the dashboard picker and the member page both do. Lets the settled guard
   * decide on the first paint instead of after a round trip, so an
   * actionable form never flashes up for a member who owes nothing.
   * Omit (undefined) when genuinely unknown; null means "no active plan". */
  initialOutstandingLkr?: string | null;
  /** Member name shown in the success toast — improves clarity when the
   * admin processes several payments back-to-back from the dashboard. */
  successToastName?: string;
  onSuccess?: () => void;
  /** When provided, a Cancel button is shown in the footer. */
  onCancel?: () => void;
}) {
  const hasMembership = currentMembershipId !== null;
  const [kind, setKind] = useState<"membership" | "admission">(
    hasMembership ? "membership" : "admission",
  );
  const [amount, setAmount] = useState("");
  const [ctx, setCtx] = useState<PaymentContext | null>(null);
  const [ctxLoading, setCtxLoading] = useState(true);

  // Fetch payment context (outstanding, next due, last payment) on mount.
  useEffect(() => {
    let cancelled = false;
    setCtxLoading(true);
    setCtx(null);
    fetch(`/api/admin/members/${memberId}/payment-context`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: PaymentContext | null) => {
        if (!cancelled) {
          setCtx(json);
          setCtxLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setCtxLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  const action = recordPayment.bind(null, {
    memberId,
    membershipId: kind === "membership" ? currentMembershipId : null,
  });
  const [state, dispatch, pending] = useActionState<
    PaymentActionResult | undefined,
    FormData
  >(action, undefined);

  // Guard so the success/error toast fires exactly once per state object.
  // Without this, a parent re-render (triggered by onSuccess() closing
  // the dialog) creates a new onSuccess function reference → effect deps
  // change → effect re-runs → duplicate toast on screen.
  const handledStateRef = useRef<PaymentActionResult | undefined>(undefined);

  useEffect(() => {
    if (!state || handledStateRef.current === state) return;
    handledStateRef.current = state;

    if (state.ok) {
      // Capture the just-created paymentId for the Undo action. When
      // present, the success toast offers a 10-second window to delete
      // the row outright (handles "I clicked Record on the wrong amount /
      // wrong member" mistakes). After that, the regular Refund flow
      // takes over.
      const paymentId = state.paymentId;
      toast.success(
        successToastName
          ? `Payment recorded for ${successToastName}`
          : "Payment recorded",
        paymentId
          ? {
              duration: 10_000,
              // Replace the default check icon with a draining countdown
              // ring — the admin sees how much undo time is left at a
              // glance instead of having to mentally race the toast.
              icon: <UndoCountdownRing />,
              action: {
                label: "Undo",
                onClick: async () => {
                  const r = await undoRecentPayment(paymentId);
                  if (r.ok) {
                    toast.success("Payment undone");
                  } else if (!r.ok) {
                    toast.error(r.error);
                  }
                },
              },
            }
          : undefined,
      );
      onSuccess?.();
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state, successToastName, onSuccess]);

  const fieldErr = (k: "amountLkr" | "method" | "kind") =>
    state && !state.ok && state.errors ? state.errors[k] : undefined;

  const showOutstanding = kind === "membership" && hasMembership;
  const admissionAlreadyPaid =
    kind === "admission" && ctx?.admissionPaid != null;
  // Backstop for the same rule the member page enforces before this form even
  // opens: a settled member can only be paying for the NEXT cycle, and money
  // recorded here would attach to the current (already-paid) one. The
  // dashboard modal has no Renew button to divert to, so it links out to the
  // member's page. Also covers the member page if the balance was cleared
  // between the page rendering and this form being opened.
  // Prefer the freshly-fetched balance, fall back to what the caller passed in.
  const knownOutstandingLkr = ctx
    ? ctx.outstandingLkr
    : (initialOutstandingLkr ?? null);
  const membershipSettled =
    kind === "membership" &&
    hasMembership &&
    isSettledForCurrentCycle(knownOutstandingLkr);
  // True once we can trust the balance — either it arrived, or the caller
  // supplied it. Until then the form must not be rendered: it was appearing
  // fully usable (amount + submit) while "Loading balance…" was still showing,
  // so a quick click could push a payment past a guard that hadn't loaded.
  const balanceKnown = ctx !== null || initialOutstandingLkr !== undefined;
  const outstanding =
    knownOutstandingLkr !== null ? Number(knownOutstandingLkr) : null;

  // Hold the form back until the balance is known. Rendering a live amount
  // field and submit button first, then swapping in a guard, is how a settled
  // member could still be charged by a fast click.
  if (!balanceKnown) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
          Loading balance…
        </div>
        <div className="h-9 rounded-md bg-muted/30 animate-pulse" />
        <div className="h-9 rounded-md bg-muted/30 animate-pulse" />
        {onCancel && (
          <div className="flex justify-end pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    );
  }

  // Collapsed state — when admission is already paid, the form fields are
  // irrelevant (the DB unique index will reject any submission anyway).
  // Show only the status panel + Kind toggle + Close, no form fields.
  if (admissionAlreadyPaid) {
    return (
      <div className="space-y-4">
        <AdmissionStatusPanel
          loading={false}
          admissionPaid={ctx?.admissionPaid ?? null}
        />

        {/* Kind toggle still rendered so admin can switch back to
            Membership without closing the dialog (handy when picking the
            wrong tab by mistake). */}
        {hasMembership && (
          <div className="space-y-1.5">
            <Label>Kind</Label>
            <div
              role="radiogroup"
              aria-label="Payment kind"
              className="inline-flex w-full sm:w-auto rounded-md border p-0.5 bg-muted/40 text-xs"
            >
              <KindTab
                label="Membership"
                active={false}
                onSelect={() => setKind("membership")}
              />
              <KindTab
                label="Admission"
                active={true}
                onSelect={() => setKind("admission")}
              />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          {onCancel && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
            >
              Close
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (membershipSettled) {
    return (
      <div className="space-y-4">
        {/* Read at a front desk with a member waiting: the state has to land
            in one glance, so it's a short headline at size rather than a
            paragraph the admin will skip. */}
        <div className="rounded-md border border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="text-lg font-semibold text-emerald-700 dark:text-emerald-400">
              No dues this month
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1.5">
            Next month&apos;s payment goes through{" "}
            <span className="font-medium text-foreground">Renew</span>.
          </p>
        </div>

        {/* Kind toggle stays so the admin can switch to a joining fee without
            closing the dialog. */}
        <div className="space-y-1.5">
          <Label>Kind</Label>
          <div
            role="radiogroup"
            aria-label="Payment kind"
            className="inline-flex w-full sm:w-auto rounded-md border p-0.5 bg-muted/40 text-xs"
          >
            <KindTab label="Membership" active onSelect={() => {}} />
            <KindTab
              label="Admission"
              active={false}
              onSelect={() => setKind("admission")}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          {/* Lands on the member page with the renewal dialog already open —
              `?renew=1` is picked up there. Green to match the Renew
              affordance everywhere else, so it reads as the same action. */}
          <Button
            size="sm"
            render={<Link href={`/admin/members/${memberId}?renew=1`} />}
            className="bg-emerald-500 hover:bg-emerald-600 text-white"
          >
            <RefreshCcw className="size-3.5" />
            Renew membership
            <ArrowRight className="size-3.5" />
          </Button>
          {onCancel && (
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Close
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <form action={dispatch} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />

      {/* Heads-up when a membership payment landed minutes ago — the most
          common way a single cash handover became two rows. */}
      {kind === "membership" && (
        <DuplicatePaymentWarning
          recent={ctx?.recentMembershipPayment ?? null}
          context="record"
        />
      )}

      {/* Outstanding panel — only when recording a membership payment. */}
      {showOutstanding && (
        <OutstandingPanel
          // Never "loading" by this point — the form only renders once the
          // balance is known. The next-due / last-paid detail lines fill in
          // when the fetch lands.
          loading={!balanceKnown}
          outstanding={outstanding}
          nextPaymentDue={ctx?.nextPaymentDue ?? null}
          lastPayment={ctx?.lastPayment ?? null}
          onUseFullAmount={(v) => setAmount(v)}
        />
      )}

      {/* Admission status panel — shown when admin picks Admission and
          the fee hasn't been recorded yet (the already-paid case short-
          circuits above). */}
      {kind === "admission" && (
        <AdmissionStatusPanel
          loading={ctxLoading}
          admissionPaid={ctx?.admissionPaid ?? null}
        />
      )}

      {/* Kind — segmented control. Admission tab is always available; the
          Membership tab is disabled when the member has no active plan. */}
      <div className="space-y-1.5">
        <Label>Kind</Label>
        <div
          role="radiogroup"
          aria-label="Payment kind"
          className="inline-flex w-full sm:w-auto rounded-md border p-0.5 bg-muted/40 text-xs"
        >
          <KindTab
            label="Membership"
            active={kind === "membership"}
            disabled={!hasMembership}
            onSelect={() => hasMembership && setKind("membership")}
          />
          <KindTab
            label="Admission"
            active={kind === "admission"}
            onSelect={() => setKind("admission")}
          />
        </div>
        {!hasMembership && (
          <p className="text-xs text-muted-foreground">
            This member has no active plan — only an admission (joining) fee
            can be recorded here.
          </p>
        )}
        {fieldErr("kind") && (
          <p className="text-destructive text-sm">{fieldErr("kind")}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="amountLkr">Amount (LKR)</Label>
        <Input
          id="amountLkr"
          name="amountLkr"
          type="number"
          min="0"
          step="0.01"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {fieldErr("amountLkr") && (
          <p className="text-destructive text-sm">{fieldErr("amountLkr")}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="method">Method</Label>
        <select
          id="method"
          name="method"
          className="h-9 border rounded-md px-2 text-sm bg-background w-full"
          defaultValue="cash"
        >
          <option value="cash">Cash</option>
          <option value="bank_transfer">Bank transfer</option>
        </select>
        {fieldErr("method") && (
          <p className="text-destructive text-sm">{fieldErr("method")}</p>
        )}
      </div>

      {/* Reference / Notes inputs removed — the gym takes cash and never
          filled them in, so they were two extra fields between the admin and
          the one button that matters. The columns still exist and the actions
          still accept them: an omitted field arrives as "" and validates to
          null, exactly as an empty input did. */}

      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={pending}
          >
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          size="sm"
          // Block submit when admission is already paid — the DB unique
          // index would reject it anyway; we save the admin a failed click.
          disabled={
            pending ||
            (kind === "admission" && ctx?.admissionPaid !== null && ctx?.admissionPaid !== undefined)
          }
          className="bg-emerald-500 hover:bg-emerald-600 text-white disabled:bg-emerald-500/50 disabled:text-white disabled:opacity-100"
        >
          {pending ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Recording…
            </>
          ) : (
            "Record payment"
          )}
        </Button>
      </div>
    </form>
  );
}

function KindTab({
  label,
  active,
  disabled,
  onSelect,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex-1 sm:flex-initial px-3 py-1.5 rounded-[5px] transition-colors text-sm",
        active
          ? "bg-foreground text-background shadow-sm"
          : "text-muted-foreground hover:text-foreground",
        disabled && "opacity-40 cursor-not-allowed",
      )}
    >
      {label}
    </button>
  );
}

function OutstandingPanel({
  loading,
  outstanding,
  nextPaymentDue,
  lastPayment,
  onUseFullAmount,
}: {
  loading: boolean;
  outstanding: number | null;
  nextPaymentDue: string | null;
  lastPayment: PaymentContext["lastPayment"];
  onUseFullAmount: (amount: string) => void;
}) {
  if (loading) {
    return (
      <div className="rounded-md border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
        Loading balance…
      </div>
    );
  }
  if (outstanding === null) return null;

  const isOverdue = outstanding > 0;
  const fmt = (lkr: string | number) =>
    `LKR ${Number(lkr).toLocaleString(undefined, {
      maximumFractionDigits: 2,
    })}`;

  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2.5 text-sm",
        isOverdue
          ? "border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/20"
          : "border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20",
      )}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="text-xs text-muted-foreground">
              {isOverdue ? "Outstanding" : "Status"}
            </span>
            <span
              className={cn(
                "font-semibold tabular-nums",
                isOverdue
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-emerald-700 dark:text-emerald-400",
              )}
            >
              {isOverdue ? fmt(outstanding) : "Settled"}
            </span>
          </div>
          {nextPaymentDue && (
            <div className="text-xs text-muted-foreground">
              Next due {formatDateSL(nextPaymentDue)}
              {lastPayment && (
                <>
                  {" • "}Last paid {fmt(lastPayment.amountLkr)} on{" "}
                  {formatDateSL(lastPayment.paidAt.slice(0, 10))}
                </>
              )}
            </div>
          )}
        </div>
        {isOverdue && (
          <Button
            type="button"
            size="sm"
            onClick={() => onUseFullAmount(outstanding.toString())}
            // Solid amber to match the panel's amber language — reads as
            // the panel's primary affordance instead of an outline that
            // disappears against the amber tint in light mode. White text
            // in both themes for max contrast against the saturated bg.
            className="shrink-0 bg-amber-500 text-white hover:bg-amber-600 hover:text-white border-transparent shadow-sm"
          >
            <RotateCcw className="size-3.5" />
            Use {fmt(outstanding)}
          </Button>
        )}
      </div>
    </div>
  );
}

function formatDateSL(yyyyMmDd: string): string {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  const month = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ][m - 1];
  return `${month} ${d}, ${y}`;
}

/**
 * Admission-fee status panel. Shown above the form when kind=admission so
 * the admin knows upfront whether the joining fee was already recorded
 * (preventing a wasted submit that the DB partial-unique index would
 * reject). When already paid, the surrounding form's submit button is
 * also disabled to make the "no-op" state unambiguous.
 */
function AdmissionStatusPanel({
  loading,
  admissionPaid,
}: {
  loading: boolean;
  admissionPaid: { amountLkr: string; paidAt: string } | null;
}) {
  if (loading) {
    return (
      <div className="rounded-md border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
        Loading admission status…
      </div>
    );
  }
  const fmt = (lkr: string | number) =>
    `LKR ${Number(lkr).toLocaleString(undefined, {
      maximumFractionDigits: 2,
    })}`;

  if (admissionPaid) {
    // Same treatment as the settled-membership panel: the blocking state
    // reads at a glance, with the supporting detail underneath.
    return (
      <div className="rounded-md border border-emerald-500/30 bg-emerald-50/40 dark:bg-emerald-950/20 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="text-lg font-semibold text-emerald-700 dark:text-emerald-400">
            Joining fee already paid
          </span>
        </div>
        <p className="text-sm text-muted-foreground mt-1.5">
          {fmt(admissionPaid.amountLkr)} on{" "}
          {formatDateSL(admissionPaid.paidAt.slice(0, 10))} · one per member.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-md border bg-muted/20 px-3 py-2.5 text-sm">
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-muted-foreground">Joining fee</span>
        <span className="font-medium">Not recorded yet</span>
      </div>
      <div className="text-xs text-muted-foreground mt-0.5">
        One-time fee. Recorded only once per member.
      </div>
    </div>
  );
}
