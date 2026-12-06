export type LeaveType = "sick" | "leave" | "permission";
export type LeaveDuration = "full_day" | "half_day";
export type LeaveSession = "morning" | "afternoon";
export type LeaveRequest = {
  user_id: string;
  type: LeaveType;
  status: "pending" | "approved" | "rejected";
  start_date: string;
  end_date: string;
  reason: string;
  // Older query projections omit these fields; omitted duration means full-day.
  duration?: LeaveDuration;
  session?: LeaveSession | null;
};

export type LeavePeriod = {
  start_date: string;
  end_date: string;
} & ({ duration: "full_day"; session: null } | { duration: "half_day"; session: LeaveSession });

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  // Date-only business values (WIB), never browser-local timestamps.
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateLeavePeriod(input: {
  start_date?: unknown;
  end_date?: unknown;
  duration?: unknown;
  session?: unknown;
}): { data: LeavePeriod; error?: never } | { error: string; data?: never } {
  const { start_date, end_date } = input;
  const duration = input.duration === undefined ? "full_day" : input.duration;
  const session = input.session === undefined ? null : input.session;

  if (!isDate(start_date) || !isDate(end_date)) return { error: "Tanggal pengajuan tidak valid." };
  if (end_date < start_date) return { error: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai." };
  if (duration === "full_day") {
    if (session !== null) return { error: "Pengajuan Full-Day tidak boleh memiliki sesi." };
    return { data: { start_date, end_date, duration, session } };
  }
  if (duration !== "half_day") return { error: "Pilih durasi pengajuan yang valid." };
  if (session !== "morning" && session !== "afternoon") return { error: "Pengajuan Half-Day wajib memilih sesi pagi atau siang." };
  if (start_date !== end_date) return { error: "Pengajuan Half-Day harus menggunakan satu tanggal." };
  return { data: { start_date, end_date, duration, session } };
}

export function leaveDurationLabel(duration: LeaveDuration | undefined, session: LeaveSession | null | undefined) {
  if (duration !== "half_day") return "Full-Day";
  if (session === "morning") return "Half-Day · Pagi";
  if (session === "afternoon") return "Half-Day · Siang";
  return "Half-Day";
}

export const leaveTypeLabel: Record<LeaveType, string> = {
  sick: "Sakit", leave: "Cuti", permission: "Izin",
};

export function approvedLeaveForDate(leaves: LeaveRequest[], userId: string, date: string) {
  return leaves.find(leave => leave.user_id === userId && leave.status === "approved"
    && leave.start_date <= date && leave.end_date >= date);
}

export type LeaveCoverage = "none" | LeaveSession | "full_day";

// Callers supply the requests covering one employee and one Jakarta date.
export function getLeaveCoverage(requests: Pick<LeaveRequest, "duration" | "session" | "status">[]): LeaveCoverage {
  let morning = false;
  let afternoon = false;
  for (const request of requests) {
    if (request.status !== "approved") continue;
    if (request.duration !== "half_day") return "full_day";
    if (request.session === "morning") morning = true;
    if (request.session === "afternoon") afternoon = true;
  }
  if (morning && afternoon) return "full_day";
  return morning ? "morning" : afternoon ? "afternoon" : "none";
}

export const coverageLabel: Record<Exclude<LeaveCoverage, "none">, string> = {
  full_day: "Pengajuan disetujui untuk seluruh hari. Semua slot dibebaskan.",
  morning: "Pengajuan pagi disetujui. Presensi hanya diperlukan pada slot 3 dan 4.",
  afternoon: "Pengajuan siang disetujui. Presensi hanya diperlukan pada slot 1 dan 2.",
};
