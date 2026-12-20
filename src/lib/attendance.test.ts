import { describe, expect, it } from "vitest";
import { displaySlotStatus, getActiveSlot, getLateMinutes, getSlotStatus, getSlotStatusForMinutes, statusBadgeClass, statusLabel } from "./attendance";

const at = (time: string) => new Date(`2026-12-03T${time}+07:00`);

describe("normal attendance windows in Jakarta", () => {
  it.each([
    ["00:00:00", null], ["04:59:59.999", null], ["05:00:00", 1],
    ["09:30:59.999", 1], ["09:31:00", 2], ["12:15:59.999", 2], ["12:30:00", 2], ["12:45:59", 2], ["12:45:59.999", 2],
    ["12:16:00", 2], ["12:46:00", 3], ["14:30:59.999", 3], ["14:31:00", 4], ["23:59:59.999", 4],
  ])("%s maps to slot %s", (time, slot) => {
    expect(getActiveSlot(at(time as string))).toBe(slot);
  });

  it("uses Jakarta dates even when the UTC date differs", () => {
    expect(getActiveSlot(new Date("2026-12-02T22:00:00Z"))).toBe(1);
    expect(getActiveSlot(new Date("2026-12-03T17:00:00Z"))).toBeNull();
  });
});

describe("arrival grace and late duration", () => {
  it.each([
    [1, "07:30:00", "on_time", 0], [1, "07:40:59.999", "on_time", 0],
    [1, "07:41:00", "late", 11], [1, "07:45:59", "late", 15],
    [3, "13:00:00", "on_time", 0], [3, "13:10:59.999", "on_time", 0],
    [3, "13:11:00", "late", 11], [3, "13:25:59", "late", 25],
    [2, "11:59:59.999", "early_out", 0], [2, "12:00:00", "on_time", 0],
    [4, "16:29:59.999", "early_out", 0], [4, "16:30:59.999", "on_time", 0],
    [4, "16:31:00", "overtime", 0],
  ] as const)("slot %i at %s is %s (%i minutes late)", (slot, time, status, late) => {
    expect(getSlotStatus(slot, at(time))).toBe(status);
    expect(getLateMinutes(slot, at(time))).toBe(late);
  });

  it("does not recalculate historical late statuses using the new grace rule", () => {
    expect(displaySlotStatus(1, "2026-11-16T00:35:00Z", "late")).toBe("late");
    expect(displaySlotStatus(3, "2026-11-16T06:05:00Z", "late")).toBe("late");
  });

  it("does not let overtime replace a recorded arrival's late status", () => {
    expect(getSlotStatus(4, at("18:00:00"))).toBe("overtime");
    expect(displaySlotStatus(1, "2026-12-03T00:45:00Z", "late")).toBe("late");
  });
});

describe("attendance status", () => {
  it("uses 12:00 as the lunch break target", () => {
    expect(getSlotStatusForMinutes(2, 719)).toBe("early_out");
    expect(getSlotStatusForMinutes(2, 720)).toBe("on_time");
    expect(statusLabel(displaySlotStatus(2, "2026-11-16T04:59:00Z", "early_out"))).toBe("Istirahat lebih awal");
  });

  it("marks departure after 16:30 as overtime", () => {
    expect(getSlotStatusForMinutes(4, 989)).toBe("early_out");
    expect(getSlotStatusForMinutes(4, 990)).toBe("on_time");
    expect(getSlotStatusForMinutes(4, 991)).toBe("overtime");
    expect(displaySlotStatus(4, "2026-11-16T09:31:00.000Z", "on_time")).toBe("overtime");
  });

  it("uses red for late and early departure pills", () => {
    expect(statusBadgeClass("late")).toContain("bg-red-50");
    expect(statusBadgeClass("early_out")).toContain("bg-red-50");
  });
});
