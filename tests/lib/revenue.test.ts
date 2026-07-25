import { describe, it, expect } from "vitest";
import {
  REVENUE_STATUSES,
  isRevenueRow,
  sumNetRevenue,
} from "@/lib/payments/revenue";

describe("REVENUE_STATUSES", () => {
  it("counts succeeded and refunded, nothing else", () => {
    expect([...REVENUE_STATUSES].sort()).toEqual(["refunded", "succeeded"]);
    expect(isRevenueRow({ status: "succeeded" })).toBe(true);
    expect(isRevenueRow({ status: "refunded" })).toBe(true);
    expect(isRevenueRow({ status: "pending" })).toBe(false);
    expect(isRevenueRow({ status: "failed" })).toBe(false);
  });
});

describe("sumNetRevenue", () => {
  it("subtracts a refund from the total", () => {
    // Refund rows are stored as a separate NEGATIVE row; the original
    // 'succeeded' row is preserved. Summing 'succeeded' alone was counting
    // refunded money as income forever.
    const total = sumNetRevenue([
      { amountLkr: "4500", status: "succeeded" },
      { amountLkr: "-4500", status: "refunded" },
    ]);
    expect(total).toBe(0);
  });

  it("nets the live-site case: 4 duplicates recorded, 3 refunded", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => ({
        amountLkr: "4500",
        status: "succeeded" as const,
      })),
      ...Array.from({ length: 3 }, () => ({
        amountLkr: "-4500",
        status: "refunded" as const,
      })),
    ];
    // Only the one un-refunded payment is real income.
    expect(sumNetRevenue(rows)).toBe(4500);
  });

  it("ignores pending and failed rows", () => {
    const total = sumNetRevenue([
      { amountLkr: "4500", status: "succeeded" },
      { amountLkr: "9999", status: "pending" },
      { amountLkr: "9999", status: "failed" },
    ]);
    expect(total).toBe(4500);
  });

  it("returns 0 for no rows", () => {
    expect(sumNetRevenue([])).toBe(0);
  });
});
