import { describe, it, expect } from "vitest";
import { computeMembershipWindow } from "@/lib/memberships/window";

describe("computeMembershipWindow", () => {
  it("30-day plan ends the day before the next monthly anniversary", () => {
    // Was 2026-06-13 under exact-day maths. A 30-day window can't hold a
    // calendar anchor, so a monthly plan now runs to the day before the
    // next same-day-of-month.
    const w = computeMembershipWindow({ today: "2026-05-15", durationDays: 30 });
    expect(w.startDate).toBe("2026-05-15");
    expect(w.endDate).toBe("2026-06-14");
  });

  it("1-day daily pass", () => {
    const w = computeMembershipWindow({ today: "2026-05-15", durationDays: 1 });
    expect(w.startDate).toBe("2026-05-15");
    expect(w.endDate).toBe("2026-05-15");
  });

  it("365-day annual plan", () => {
    const w = computeMembershipWindow({ today: "2026-05-15", durationDays: 365 });
    expect(w.startDate).toBe("2026-05-15");
    expect(w.endDate).toBe("2027-05-14");
  });

  it("180-day plan runs six calendar months", () => {
    const w = computeMembershipWindow({ today: "2026-05-15", durationDays: 180 });
    expect(w.endDate).toBe("2026-11-14");
  });

  it("rolls over month boundaries", () => {
    // Jan 31 + 1 month clamps to Feb 28 (no Feb 31), so the window ends Feb 27.
    const w = computeMembershipWindow({ today: "2026-01-31", durationDays: 30 });
    expect(w.endDate).toBe("2026-02-27");
  });

  it("rolls over year boundaries", () => {
    const w = computeMembershipWindow({ today: "2026-12-20", durationDays: 30 });
    expect(w.endDate).toBe("2027-01-19");
  });

  it("respects an explicit start date later than today (renewal stacking)", () => {
    const w = computeMembershipWindow({
      today: "2026-05-15",
      startOn: "2026-06-01",
      durationDays: 30,
    });
    expect(w.startDate).toBe("2026-06-01");
    expect(w.endDate).toBe("2026-06-30");
  });

  it("clamps startOn to today if startOn is in the past", () => {
    const w = computeMembershipWindow({
      today: "2026-05-15",
      startOn: "2026-01-01",
      durationDays: 30,
    });
    expect(w.startDate).toBe("2026-05-15");
  });

  it("keeps a custom (non-calendar) duration on exact-day maths", () => {
    const w = computeMembershipWindow({ today: "2026-05-15", durationDays: 45 });
    expect(w.endDate).toBe("2026-06-28");
  });

  it("rejects non-positive durationDays", () => {
    expect(() =>
      computeMembershipWindow({ today: "2026-05-15", durationDays: 0 }),
    ).toThrow();
  });

  it("REGRESSION: the renewal day never drifts across a year of renewals", () => {
    // The live bug: a member who joined on the 2nd was being asked to pay on
    // the 2nd, then the 1st, then the 30th... because each 30-day window
    // started a little earlier than the calendar month. Chain twelve
    // renewals and assert every cycle still starts on the 2nd.
    let start = "2026-07-02";
    const starts: string[] = [start];
    for (let i = 0; i < 12; i++) {
      const w = computeMembershipWindow({
        today: start,
        durationDays: 30,
        startOn: start,
      });
      // Next cycle begins the day after this one ends.
      const nextStart = new Date(`${w.endDate}T00:00:00Z`);
      nextStart.setUTCDate(nextStart.getUTCDate() + 1);
      start = nextStart.toISOString().slice(0, 10);
      starts.push(start);
    }
    for (const s of starts) {
      expect(s.slice(-2)).toBe("02");
    }
    expect(starts[12]).toBe("2027-07-02");
  });
});
