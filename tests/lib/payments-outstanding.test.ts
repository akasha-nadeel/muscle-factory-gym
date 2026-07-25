import { describe, it, expect } from "vitest";
import {
  computeOutstanding,
  isSettledForCurrentCycle,
  type PaymentForOutstanding,
} from "@/lib/payments/outstanding";

const p = (overrides: Partial<PaymentForOutstanding>): PaymentForOutstanding => ({
  id: "x",
  amountLkr: "0",
  kind: "membership",
  status: "succeeded",
  membershipId: "M1",
  ...overrides,
});

describe("computeOutstanding", () => {
  it("returns full plan price when no payments exist", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [],
        membershipId: "M1",
      }),
    ).toBe("5000.00");
  });

  it("subtracts a single succeeded membership payment", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [p({ amountLkr: "3000.00" })],
        membershipId: "M1",
      }),
    ).toBe("2000.00");
  });

  it("returns 0 when paid in full", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [p({ amountLkr: "5000.00" })],
        membershipId: "M1",
      }),
    ).toBe("0.00");
  });

  it("clamps to 0 when over-paid (never negative)", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [p({ amountLkr: "6000.00" })],
        membershipId: "M1",
      }),
    ).toBe("0.00");
  });

  it("counts refunds (negative amounts) against the sum", () => {
    // Paid 5000, then refunded 2000. Net paid = 3000. Outstanding = 5000 - 3000 = 2000.
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [
          p({ id: "a", amountLkr: "5000.00", status: "succeeded" }),
          p({ id: "b", amountLkr: "-2000.00", status: "refunded" }),
        ],
        membershipId: "M1",
      }),
    ).toBe("2000.00");
  });

  it("ignores admission payments (they're one-time, not tied to membership)", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [
          p({ amountLkr: "2000.00", kind: "admission", membershipId: null }),
        ],
        membershipId: "M1",
      }),
    ).toBe("5000.00");
  });

  it("ignores payments tied to a different membership", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [p({ amountLkr: "5000.00", membershipId: "DIFFERENT" })],
        membershipId: "M1",
      }),
    ).toBe("5000.00");
  });

  it("ignores pending/failed payments", () => {
    expect(
      computeOutstanding({
        planPriceLkr: "5000.00",
        payments: [
          p({ amountLkr: "5000.00", status: "pending" }),
          p({ id: "y", amountLkr: "5000.00", status: "failed" }),
        ],
        membershipId: "M1",
      }),
    ).toBe("5000.00");
  });
});

describe("isSettledForCurrentCycle", () => {
  it("is true when nothing is owed", () => {
    expect(isSettledForCurrentCycle("0")).toBe(true);
    expect(isSettledForCurrentCycle("0.00")).toBe(true);
  });

  it("is false when money is still owed", () => {
    expect(isSettledForCurrentCycle("4500.00")).toBe(false);
    expect(isSettledForCurrentCycle("0.01")).toBe(false);
  });

  it("is false when the member has no active membership", () => {
    // null is a different case entirely — the payment form falls back to
    // admission-only there, so the renew safeguard must NOT fire.
    expect(isSettledForCurrentCycle(null)).toBe(false);
  });

  it("is false for a non-numeric value rather than blocking the admin", () => {
    // Fail open: a bad value must not lock the only way to take money.
    expect(isSettledForCurrentCycle("abc")).toBe(false);
    expect(isSettledForCurrentCycle("")).toBe(false);
  });

  it("gates the live scenario: a settled member must be sent to Renew", () => {
    // computeOutstanding clamps at 0, so an over-paid member reads "0.00" —
    // exactly the case where recording another payment stranded money on an
    // already-paid cycle and had to be unpicked by hand.
    const outstanding = computeOutstanding({
      planPriceLkr: "4500",
      payments: [
        {
          id: "p1",
          amountLkr: "9000",
          kind: "membership",
          status: "succeeded",
          membershipId: "m1",
        },
      ],
      membershipId: "m1",
    });
    expect(outstanding).toBe("0.00");
    expect(isSettledForCurrentCycle(outstanding)).toBe(true);
  });
});
