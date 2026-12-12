import Link from "next/link";
import { ArrowRight, CalendarDays, Clock3, MapPin } from "lucide-react";
import { AttendanceCard } from "@/components/AttendanceCard";
import { JakartaDateRefresh } from "@/components/JakartaDateRefresh";
import { Topbar } from "@/components/Topbar";
import { displaySlotStatus, getActiveSlot, getDaySlots, type SlotStatus } from "@/lib/attendance";
import { calculateDailySummary } from "@/lib/attendance-summary";
import { getSessionProfile } from "@/lib/auth";
import { formatTime, jakartaDate, monthRange } from "@/lib/date-time";
import { coverageLabel, getLeaveCoverage } from "@/lib/leave";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function Employee() {
  const session = await getSessionProfile();
  const supabase = await createServerSupabaseClient();
  const now = new Date();
  const today = jakartaDate(now);
  const { start, nextMonth } = monthRange(now);
  const [{ data: attendance }, { data: monthly }, { data: offices }, { data: approvedLeave, error: leaveError }] = await Promise.all([
    supabase.from("attendances").select("slot_1_time,slot_1_status,slot_1_photo_url,slot_2_time,slot_2_status,slot_2_photo_url,slot_3_time,slot_3_status,slot_3_photo_url,slot_4_time,slot_4_status,slot_4_photo_url").eq("user_id", session!.user.id).eq("date", today).maybeSingle(),
    supabase.from("attendances").select("date,slot_1_time,slot_1_status,slot_2_time,slot_2_status,slot_3_time,slot_3_status,slot_4_time,slot_4_status").eq("user_id", session!.user.id).gte("date", start).lt("date", nextMonth),
    supabase.from("company_locations").select("name").eq("is_active", true).order("name"),
    supabase.from("leave_requests").select("status,duration,session,start_date,end_date").eq("user_id", session!.user.id).eq("status", "approved").lt("start_date", nextMonth).gte("end_date", start),
  ]);
  const attendanceRow = attendance as Record<string, string | null> | null;
  if (leaveError) throw new Error(leaveError.message);
  const coverageOn = (date: string) => getLeaveCoverage((approvedLeave || []).filter(
    leave => leave.start_date <= date && date <= leave.end_date
  ));
  const coverage = coverageOn(today);
  const slots = getDaySlots(coverage);
  const active = getActiveSlot(now, coverage);
  const next = slots.find(slot => slot.id === active);
  const required = slots.filter(slot => !slot.exempt);
  const filled = required.filter(slot => attendanceRow?.[`slot_${slot.id}_time`]).length;
  const dailySummary = calculateDailySummary({ coverage, date: today, attendance: attendanceRow || {}, now });
  const monthlySummaries = (monthly || []).map(row => {
    const times = row as Record<string, string | null>;
    return calculateDailySummary({
      coverage: coverageOn(row.date), date: row.date, attendance: times, now,
    });
  });
  const daysPresent = monthlySummaries.filter(summary => summary.present_portion > 0).length;
  const late = (monthly || []).reduce((count, row) => {
    const dayCoverage = coverageOn(row.date);
    return count + getDaySlots(dayCoverage).filter(slot => !slot.exempt)
      .filter(slot => row[`slot_${slot.id}_time`] && (row[`slot_${slot.id}_status`] === "late" || row[`slot_${slot.id}_status`] === "early_out")).length;
  }, 0);
  const presentPortion = monthlySummaries.reduce((total, summary) => total + summary.present_portion, 0);
  const leavePortion = monthlySummaries.reduce((total, summary) => total + summary.leave_portion, 0);
  const reviewCount = monthlySummaries.filter(summary => summary.needs_review).length;
  const officeLabel = !offices?.length ? "Belum ada lokasi aktif" : offices.length === 1 ? offices[0].name : `${offices.length} lokasi aktif`;
  return <>
    <JakartaDateRefresh serverTime={now.getTime()}/>
    <Topbar eyebrow="Ringkasan pekerja" title={`Selamat datang, ${session!.profile.full_name}.`}/>
    <section className="rounded-[22px] bg-[#173f30] text-white p-5 sm:p-6 md:p-8 mb-6 md:mb-7 relative overflow-hidden">
      <div className="absolute w-64 h-64 rounded-full bg-[#2e674f] -right-20 -top-32"/>
      <div className="relative flex flex-col md:flex-row justify-between gap-5">
        <div>
          <p className="text-white/60 text-sm mb-2">Slot aktif sekarang</p>
          <h2 className="text-2xl sm:text-3xl font-black">{next ? <>{next.name} <span className="text-[var(--lime)]">{next.target}</span></> : coverage === "none" ? "Presensi belum dibuka" : "Tidak ada slot aktif"}</h2>
          {coverage !== "none" && <p className="text-sm text-white/70 mt-4">{coverageLabel[coverage]}</p>}
          {required.length > 0 && <div className="flex flex-wrap gap-3 sm:gap-4 mt-4 text-xs text-white/70"><span className="flex gap-1"><Clock3 size={14}/>{next?.window || required.map(slot => slot.window).join(" · ")}</span><span className="flex gap-1"><MapPin size={14}/>{officeLabel}</span></div>}
        </div>
        {required.length > 0 && <Link href="/employee/attendance" className="btn bg-[var(--lime)] text-[#123c2d] w-full sm:w-auto self-start md:self-end">Ambil presensi <ArrowRight size={17}/></Link>}
      </div>
    </section>
    <div className="flex items-end justify-between gap-3 mb-4"><div><p className="label">Hari ini</p><h2 className="text-lg sm:text-xl font-extrabold mt-1">Perjalanan harianmu</h2></div><span className="badge bg-white border border-[var(--line)] shrink-0"><CalendarDays size={13}/> {filled} / {required.length}</span></div>
    <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">{slots.map(s => { const time = attendanceRow?.[`slot_${s.id}_time`]; return <AttendanceCard key={s.id} slot={s.id} name={s.name} target={s.target} icon={s.icon} time={formatTime(time) || undefined} status={displaySlotStatus(s.id, time, attendanceRow?.[`slot_${s.id}_status`] as SlotStatus)} photoUrl={attendanceRow?.[`slot_${s.id}_photo_url`]} exempt={s.exempt} active={s.id === active}/>; })}</section>
    {dailySummary.needs_review && <section className="panel p-5 mt-6 border border-red-200"><p className="label text-red-700">Perlu tinjauan</p><p className="text-sm mt-2 text-red-700">{dailySummary.review_reasons.join(" · ")}</p></section>}
    <section className="panel p-5 mt-6 md:mt-7"><p className="label">Rekap bulan ini</p><div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-5"><Stat n={String(daysPresent)} text="Hari hadir"/><Stat n={presentPortion.toFixed(1)} text="Porsi hadir"/><Stat n={leavePortion.toFixed(1)} text="Porsi izin"/><Stat n={String(reviewCount)} text="Perlu tinjauan"/><Stat n={String(late)} text="Alasan tinjauan"/></div></section>
  </>;
}

function Stat({ n, text }: { n: string; text: string }) { return <div><strong className="text-2xl sm:text-3xl">{n}</strong><p className="text-[11px] sm:text-xs text-[var(--muted)] mt-1">{text}</p></div>; }
