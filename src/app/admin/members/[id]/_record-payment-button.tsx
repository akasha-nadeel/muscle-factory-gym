"use client";

import { useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MemberAvatar } from "@/components/admin/member-avatar";
import { RecordPaymentForm } from "@/components/admin/record-payment-form";
import { displayName, firstNameOf } from "@/lib/profiles/display-name";
import { isSettledForCurrentCycle } from "@/lib/payments/outstanding";

export function RecordPaymentButton({
  memberId,
  memberName,
  memberPhotoUrl,
  memberGymId,
  memberPlanName,
  currentMembershipId,
  outstandingLkr,
}: {
  memberId: string;
  memberName: string;
  memberPhotoUrl?: string | null;
  memberGymId?: number | null;
  memberPlanName?: string | null;
  currentMembershipId: string | null;
  /** Current-cycle dues. "0.00" when settled; null when the member has no
   * active membership (the form then falls back to admission-only). */
  outstandingLkr?: string | null;
}) {
  // Two-stage dialog: an optional safeguard confirmation, then the actual
  // Record Payment form. Both are independent Dialog instances so the
  // back-button / Escape keystrokes feel right and there's no weird nested
  // modal behavior.
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  // A settled member cannot owe anything for the cycle they're in, so money
  // arriving now is necessarily for the NEXT one — and recording it here
  // would attach it to the cycle that's already paid, where it is invisible
  // until the member is wrongly locked out or shown a false balance weeks
  // later. That is precisely what happened on the live site, so this case is
  // diverted to Renew rather than merely warned about.
  //
  // (The previous gate fired only for Daily Pass members within 2 days of
  // expiry, so it could never fire for the monthly member it needed to.)
  const settled = isSettledForCurrentCycle(outstandingLkr ?? null);

  function handleTriggerClick() {
    // Members who genuinely owe something — the common case — go straight to
    // the form. The safeguard only appears when there is nothing to pay.
    if (settled) {
      setConfirmOpen(true);
    } else {
      setFormOpen(true);
    }
  }

  function handleSwitchToRenew() {
    setConfirmOpen(false);
    // Decoupled cross-dialog trigger — the Renew button on the same page
    // listens for this event and opens its dialog.
    window.dispatchEvent(new CustomEvent("mfg:open-renew-dialog"));
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={handleTriggerClick}
        className="bg-foreground/[0.80] hover:bg-foreground/[0.90] text-background hover:text-background dark:bg-foreground/[0.06] dark:hover:bg-foreground/[0.12] dark:text-foreground dark:hover:text-foreground"
      >
        Record payment
      </Button>

      {/* Safeguard pop-up — shown when the member owes nothing, i.e. when
          this button cannot be the right one. Hero card design: colored wave
          top, floating icon at the dip, centered headline + pill actions. */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent
          className="p-0 overflow-hidden gap-0 sm:max-w-md border-0"
          showCloseButton={false}
        >
          {settled && (
            <RenewSafeguardContent
              memberName={memberName}
              planName={memberPlanName ?? null}
              onCancel={() => setConfirmOpen(false)}
              onSwitchToRenew={handleSwitchToRenew}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Record Payment form dialog — unchanged. */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Record payment</DialogTitle>
          </DialogHeader>

          {/* Recipient identity strip — matches the Send Workout Plan and
              Approve Member dialogs so all three feel like one product. */}
          <div className="flex items-center gap-3 rounded-md border bg-muted/30 px-3 py-2.5">
            <MemberAvatar
              fullName={memberName}
              photoUrl={memberPhotoUrl ?? null}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="font-medium truncate">
                {displayName(memberName)}
              </div>
              <div className="text-xs text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                {memberGymId !== null && memberGymId !== undefined && (
                  <span className="font-mono">#{memberGymId}</span>
                )}
                {memberPlanName && <span>{memberPlanName}</span>}
              </div>
            </div>
          </div>

          <RecordPaymentForm
            memberId={memberId}
            currentMembershipId={currentMembershipId}
            // Server-rendered with the page, so the form opens fully decided.
            initialOutstandingLkr={outstandingLkr ?? null}
            successToastName={displayName(memberName)}
            onSuccess={() => setFormOpen(false)}
            onCancel={() => setFormOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Content of the renewal-safeguard confirmation pop-up.
 *
 * Design — hero alert card pattern (inspired by mobile-app confirmation
 * UIs that lead with a strong color block and floating icon):
 *   - Amber gradient top section with a wavy "smile" curve at the bottom
 *   - White circle holding the AlertTriangle icon, straddling the curve's
 *     dip apex — visually anchors the alert and connects the two sections
 *   - Centered headline (amber color) that names the consequence
 *   - Plain-language body explaining the why
 *   - Two pill buttons: Open Renew (amber) and Cancel
 *
 * There is deliberately NO "record it anyway" escape here. When the member
 * owes nothing, every legitimate reason to take money is a renewal — a
 * forgotten or mistyped past payment leaves dues outstanding, so this pop-up
 * never appears for those. Offering a way through would only preserve the
 * one path that silently corrupts the books.
 */
function RenewSafeguardContent({
  memberName,
  planName,
  onCancel,
  onSwitchToRenew,
}: {
  memberName: string;
  planName: string | null;
  onCancel: () => void;
  onSwitchToRenew: () => void;
}) {
  const plan = planName ?? "Membership";
  const firstName = firstNameOf(displayName(memberName));
  const headline = `${firstName} has no dues`;

  return (
    <>
      {/* Required for a11y — visually hidden because we render our own headline. */}
      <DialogTitle className="sr-only">
        {headline} — use Renew to take the next cycle&apos;s payment.
      </DialogTitle>

      {/* Wave top — single SVG with amber-gradient fill and a smile curve
          at the bottom. The path dips at the center where the icon will sit. */}
      <div className="relative">
        <svg
          viewBox="0 0 400 130"
          preserveAspectRatio="none"
          className="block w-full h-28"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="renewSafeguardGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fbbf24" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          <path
            fill="url(#renewSafeguardGrad)"
            d="M 0,0 L 400,0 L 400,95 C 290,95 230,95 215,115 Q 200,130 185,115 C 170,95 110,95 0,95 Z"
          />
        </svg>
        {/* Icon circle — centered on the dip apex (SVG bottom-center).
            Half overlaps the amber zone, half hangs into the body. */}
        <div
          className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 size-20 rounded-full bg-popover flex items-center justify-center shadow-md ring-2 ring-amber-500/30"
          style={{ top: "100%" }}
        >
          <AlertTriangle
            className="size-10 text-amber-500"
            strokeWidth={2.5}
          />
        </div>
      </div>

      {/* Body — padded above to clear the floating icon. */}
      <div className="px-6 pt-14 pb-6 text-center">
        <h2 className="text-xl font-bold text-amber-600 dark:text-amber-400 tracking-tight">
          {headline}
        </h2>
        <p className="text-xs uppercase tracking-wider text-muted-foreground mt-1.5">
          {plan} · fully paid
        </p>
        {/* Kept to one line: the headline already carries the state, and a
            paragraph here just gets skipped at a busy front desk. */}
        <p className="text-base text-muted-foreground mt-3 max-w-xs mx-auto">
          Next month&apos;s payment goes through{" "}
          <span className="font-medium text-foreground">Renew</span>.
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:gap-3 justify-center mt-6">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="rounded-full px-5 sm:flex-initial border-foreground/20 hover:border-foreground/40 text-foreground"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={onSwitchToRenew}
            className="rounded-full px-5 sm:flex-initial bg-amber-500 hover:bg-amber-600 text-white shadow-md"
          >
            Open Renew
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </>
  );
}
