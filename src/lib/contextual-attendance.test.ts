import { expect, test } from "vitest";
import { getActiveSlot, getDaySlots } from "./attendance";
import { getLeaveCoverage } from "./leave";

const at = (time: string) => new Date(`2026-12-03T${time}+07:00`);
test("half-day windows include their final minute and keep original targets", () => {
  expect(getActiveSlot(at("11:29:59"), "morning")).toBeNull();
  expect(getActiveSlot(at("11:30:00"), "morning")).toBe(3);
  expect(getActiveSlot(at("11:45:00"), "morning")).toBe(3);
  expect(getActiveSlot(at("12:20:00"), "afternoon")).toBe(2);
  expect(getActiveSlot(at("12:30:59"), "afternoon")).toBe(2);
  expect(getActiveSlot(at("12:31:00"), "afternoon")).toBeNull();
  expect(getDaySlots("morning").filter(s => !s.exempt).map(s => s.target)).toEqual(["13:00","16:30"]);
});
test("both approved halves cover the day and other statuses do not exempt slots", () => {
  const morning = { status: "approved", duration: "half_day", session: "morning" } as const;
  expect(getLeaveCoverage([morning,{...morning, session:"afternoon"}])).toBe("full_day");
  expect(getLeaveCoverage([{...morning,status:"pending"},{...morning,status:"rejected"}])).toBe("none");
  expect(getActiveSlot(at("13:00:00"), "full_day")).toBeNull();
});
