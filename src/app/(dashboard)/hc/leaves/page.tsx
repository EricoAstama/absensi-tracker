import Link from "next/link";
import { AdminLeaveList, type AdminLeaveItem } from "@/components/AdminLeaveList";
import { DashboardRefresh } from "@/components/DashboardRefresh";
import { Topbar } from "@/components/Topbar";
import { WeekBoundaryRefresh } from "@/components/WeekBoundaryRefresh";
import { formatDate, nextWeek, previousWeek, weekRange, weekRangeFromStart } from "@/lib/date-time";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const PAGE_SIZE = 25;
const SELECT = "id,type,duration,session,start_date,end_date,reason,status,attachment_url,rejection_note,created_at,profile:profiles!leave_requests_user_id_fkey(full_name,department)";

export default async function Leaves({ searchParams }: { searchParams: Promise<{ tab?: string; week?: string; page?: string }> }) {
  const params = await searchParams;
  const history = params.tab === "history";
  const currentWeek = weekRange();
  const week = weekRangeFromStart(params.week);
  const requestedPage = Number(params.page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const supabase = await createServerSupabaseClient();

  let query = supabase.from("leave_requests").select(SELECT, { count: "exact" });
  if (history) {
    query = query.in("status", ["approved", "rejected"])
      .lte("start_date", week.end).gte("end_date", week.start);
  } else {
    query = query.eq("status", "pending");
  }
  const { data, count, error } = await query.order("created_at", { ascending: false })
    .order("id", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const items = (data || []).map(item => ({
    ...item,
    profile: Array.isArray(item.profile) ? item.profile[0] || null : item.profile,
  })) as AdminLeaveItem[];
  const totalPages = Math.ceil((count || 0) / PAGE_SIZE);
  const pageUrl = (target: number) => history
    ? `/hc/leaves?tab=history${week.start === currentWeek.start ? "" : `&week=${week.start}`}&page=${target}`
    : `/hc/leaves?page=${target}`;

  return <>
    <DashboardRefresh />
    {history && !params.week && <WeekBoundaryRefresh />}
    <Topbar eyebrow="Persetujuan" title="Izin & cuti" />
    <nav aria-label="Daftar pengajuan" className="panel grid grid-cols-2 gap-1 p-1 mb-5">
      <Link href="/hc/leaves" aria-current={!history ? "page" : undefined} className={`rounded-xl px-4 py-3 text-center text-sm font-bold ${!history ? "bg-[#196c4a] text-white" : "text-[var(--muted)] hover:bg-[#f1f6f2]"}`}>Menunggu</Link>
      <Link href="/hc/leaves?tab=history" aria-current={history ? "page" : undefined} className={`rounded-xl px-4 py-3 text-center text-sm font-bold ${history ? "bg-[#196c4a] text-white" : "text-[var(--muted)] hover:bg-[#f1f6f2]"}`}>Riwayat</Link>
    </nav>
    {history ? <section className="panel p-4 sm:p-5 mb-5" aria-label="Navigasi minggu">
      <p className="label">Tanggal izin · WIB</p>
      <p className="font-bold mt-1">{formatDate(week.start)} – {formatDate(week.end)}</p>
      <div className="flex flex-wrap gap-2 mt-4">
        <Link className="btn btn-secondary text-sm" href={`/hc/leaves?tab=history&week=${previousWeek(week.start)}`}>← Minggu sebelumnya</Link>
        {week.start < currentWeek.start && <Link className="btn btn-secondary text-sm" href={nextWeek(week.start) === currentWeek.start ? "/hc/leaves?tab=history" : `/hc/leaves?tab=history&week=${nextWeek(week.start)}`}>Minggu berikutnya →</Link>}
        <Link className="btn btn-secondary text-sm" href="/hc/leaves?tab=history">Minggu ini</Link>
      </div>
    </section> : <p className="text-sm text-[var(--muted)] mb-4">Semua pengajuan tertunda, termasuk izin di luar minggu ini. Terbaru lebih dulu.</p>}
    {error ? <p role="alert" className="rounded-xl bg-red-50 text-red-700 p-4">Data pengajuan gagal dimuat: {error.message}</p> : <>
      <AdminLeaveList items={items} emptyMessage={history ? "Belum ada pengajuan yang diputuskan pada minggu ini." : "Belum ada pengajuan yang menunggu keputusan."} />
      {totalPages > 1 && <nav aria-label="Halaman pengajuan" className="flex items-center justify-between gap-3 mt-5 text-sm">
        {page > 1 ? <Link className="btn btn-secondary" href={pageUrl(page - 1)}>← Sebelumnya</Link> : <span />}
        <span className="text-center text-[var(--muted)]">Halaman {page} dari {totalPages} · {count} pengajuan</span>
        {page < totalPages ? <Link className="btn btn-secondary" href={pageUrl(page + 1)}>Berikutnya →</Link> : <span />}
      </nav>}
    </>}
  </>;
}
