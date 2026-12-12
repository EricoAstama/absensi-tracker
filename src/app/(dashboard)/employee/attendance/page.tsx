import { ExternalLink } from "lucide-react";
import { AttendanceFlow } from "@/components/AttendanceFlow";
import { JakartaDateRefresh } from "@/components/JakartaDateRefresh";
import { Topbar } from "@/components/Topbar";
import { getDaySlots } from "@/lib/attendance";
import { getSessionProfile } from "@/lib/auth";
import { formatTime, jakartaDate } from "@/lib/date-time";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { coverageLabel, getLeaveCoverage } from "@/lib/leave";

export default async function Attendance() {
  const session = await getSessionProfile();
  const supabase = await createServerSupabaseClient();
  const now = new Date();
  const today = jakartaDate(now);
  const { data: attendance } = await supabase
    .from("attendances")
    .select("slot_1_time,slot_1_photo_url,slot_2_time,slot_2_photo_url,slot_3_time,slot_3_photo_url,slot_4_time,slot_4_photo_url")
    .eq("user_id", session!.user.id)
    .eq("date", today)
    .maybeSingle();
  const { data: approvedLeave, error } = await supabase.from("leave_requests")
    .select("status,duration,session").eq("user_id", session!.user.id).eq("status", "approved")
    .lte("start_date", today).gte("end_date", today);
  if (error) throw new Error(error.message);
  const coverage = getLeaveCoverage(approvedLeave || []);

  const row = attendance as Record<string, string | null> | null;
  return <>
    <JakartaDateRefresh serverTime={now.getTime()}/>
    <Topbar eyebrow="Presensi" title="Ambil selfie & lokasi"/>
    {coverage !== "none" && <div className="panel p-5 mb-4 text-sm font-bold text-[#176b49]" role="status">{coverageLabel[coverage]}</div>}
    {coverage !== "full_day" && <AttendanceFlow initialAttendance={attendance || {}} initialDate={today} coverage={coverage}/>}
    <section className="panel p-5 mt-5">
      <h2 className="font-extrabold">Bukti selfie hari ini</h2>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mt-4">
        {getDaySlots(coverage).map(slot => {
          const time = row?.[`slot_${slot.id}_time`];
          const photoUrl = row?.[`slot_${slot.id}_photo_url`];
          return <div key={slot.id} className="rounded-xl border border-[var(--line)] p-4">
            <p className="text-sm font-bold">{slot.name}</p>
            {slot.exempt && <p className="text-sm">Slot dibebaskan</p>}
            <p className="text-xs text-[var(--muted)] mt-1">{time ? `${formatTime(time)} WIB` : slot.exempt ? "Tidak ada bukti" : "Belum tercatat"}</p>
            {photoUrl && <a href={photoUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary w-full mt-3 text-sm"><ExternalLink size={15}/>Lihat selfie</a>}
          </div>;
        })}
      </div>
    </section>
  </>;
}
