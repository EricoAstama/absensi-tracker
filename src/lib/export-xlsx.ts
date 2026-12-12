import ExcelJS from "exceljs";
import { displaySlotStatus, statusLabel, type SlotStatus } from "./attendance";
import { calculateDailySummary } from "./attendance-summary";
import { formatTime } from "./date-time";
import { approvedLeaveForDate, getLeaveCoverage, leaveTypeLabel, type LeaveRequest } from "./leave";
export type AttendanceExportRow = { name: string; department: string; date: string; s1: string; st1: string; s2: string; st2: string; s3: string; st3: string; s4: string; st4: string; present_portion?: number; leave_portion?: number; daily_status?: string; needs_review?: string };
export type LeaveExportRow = { name: string; department: string; type: string; duration?: string; session?: string; start_date: string; end_date: string; status: string; reason: string };
type Attendance = { user_id: string; date: string } & Partial<Record<`slot_${1 | 2 | 3 | 4}_${"time" | "status"}`, string | null>>;

export function attendanceExportRows(employees: { id: string; full_name: string; department?: string | null }[], attendances: Attendance[], dates: string[], leaves: LeaveRequest[] = []): AttendanceExportRow[] {
  const byUserDate = new Map(attendances.map(row => [`${row.user_id}:${row.date}`, row]));
  return dates.flatMap(date => employees.map(employee => {
    const row = byUserDate.get(`${employee.id}:${date}`);
    const requests = leaves.filter(leave => leave.user_id === employee.id && leave.status === "approved" && leave.start_date <= date && leave.end_date >= date);
    const leave = approvedLeaveForDate(leaves, employee.id, date);
    const coverage = getLeaveCoverage(requests);
    const summary = calculateDailySummary({ coverage, attendance: row || {}, date });
    const absentLabel = leave ? leaveTypeLabel[leave.type] : "absent";
    const slotExempt = (slot: 1 | 2 | 3 | 4) => coverage === "full_day" || (coverage === "morning" && slot <= 2) || (coverage === "afternoon" && slot >= 3);
    return {
      name: employee.full_name, department: employee.department || "Tanpa departemen", date,
      s1: formatTime(row?.slot_1_time) || "", st1: row?.slot_1_time ? row.slot_1_status || "on_time" : slotExempt(1) ? (leave ? leaveTypeLabel[leave.type] : "Dibebaskan") : absentLabel,
      s2: formatTime(row?.slot_2_time) || "", st2: row?.slot_2_time ? statusLabel(displaySlotStatus(2, row.slot_2_time, row.slot_2_status as SlotStatus)) : slotExempt(2) ? (leave ? leaveTypeLabel[leave.type] : "Dibebaskan") : absentLabel,
      s3: formatTime(row?.slot_3_time) || "", st3: row?.slot_3_time ? row.slot_3_status || "on_time" : slotExempt(3) ? (leave ? leaveTypeLabel[leave.type] : "Dibebaskan") : absentLabel,
      s4: formatTime(row?.slot_4_time) || "", st4: row?.slot_4_time ? displaySlotStatus(4, row.slot_4_time, row.slot_4_status as SlotStatus) : slotExempt(4) ? (leave ? leaveTypeLabel[leave.type] : "Dibebaskan") : absentLabel,
      present_portion: summary.present_portion, leave_portion: summary.leave_portion,
      daily_status: summary.daily_status, needs_review: summary.needs_review ? "Perlu Tinjauan" : "",
    };
  }));
}

export async function createAttendanceWorkbook(rows: AttendanceExportRow[], leaveRows: LeaveExportRow[] = []) {
  const workbook = new ExcelJS.Workbook(); workbook.creator = "Hadir Workforce"; workbook.created = new Date();
  const sheet = workbook.addWorksheet("Kehadiran", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [{header:"Nama Pekerja",key:"name",width:28},{header:"Departemen",key:"department",width:24},{header:"Tanggal",key:"date",width:14},{header:"Slot 1 (07:30)",key:"s1",width:20},{header:"Status 1",key:"st1",width:16},{header:"Slot 2 (12:00)",key:"s2",width:20},{header:"Status 2",key:"st2",width:16},{header:"Slot 3 (13:00)",key:"s3",width:20},{header:"Status 3",key:"st3",width:16},{header:"Slot 4 (16:30)",key:"s4",width:20},{header:"Status 4",key:"st4",width:16},{header:"Porsi Hadir",key:"present_portion",width:14},{header:"Porsi Izin",key:"leave_portion",width:14},{header:"Status Hari",key:"daily_status",width:18},{header:"Tinjauan",key:"needs_review",width:18}];
  rows.forEach(row => sheet.addRow(row));
  sheet.getRow(1).eachCell(cell => { cell.font={bold:true,color:{argb:"FFFFFFFF"}};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF196C4A"}}; });
  sheet.autoFilter={from:"A1",to:"O1"};
  const leaveSheet = workbook.addWorksheet("Izin & Cuti", { views: [{ state: "frozen", ySplit: 1 }] });
  leaveSheet.columns = [{header:"Nama Pekerja",key:"name",width:28},{header:"Departemen",key:"department",width:24},{header:"Jenis",key:"type",width:16},{header:"Tanggal Mulai",key:"start_date",width:18},{header:"Tanggal Selesai",key:"end_date",width:18},{header:"Status",key:"status",width:18},{header:"Alasan",key:"reason",width:45},{header:"Durasi",key:"duration",width:18},{header:"Sesi",key:"session",width:14}];
  leaveRows.forEach(row => leaveSheet.addRow(row));
  leaveSheet.getRow(1).eachCell(cell => { cell.font={bold:true,color:{argb:"FFFFFFFF"}};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF196C4A"}}; });
  leaveSheet.autoFilter={from:"A1",to:"I1"};
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
