import { describe, it, expect } from "vitest";
import { refundKeyFor, isAlreadyRefunded } from "@/lib/payments/refund-key";

describe("refundKeyFor", () => {
  it("uses the payment's own reference when it has one", () => {
    expect(refundKeyFor({ id: "pay-1", reference: "RCP-001" })).toBe("RCP-001");
  });

  it("falls back to the payment id when reference is null (cash)", () => {
    expect(refundKeyFor({ id: "pay-1", reference: null })).toBe("pay-1");
  });

  it("falls back to the payment id when reference is an empty string", () => {
    expect(refundKeyFor({ id: "pay-1", reference: "" })).toBe("pay-1");
  });
});

describe("isAlreadyRefunded", () => {
  it("detects a refunded cash payment keyed by its own id", () => {
    // Regression: the table used to test `refundedKeys.has(row.reference)`,
    // which short-circuited to "refundable" for every reference-less cash
    // payment — so already-refunded rows kept a live Refund button and the
    // server rejected the click with "already been refunded".
    const original = { id: "pay-1", reference: null };
    const refundedKeys = new Set(["pay-1"]);
    expect(isAlreadyRefunded(original, refundedKeys)).toBe(true);
  });

  it("detects a refunded payment keyed by its reference", () => {
    const original = { id: "pay-1", reference: "RCP-001" };
    expect(isAlreadyRefunded(original, new Set(["RCP-001"]))).toBe(true);
  });

  it("leaves a not-yet-refunded cash payment refundable", () => {
    // Two identical-looking cash payments, one already reversed. Only the
    // untouched one should still offer Refund.
    const refundedKeys = new Set(["pay-1"]);
    expect(isAlreadyRefunded({ id: "pay-1", reference: null }, refundedKeys)).toBe(true);
    expect(isAlreadyRefunded({ id: "pay-2", reference: null }, refundedKeys)).toBe(false);
  });

  it("does not confuse two cash payments of the same amount and date", () => {
    expect(isAlreadyRefunded({ id: "pay-2", reference: null }, new Set())).toBe(false);
  });
});
