import { describe, expect, it } from "vitest";
import { isRestaurantOpenNow, isWithinOpenHours } from "../src/domain/hours.js";

describe("Opening hours in IST", () => {
  it("handles daytime and overnight IST windows", () => {
    // 2026-12-21 15:00 UTC = 20:30 IST (inside both 10:00-23:00 and 18:00-02:00)
    const eveningUtc = new Date("2026-12-21T15:00:00.000Z");
    expect(isWithinOpenHours("10:00-23:00", eveningUtc)).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", eveningUtc)).toBe(true);

    // 2026-12-21 19:30 UTC = 01:00 IST next day (inside 18:00-02:00, outside 10:00-23:00)
    const lateNightUtc = new Date("2026-12-21T19:30:00.000Z");
    expect(isWithinOpenHours("10:00-23:00", lateNightUtc)).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", lateNightUtc)).toBe(true);

    // 2026-12-21 02:00 UTC = 07:30 IST (outside both)
    const morningUtc = new Date("2026-12-21T02:00:00.000Z");
    expect(isWithinOpenHours("10:00-23:00", morningUtc)).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", morningUtc)).toBe(false);
  });

  it("respects ENFORCE_HOURS flag while always enforcing isOpen=false", () => {
    const prev = process.env.ENFORCE_HOURS;
    try {
      process.env.ENFORCE_HOURS = "false";
      const morningUtc = new Date("2026-12-21T02:00:00.000Z");
      expect(
        isRestaurantOpenNow({ isOpen: true, openHours: "10:00-23:00" }, morningUtc)
      ).toBe(true);
      expect(
        isRestaurantOpenNow({ isOpen: false, openHours: "10:00-23:00" }, morningUtc)
      ).toBe(false);

      process.env.ENFORCE_HOURS = "true";
      expect(
        isRestaurantOpenNow({ isOpen: true, openHours: "10:00-23:00" }, morningUtc)
      ).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.ENFORCE_HOURS;
      else process.env.ENFORCE_HOURS = prev;
    }
  });
});
