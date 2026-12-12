import { jakartaDate, jakartaMinutes } from "./date-time";
import { getDaySlots } from "./attendance";
import type { LeaveCoverage } from "./leave";

export type SummaryAttendance = Partial<Record<
  | "slot_1_time" | "slot_2_time" | "slot_3_time" | "slot_4_time"
  | "slot_1_status" | "slot_2_status" | "slot_3_status" | "slot_4_status",
  string | null
>>;

export type DailyStatus = "present" | "partial_present" | "leave" | "in_progress" | "needs_review";

export type DailySummary = {
  present_portion: 0 | 0.5 | 1;
  leave_portion: 0 | 0.5 | 1;
  needs_review: boolean;
  review_reasons: string[];
  daily_status: DailyStatus;
};

export function calculateDailySummary(input: {
  coverage: LeaveCoverage;
  attendance: SummaryAttendance;
  date?: string;
  now?: Date;
}): DailySummary {
  const { coverage, attendance, now = new Date() } = input;
  if (coverage === "full_day") return {
    present_portion: 0, leave_portion: 1, needs_review: false,
    review_reasons: [], daily_status: "leave",
  };

  const required = getDaySlots(coverage).filter(slot => !slot.exempt);
  const complete = required.filter(slot => Boolean(attendance[`slot_${slot.id}_time`])).length;
  const allComplete = complete === required.length;
  const leavePortion = coverage === "none" ? 0 : 0.5;
  if (allComplete) return {
    present_portion: coverage === "none" ? 1 : 0.5,
    leave_portion: leavePortion,
    needs_review: false,
    review_reasons: [],
    daily_status: coverage === "none" ? "present" : "partial_present",
  };

  const currentMinutes = jakartaMinutes(now);
  const sessionFinished = required.length > 0 && (
    (input.date !== undefined && jakartaDate(now) > input.date)
    || currentMinutes > Math.max(...required.map(slot => slot.end))
  );
  const reviewReasons = sessionFinished
    ? required.filter(slot => !attendance[`slot_${slot.id}_time`]).map(slot => `S${slot.id} belum tercatat`)
    : [];
  return {
    present_portion: 0,
    leave_portion: leavePortion,
    needs_review: reviewReasons.length > 0,
    review_reasons: reviewReasons,
    daily_status: reviewReasons.length > 0 ? "needs_review" : "in_progress",
  };
}
