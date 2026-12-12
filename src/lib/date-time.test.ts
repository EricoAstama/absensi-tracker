import { describe, expect, it } from "vitest";
import { nextWeek, previousWeek, weekRange, weekRangeFromStart } from "./date-time";

describe("Jakarta leave weeks", () => {
  it("switches the current week at Monday 00:00 WIB", () => {
    expect(weekRange(new Date("2026-12-13T16:59:59Z"))).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(weekRange(new Date("2026-12-13T17:00:00Z"))).toEqual({ start: "2026-12-14", end: "2026-12-20" });
  });

  it("handles weeks crossing month and year boundaries", () => {
    expect(weekRange(new Date("2026-12-31T17:00:00Z"))).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(previousWeek("2027-01-04")).toBe("2026-12-28");
    expect(nextWeek("2026-12-28")).toBe("2027-01-04");
    expect(weekRangeFromStart("2026-11-30", new Date("2026-12-12T00:00:00Z"))).toEqual({ start: "2026-11-30", end: "2026-12-06" });
  });

  it("uses the current week for an invalid or future selection", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    expect(weekRangeFromStart("2026-12-14", now)).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(weekRangeFromStart("2026-12-08", now)).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
});
