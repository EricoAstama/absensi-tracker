import { describe, expect, it } from "vitest";
import { calculateDailySummary } from "./attendance-summary";

const at = (time: string) => new Date(`2026-12-04T${time}+07:00`);
const tap = (slot: number) => ({ [`slot_${slot}_time`]: `2026-12-04T${slot === 1 ? "00:30" : slot === 2 ? "05:00" : slot === 3 ? "06:00" : "09:30"}:00Z` });

describe("daily attendance summary", () => {
  it("counts a complete normal day as one present", () => {
    const result = calculateDailySummary({ coverage: "none", attendance: { ...tap(1), ...tap(2), ...tap(3), ...tap(4) }, now: at("23:59") });
    expect(result).toMatchObject({ present_portion: 1, leave_portion: 0, needs_review: false, daily_status: "present" });
  });

  it.each(["morning", "afternoon"] as const)("counts complete %s half-day work as half present and half leave", coverage => {
    const slots = coverage === "morning" ? [3, 4] : [1, 2];
    const result = calculateDailySummary({ coverage, attendance: { ...tap(slots[0]), ...tap(slots[1]) }, now: at("23:59") });
    expect(result).toMatchObject({ present_portion: 0.5, leave_portion: 0.5, needs_review: false, daily_status: "partial_present" });
  });

  it("does not count a missing half-day work session as present after it ends", () => {
    const result = calculateDailySummary({ coverage: "morning", date: "2026-12-04", attendance: tap(3), now: new Date("2026-12-05T00:01:00+07:00") });
    expect(result.present_portion).toBe(0);
    expect(result.leave_portion).toBe(0.5);
    expect(result.needs_review).toBe(true);
    expect(result.review_reasons).toEqual(["S4 belum tercatat"]);
  });

  it("does not flag a missing required slot before its session finishes", () => {
    const result = calculateDailySummary({ coverage: "afternoon", attendance: tap(1), now: at("12:20") });
    expect(result).toMatchObject({ present_portion: 0, leave_portion: 0.5, needs_review: false, daily_status: "in_progress" });
  });

  it("treats two approved halves as a full leave day without double counting", () => {
    const result = calculateDailySummary({ coverage: "full_day", attendance: { ...tap(1), ...tap(3) }, now: at("23:59") });
    expect(result).toMatchObject({ present_portion: 0, leave_portion: 1, needs_review: false, daily_status: "leave" });
  });

  it("treats an approved Full-Day request as leave even if old taps remain", () => {
    const result = calculateDailySummary({ coverage: "full_day", attendance: { ...tap(1), ...tap(2), ...tap(3), ...tap(4) }, now: at("23:59") });
    expect(result.present_portion + result.leave_portion).toBe(1);
    expect(result.review_reasons).toEqual([]);
  });

  it("returns deterministic bounded portions for incomplete normal work", () => {
    const result = calculateDailySummary({ coverage: "none", date: "2026-12-04", attendance: tap(1), now: new Date("2026-12-05T00:01:00+07:00") });
    expect(result).toMatchObject({ present_portion: 0, leave_portion: 0, needs_review: true, daily_status: "needs_review" });
    expect(result.present_portion + result.leave_portion).toBeLessThanOrEqual(1);
  });
});


it.each([
  ["12:30:00", false], ["12:45:59", false], ["12:45:59.999", false], ["12:46:00", true],
] as const)("afternoon leave summary at %s respects the Slot 2 closing minute", (time, finished) => {
  const result = calculateDailySummary({ coverage: "afternoon", attendance: tap(1), now: at(time) });
  expect(result.needs_review).toBe(finished);
  expect(result.review_reasons).toEqual(finished ? ["S2 belum tercatat"] : []);
});
