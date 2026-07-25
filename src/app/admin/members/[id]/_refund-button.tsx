"use client";

import { useState, useTransition } from "react";
import {
  refundPayment,
  undoRecentRefund,
} from "@/app/admin/payments/actions";
import { UndoCountdownRing } from "@/components/admin/undo-countdown-ring";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export function RefundButton({
  paymentId,
  amountLabel,
}: {
  paymentId: string;
  amountLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const r = await refundPayment(paymentId);
      if (r.ok) {
        // A mis-clicked Refund used to be a one-way door — the only way back
        // was deleting the row straight from the database. The toast now
        // carries a 10-second Undo that removes the refund row, which
        // restores the original payment by construction.
        const refundId = r.refundPaymentId;
        toast.success(
          "Payment refunded",
          refundId
            ? {
                duration: 10_000,
                icon: <UndoCountdownRing />,
                action: {
                  label: "Undo",
                  onClick: async () => {
                    const u = await undoRecentRefund(refundId);
                    if (u.ok) toast.success("Refund undone");
                    else toast.error(u.error ?? "Could not undo refund");
                  },
                },
              }
            : undefined,
        );
        setOpen(false);
      } else {
        toast.error(r.error ?? "Refund failed");
      }
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Refund
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refund this payment?</DialogTitle>
            <DialogDescription>
              Amount: {amountLabel}. A negative payment row will be inserted
              with status &quot;refunded&quot;. The original row is preserved.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={confirm}
              disabled={pending}
            >
              {pending ? "Refunding…" : "Refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
