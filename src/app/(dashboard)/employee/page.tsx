import Link from "next/link";
import { ArrowRight, CalendarDays, Clock3, MapPin } from "lucide-react";
import { AttendanceCard } from "@/components/AttendanceCard";
import { Topbar } from "@/components/Topbar";
import { displaySlotStatus, getActiveSlot, slots, type SlotStatus } from "@/lib/attendance";
import { getSessionProfile } from "@/lib/auth";
import { formatTime, jakartaDate, monthRange } from "@/lib/date-time";
import { leaveTypeLabel, type LeaveType } from "@/lib/leave";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const windows = ["00:00–09:30", "09:31–12:15", "12:16–14:30", "14:31–23:59"];

export default async function Employee() {
  const session = await getSessionProfile();
  const supabase = await createServerSupabaseClient();
  const today = jakartaDate();
  const { start, nextMonth } = monthRange();
  const [{ data: attendance }, { data: monthly }, { data: offices }, { data: approvedLeave }] = await Promise.all([
    supabase.from("attendances").select("slot_1_time,slot_1_status,slot_1_photo_url,slot_2_time,slot_2_status,slot_2_photo_url,slot_3_time,slot_3_status,slot_3_photo_url,slot_4_time,slot_4_status,slot_4_photo_url").eq("user_id", session!.user.id).eq("date", today).maybeSingle(),
    supabase.from("attendances").select("date,slot_1_status,slot_2_status,slot_3_status,slot_4_status").eq("user_id", session!.user.id).gte("date", start).lt("date", nextMonth),
    supabase.from("company_locations").select("name").eq("is_active", true).order("name"),
    supabase.from("leave_requests").select("type").eq("user_id", session!.user.id).eq("status", "approved").lte("start_date", today).gte("end_date", today).limit(1).maybeSingle(),
  ]);
  const attendanceRow = attendance as Record<string, string | null> | null;
  const active = getActiveSlot();
  const next = slots[active - 1];
  const filled = [1, 2, 3, 4].filter(n => Boolean(attendanceRow?.[`slot_${n}_time`])).length;
  const late = (monthly || []).reduce((total, row) => total + [row.slot_1_status, row.slot_2_status, row.slot_3_status, row.slot_4_status].filter(value => value === "late" || value === "early_out").length, 0);
  const totalSlots = (monthly || []).reduce((total, row) => total + [row.slot_1_status, row.slot_2_status, row.slot_3_status, row.slot_4_status].filter(Boolean).length, 0);
  const accuracy = totalSlots ? Math.round((totalSlots - late) / totalSlots * 100) : 0;
  const officeLabel = !offices?.length ? "Belum ada lokasi aktif" : offices.length === 1 ? offices[0].name : `${offices.length} lokasi aktif`;
  const leaveLabel = approvedLeave ? leaveTypeLabel[approvedLeave.type as LeaveType] : null;
  return <>
    <Topbar eyebrow="Ringkasan pekerja" title={`Selamat datang, ${session!.profile.full_name}.`}/>
    <section className="rounded-[22px] bg-[#173f30] text-white p-5 sm:p-6 md:p-8 mb-6 md:mb-7 relative overflow-hidden">
      <div className="absolute w-64 h-64 rounded-full bg-[#2e674f] -right-20 -top-32"/>
      <div className="relative flex flex-col md:flex-row justify-between gap-5">
        <div>
          <p className="text-white/60 text-sm mb-2">{leaveLabel ? "Status hari ini" : "Slot aktif sekarang"}</p>
          <h2 className="text-2xl sm:text-3xl font-black">{leaveLabel ? `${leaveLabel} disetujui` : <>{next.name} <span className="text-[var(--lime)]">{next.target}</span></>}</h2>
          {leaveLabel ? <p className="text-sm text-white/70 mt-4">Anda tidak perlu presensi hari ini.</p> : <div className="flex flex-wrap gap-3 sm:gap-4 mt-4 text-xs text-white/70"><span className="flex gap-1"><Clock3 size={14}/>{windows[active - 1]}</span><span className="flex gap-1"><MapPin size={14}/>{officeLabel}</span></div>}
        </div>
        {!leaveLabel && <Link href="/employee/attendance" className="btn bg-[var(--lime)] text-[#123c2d] w-full sm:w-auto self-start md:self-end">Ambil presensi <ArrowRight size={17}/></Link>}
      </div>
    </section>
    <div className="flex items-end justify-between gap-3 mb-4"><div><p className="label">Hari ini</p><h2 className="text-lg sm:text-xl font-extrabold mt-1">Perjalanan harianmu</h2></div><span className="badge bg-white border border-[var(--line)] shrink-0"><CalendarDays size={13}/> {leaveLabel || `${filled} / 4`}</span></div>
    {leaveLabel ? <div className="panel p-5 text-sm">{leaveLabel} disetujui. Empat slot presensi hari ini tidak diwajibkan.</div> : <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">{slots.map(s => { const time = attendanceRow?.[`slot_${s.id}_time`]; return <AttendanceCard key={s.id} slot={s.id} name={s.name} target={s.target} icon={s.icon} time={formatTime(time) || undefined} status={displaySlotStatus(s.id, time, attendanceRow?.[`slot_${s.id}_status`] as SlotStatus)} photoUrl={attendanceRow?.[`slot_${s.id}_photo_url`]} active={s.id === active}/>; })}</section>}
    <section className="panel p-5 mt-6 md:mt-7"><p className="label">Catatan bulan ini</p><div className="grid grid-cols-3 gap-3 mt-5"><Stat n={String(monthly?.length || 0)} text="Hari hadir"/><Stat n={String(late)} text="Pelanggaran waktu"/><Stat n={`${accuracy}%`} text="Ketepatan"/></div></section>
  </>;
}

function Stat({ n, text }: { n: string; text: string }) { return <div><strong className="text-2xl sm:text-3xl">{n}</strong><p className="text-[11px] sm:text-xs text-[var(--muted)] mt-1">{text}</p></div>; }
