import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { attendanceExportRows, createAttendanceWorkbook } from "@/lib/export-xlsx";
import { exportDates } from "@/lib/export-period";
import { fetchAll } from "@/lib/fetch-all";
import { jakartaDate } from "@/lib/date-time";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { leaveDurationLabel, leaveTypeLabel, type LeaveRequest } from "@/lib/leave";

export async function GET(request: Request) {
  const session = await getSessionProfile();
  if (!session) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  if (!hasPermission(session.profile.role, "report:export")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const url = new URL(request.url);
  const date = url.searchParams.get("date") || jakartaDate();
  const department = url.searchParams.get("department") || "";
  let dates: string[];
  try { dates = exportDates(date, url.searchParams.get("period") ?? "day"); }
  catch { return NextResponse.json({ error: "Tanggal atau periode ekspor tidak valid" }, { status: 400 }); }
  const supabase = await createServerSupabaseClient();
  let employees, attendances, leaves;
  try {
    [employees, attendances, leaves] = await Promise.all([
      fetchAll((from, to) => {
        const query = supabase.from("profiles").select("id,full_name,department").eq("role", "employee");
        return (department ? query.eq("department", department) : query).order("full_name").order("id").range(from, to);
      }),
      fetchAll((from, to) => supabase.from("attendances").select("user_id,date,slot_1_time,slot_1_status,slot_2_time,slot_2_status,slot_3_time,slot_3_status,slot_4_time,slot_4_status").gte("date", dates[0]).lte("date", date).order("date").order("user_id").range(from, to)),
      fetchAll((from, to) => supabase.from("leave_requests").select("user_id,type,status,start_date,end_date,reason,duration,session").lte("start_date", date).gte("end_date", dates[0]).order("start_date").order("user_id").range(from, to)),
    ]);
  } catch {
    return NextResponse.json({ error: "Gagal mengambil laporan" }, { status: 500 });
  }
  const employeeIds = new Set(employees.map(employee => employee.id));
  const filteredLeaves = (leaves as LeaveRequest[]).filter(leave => employeeIds.has(leave.user_id));
  const rows = attendanceExportRows(employees, attendances, dates, filteredLeaves);
  const employeeById = new Map(employees.map(employee => [employee.id, employee]));
  const leaveRows = filteredLeaves.map(leave => ({
    name: employeeById.get(leave.user_id)!.full_name, department: employeeById.get(leave.user_id)!.department || "Tanpa departemen", type: leaveTypeLabel[leave.type],
    duration: leaveDurationLabel(leave.duration, leave.session), session: leave.duration === "half_day" ? (leave.session === "morning" ? "Pagi" : "Siang") : "—",
    start_date: leave.start_date, end_date: leave.end_date,
    status: ({ pending: "Menunggu", approved: "Disetujui", rejected: "Ditolak" })[leave.status], reason: leave.reason,
  }));
  const buffer = await createAttendanceWorkbook(rows, leaveRows);
  const filenameDate = dates.length === 1 ? date : `${dates[0]}_${date}`;
  return new Response(buffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="laporan-absensi-${filenameDate}.xlsx"`, "Cache-Control": "private, no-store" } });
}
