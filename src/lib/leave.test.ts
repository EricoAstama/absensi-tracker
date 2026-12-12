import { describe, expect, it } from "vitest";
import { approvedLeaveForDate, type LeaveRequest, validateLeavePeriod } from "./leave";

const dates = { start_date: "2026-12-03", end_date: "2026-12-03" };

describe("leave period validation", () => {
  it("defaults legacy submissions to full-day and preserves multi-date ranges", () => {
    expect(validateLeavePeriod({ ...dates, end_date: "2026-12-07" })).toEqual({
      data: { ...dates, end_date: "2026-12-07", duration: "full_day", session: null },
    });
  });

  it.each(["morning", "afternoon"])("accepts a single-date half-day %s", session => {
    expect(validateLeavePeriod({ ...dates, duration: "half_day", session })).toEqual({
      data: { ...dates, duration: "half_day", session },
    });
  });

  it.each([
    { duration: "full_day", session: "morning" },
    { duration: "full_day", session: "" },
    { duration: "half_day" },
    { duration: "half_day", session: null },
    { duration: "half_day", session: "evening" },
    { duration: "half_day", session: "morning", end_date: "2026-12-04" },
    { duration: "hourly" },
    { duration: null },
    { end_date: "2026-12-02" },
    { start_date: "2026-02-30" },
    { start_date: "03/12/2026" },
    { end_date: "" },
    { start_date: null },
  ])("rejects invalid period %j", invalid => {
    expect(validateLeavePeriod({ ...dates, ...invalid })).toHaveProperty("error");
  });

  it("validates calendar dates without timezone conversion", () => {
    expect(validateLeavePeriod({ start_date: "2028-02-29", end_date: "2028-02-29" })).toHaveProperty("data");
    expect(validateLeavePeriod({ start_date: "2027-02-29", end_date: "2027-02-29" })).toHaveProperty("error");
  });
});

describe("legacy approved leave lookup", () => {
  const leave: LeaveRequest = {
    user_id: "employee", type: "leave", status: "approved",
    start_date: "2026-12-03", end_date: "2026-12-07", reason: "Family holiday",
  };

  it("keeps inclusive multi-date full-day lookup without new fields", () => {
    expect(approvedLeaveForDate([leave], "employee", "2026-12-03")).toBe(leave);
    expect(approvedLeaveForDate([leave], "employee", "2026-12-07")).toBe(leave);
    expect(approvedLeaveForDate([leave], "employee", "2026-12-08")).toBeUndefined();
    expect(approvedLeaveForDate([leave], "other", "2026-12-03")).toBeUndefined();
  });

  it.each(["pending", "rejected"] as const)("ignores %s requests", status => {
    expect(approvedLeaveForDate([{ ...leave, status }], "employee", "2026-12-03")).toBeUndefined();
  });
});
