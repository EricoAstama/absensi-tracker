export type LeaveType = "sick" | "leave" | "permission";
export type LeaveRequest = {
  user_id: string;
  type: LeaveType;
  status: "pending" | "approved" | "rejected";
  start_date: string;
  end_date: string;
  reason: string;
};

export const leaveTypeLabel: Record<LeaveType, string> = {
  sick: "Sakit", leave: "Cuti", permission: "Izin",
};

export function approvedLeaveForDate(leaves: LeaveRequest[], userId: string, date: string) {
  return leaves.find(leave => leave.user_id === userId && leave.status === "approved"
    && leave.start_date <= date && leave.end_date >= date);
}
