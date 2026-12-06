import { describe, expect, it } from "vitest";
import { calculateDailySummary } from "./attendance-summary";
import { getActiveSlot, getDaySlots } from "./attendance";
import { attendanceExportRows } from "./export-xlsx";

describe("Phase 7 release workflow", () => {
  it("keeps contextual slots, summary weights, and export output consistent", () => {
    const date = "2026-11-19";
    const coverage = "morning" as const;
    const attendance = {
      user_id: "employee-1",
      date,
      slot_3_time: "2026-11-19T04:45:00.000Z",
      slot_3_status: "on_time",
      slot_4_time: "2026-11-19T10:00:00.000Z",
      slot_4_status: "on_time",
    };
    expect(getDaySlots(coverage).filter(slot => !slot.exempt).map(slot => slot.id)).toEqual([3, 4]);
    expect(getActiveSlot(new Date("2026-11-19T04:45:00.000Z"), coverage)).toBe(3);

    const summary = calculateDailySummary({ coverage, attendance, date, now: new Date("2026-11-19T12:00:00.000Z") });
    expect(summary).toMatchObject({ present_portion: 0.5, leave_portion: 0.5, daily_status: "partial_present", needs_review: false });

    const [row] = attendanceExportRows(
      [{ id: "employee-1", full_name: "Employee One" }],
      [attendance],
      [date],
      [{ user_id: "employee-1", type: "leave", status: "approved", start_date: date, end_date: date, reason: "Pagi", duration: "half_day", session: "morning" }],
    );
    expect(row).toMatchObject({ present_portion: 0.5, leave_portion: 0.5, daily_status: "partial_present", st1: "Cuti" });
  });
});
