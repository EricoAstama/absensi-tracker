import { jakartaMinutes } from "./date-time";

import type { LeaveCoverage } from "./leave";

export type SlotNumber = 1 | 2 | 3 | 4;
export type SlotStatus = "on_time" | "late" | "early_out" | "early_break" | "overtime" | "absent";

export const slots = [
  { id: 1, name: "Masuk pagi", target: "07:30", window: "05:00–09:30", icon: "sunrise" },
  { id: 2, name: "Keluar istirahat", target: "12:00", window: "09:31–12:15", icon: "coffee" },
  { id: 3, name: "Masuk istirahat", target: "13:00", window: "12:16–14:30", icon: "door" },
  { id: 4, name: "Pulang kerja", target: "16:30", window: "14:31–23:59", icon: "sunset" },
] as const;

const normalWindows = [[300,570], [571,735], [736,870], [871,1439]] as const;

export function getDaySlots(coverage: LeaveCoverage = "none") {
  return slots.map((slot, index) => {
    const [start, end] = normalWindows[index];
    const morningLeaveStart = coverage === "morning" && slot.id === 3;
    const afternoonLeaveEnd = coverage === "afternoon" && slot.id === 2;
    return {
      ...slot,
      start: morningLeaveStart ? 690 : start,
      end: afternoonLeaveEnd ? 750 : end,
      window: morningLeaveStart ? "11:30–14:30" : afternoonLeaveEnd ? "09:31–12:30" : slot.window,
      exempt: coverage === "full_day" || (coverage === "morning" && slot.id <= 2)
        || (coverage === "afternoon" && slot.id >= 3),
    };
  });
}

export function getActiveSlot(date = new Date(), coverage: LeaveCoverage = "none"): SlotNumber | null {
  const minutes = jakartaMinutes(date);
  return getDaySlots(coverage).find(slot => !slot.exempt && minutes >= slot.start && minutes <= slot.end)?.id ?? null;
}

export function getSlotStatusForMinutes(slot: SlotNumber, minutes: number): SlotStatus {
  const target = { 1: 450, 2: 720, 3: 780, 4: 990 }[slot];
  if (slot === 4) return minutes < target ? "early_out" : minutes > target ? "overtime" : "on_time";
  if (slot === 2) return minutes < target ? "early_out" : "on_time";
  // The whole final grace minute is allowed: 07:40:59 / 13:10:59.
  return minutes < target + 11 ? "on_time" : "late";
}

export function getSlotStatus(slot: SlotNumber, date = new Date()): SlotStatus {
  return getSlotStatusForMinutes(slot, jakartaMinutes(date));
}

export function getLateMinutes(slot: SlotNumber, date = new Date()) {
  const minutes = jakartaMinutes(date);
  if ((slot !== 1 && slot !== 3) || getSlotStatusForMinutes(slot, minutes) !== "late") return 0;
  // Completed minutes from the original target; grace is not subtracted.
  return minutes - (slot === 1 ? 450 : 780);
}

export type RecordedAttendance = {
  slot: SlotNumber;
  time: string;
  status: SlotStatus;
  late_minutes: number;
};

export function displaySlotStatus(slot: SlotNumber, time: string | null | undefined, status: SlotStatus | null | undefined): SlotStatus {
  if (slot === 2 && status === "early_out") return "early_break";
  if (slot === 4 && time && status === "on_time" && jakartaMinutes(new Date(time)) > 990) return "overtime";
  return status || "on_time";
}

export function statusLabel(status: SlotStatus) {
  return ({ on_time: "Tepat waktu", late: "Terlambat", early_out: "Pulang awal", early_break: "Istirahat lebih awal", overtime: "Overtime", absent: "Belum hadir" })[status];
}

export function statusBadgeClass(status: SlotStatus) {
  if (status === "late" || status === "early_out" || status === "early_break") return "bg-red-50 text-red-700";
  if (status === "overtime") return "bg-blue-50 text-blue-700";
  if (status === "absent") return "bg-gray-100 text-gray-600";
  return "bg-[#e5f7ed] text-[#176b49]";
}
