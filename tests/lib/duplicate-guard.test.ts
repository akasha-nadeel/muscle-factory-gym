import { describe, it, expect } from "vitest";
import {
  DUPLICATE_WINDOW_MINUTES,
  describeMinutesAgo,
  findRecentMembershipPayment,
  minutesBetween,
  type PaymentForDuplicateCheck,
} from "@/lib/payments/duplicate-guard";

const NOW = "2026-07-25T09:38:50.000Z";

function pay(
  over: Partial<PaymentForDuplicateCheck> = {},
): PaymentForDuplicateCheck {
  return {
    amountLkr: "4500",
    kind: "membership",
    status: "succeeded",
    paidAt: "2026-07-25T09:36:52.000Z",
    ...over,
  };
}

describe("minutesBetween", () => {
  it("counts whole minutes", () => {
    expect(minutesBetween("2026-07-25T09:36:00Z", "2026-07-25T09:38:50Z")).toBe(2);
  });

  it("clamps a future timestamp to 0 rather than going negative", () => {
    expect(minutesBetween("2026-07-25T10:00:00Z", "2026-07-25T09:00:00Z")).toBe(0);
  });
});

describe("describeMinutesAgo", () => {
  it("reads naturally at each boundary", () => {
    expect(describeMinutesAgo(0)).toBe("just now");
    expect(describeMinutesAgo(1)).toBe("1 minute ago");
    expect(describeMinutesAgo(12)).toBe("12 minutes ago");
  });
});

describe("findRecentMembershipPayment", () => {
  it("catches the live case: a payment 2 minutes before a renewal", () => {
    // The real incident — Record payment at 09:36, Renew (which pre-ticks
    // its payment box) at 09:38. One cash handover, two payment rows.
    const found = findRecentMembershipPayment([pay()], NOW);
    expect(found).not.toBeNull();
    expect(found!.amountLkr).toBe("4500");
    expect(found!.minutesAgo).toBe(1);
  });

  it("returns null when the last payment is outside the window", () => {
    const old = pay({ paidAt: "2026-07-25T08:00:00.000Z" }); // 98 min ago
    expect(findRecentMembershipPayment([old], NOW)).toBeNull();
  });

  it("ignores admission fees — joining fee + first payment is normal signup", () => {
    const admission = pay({ kind: "admission", amountLkr: "1000" });
    expect(findRecentMembershipPayment([admission], NOW)).toBeNull();
  });

  it("ignores refunded and pending rows", () => {
    expect(
      findRecentMembershipPayment(
        [pay({ status: "refunded" }), pay({ status: "pending" })],
        NOW,
      ),
    ).toBeNull();
  });

  it("picks the most recent when several are in the window", () => {
    const found = findRecentMembershipPayment(
      [
        pay({ amountLkr: "1000", paidAt: "2026-07-25T09:20:00.000Z" }),
        pay({ amountLkr: "4500", paidAt: "2026-07-25T09:36:52.000Z" }),
      ],
      NOW,
    );
    expect(found!.amountLkr).toBe("4500");
  });

  it("accepts Date objects and normalises paidAt to an ISO string", () => {
    const found = findRecentMembershipPayment(
      [pay({ paidAt: new Date("2026-07-25T09:36:52.000Z") })],
      new Date(NOW),
    );
    expect(found!.paidAt).toBe("2026-07-25T09:36:52.000Z");
  });

  it("returns null for a member with no payments at all", () => {
    expect(findRecentMembershipPayment([], NOW)).toBeNull();
  });

  it("treats a payment exactly on the window edge as inside it", () => {
    const edge = pay({ paidAt: "2026-07-25T09:08:50.000Z" }); // exactly 30 min
    const found = findRecentMembershipPayment([edge], NOW);
    expect(found!.minutesAgo).toBe(DUPLICATE_WINDOW_MINUTES);
  });
});
