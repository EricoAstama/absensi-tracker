import { ExternalLink, Search } from "lucide-react";
import { DashboardRefresh } from "@/components/DashboardRefresh";
import { AttendanceExport } from "@/components/AttendanceExport";
import { Topbar } from "@/components/Topbar";
import { displaySlotStatus, statusBadgeClass, statusLabel, type SlotNumber, type SlotStatus } from "@/lib/attendance";
import { calculateDailySummary } from "@/lib/attendance-summary";
import { formatTime, jakartaDate } from "@/lib/date-time";
import { fetchAll } from "@/lib/fetch-all";
import { getLeaveCoverage, leaveDurationLabel, leaveTypeLabel, type LeaveRequest } from "@/lib/leave";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function Matrix({ searchParams }: { searchParams: Promise<{ date?: string; department?: string }> }) {
  const params = await searchParams;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.date || "") ? params.date! : jakartaDate();
  const supabase = await createServerSupabaseClient();
  const [employees, attendances, leaves] = await Promise.all([
    fetchAll((from, to) => supabase.from("profiles").select("id,full_name,department").eq("role", "employee").order("full_name").order("id").range(from, to)),
    fetchAll((from, to) => supabase.from("attendances").select("user_id,slot_1_time,slot_1_status,slot_1_photo_url,slot_2_time,slot_2_status,slot_2_photo_url,slot_3_time,slot_3_status,slot_3_photo_url,slot_4_time,slot_4_status,slot_4_photo_url").eq("date", date).order("user_id").range(from, to)),
    fetchAll((from, to) => supabase.from("leave_requests").select("user_id,type,duration,session,status,start_date,end_date,reason").eq("status", "approved").lte("start_date", date).gte("end_date", date).order("user_id").range(from, to)),
  ]);
  const departments = [...new Set(employees.map(employee => employee.department).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "id"));
  const department = departments.includes(params.department || "") ? params.department! : "";
  const visibleEmployees = department ? employees.filter(employee => employee.department === department) : employees;
  const byUser = new Map(attendances.map(row => [row.user_id, row]));
  return <>
    <DashboardRefresh/><Topbar eyebrow="Monitoring" title="Matriks 4 slot"/>
    <AttendanceExport key={`${date}:${department}`} endDate={date} departments={departments} selectedDepartment={department}/>
    <form className="panel p-4 mb-4 flex flex-col sm:flex-row sm:items-end gap-3">
      <div><label htmlFor="matrix-date" className="label">Tanggal</label><input id="matrix-date" name="date" type="date" defaultValue={date} className="field mt-1 sm:max-w-48"/></div>
      <div><label htmlFor="matrix-department" className="label">Departemen</label><select id="matrix-department" name="department" defaultValue={department} className="field mt-1"><option value="">Semua departemen</option>{departments.map(value => <option key={value} value={value}>{value}</option>)}</select></div>
      <button className="btn btn-secondary"><Search size={15}/>Tampilkan matriks</button>
    </form>
    <div className="panel overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead><tr className="text-left bg-[#f6f8f5]">{["Pekerja", "07:30 · Masuk", "12:00 · Istirahat", "13:00 · Masuk", "16:30 · Pulang", "Ringkasan"].map(header => <th key={header} className="p-4 label">{header}</th>)}</tr></thead><tbody>
      {visibleEmployees.length ? visibleEmployees.map(employee => {
        const row = byUser.get(employee.id) as Record<string, string | null> | undefined;
        const requests = (leaves as LeaveRequest[]).filter(item => item.user_id === employee.id);
        const leave = requests[0];
        const coverage = getLeaveCoverage(requests);
        const summary = calculateDailySummary({ coverage, attendance: row || {}, date });
        return <tr key={employee.id} className="border-t border-[var(--line)]">
          <td className="p-4"><div className="font-bold">{employee.full_name}</div><div className="text-xs text-[var(--muted)]">{employee.department || "Tanpa departemen"}</div></td>
          {([1, 2, 3, 4] as SlotNumber[]).map(slot => {
            const time = row?.[`slot_${slot}_time`], photoUrl = row?.[`slot_${slot}_photo_url`];
            const exempt = coverage === "full_day" || (coverage === "morning" && slot <= 2) || (coverage === "afternoon" && slot >= 3);
            return <td className="p-4" key={slot}>{time ? <><b>{formatTime(time)}</b><div><Status status={displaySlotStatus(slot, time, row?.[`slot_${slot}_status`] as SlotStatus)}/></div>{photoUrl && <a href={photoUrl} target="_blank" rel="noopener noreferrer" aria-label={`Lihat selfie ${employee.full_name}, slot ${slot}`} className="inline-flex items-center gap-1 text-xs font-bold text-[#196c4a] mt-2"><ExternalLink size={12}/>Lihat selfie</a>}</> : exempt ? <span className="badge bg-[#e5f7ed] text-[#176b49]">Slot dibebaskan{leave ? ` · ${leaveTypeLabel[leave.type]}` : ""}</span> : <span className="text-[var(--muted)]">—</span>}</td>;
          })}
          <td className="p-4"><span className={`badge ${summary.needs_review ? "bg-red-50 text-red-700" : summary.daily_status === "leave" ? "bg-[#e5f7ed] text-[#176b49]" : "bg-gray-100 text-gray-700"}`}>{summary.needs_review ? "Perlu Tinjauan" : summary.daily_status === "leave" ? "Izin/Cuti/Sakit" : summary.daily_status === "partial_present" ? "Hadir 0,5 hari" : summary.daily_status === "present" ? "Hadir penuh" : "Berjalan"}</span>{leave && <div className="text-xs text-[var(--muted)] mt-1">{leaveDurationLabel(leave.duration, leave.session)}</div>}</td>
        </tr>;
      }) : <tr><td colSpan={6} className="p-8 text-center text-[var(--muted)]">{department ? "Belum ada pekerja di departemen ini." : "Belum ada akun employee."}</td></tr>}
    </tbody></table></div>
  </>;
}
function Status({ status }: { status: SlotStatus }) { return <span className={`badge mt-1 ${statusBadgeClass(status)}`}>{statusLabel(status)}</span>; }
