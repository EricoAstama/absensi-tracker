"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

import { leaveDurationLabel, type LeaveDuration, type LeaveSession } from "@/lib/leave";

export type AdminLeaveItem={id:string;type:string;duration:LeaveDuration;session:LeaveSession|null;start_date:string;end_date:string;reason:string;status:string|null;attachment_url:string|null;rejection_note:string|null;profile:{full_name:string;department:string|null}|null};
const typeLabel:Record<string,string>={sick:"Sakit",leave:"Cuti",permission:"Izin"};
export function AdminLeaveList({ items, emptyMessage = "Pengajuan employee akan muncul otomatis di sini." }: { items: AdminLeaveItem[]; emptyMessage?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [processed, setProcessed] = useState<string[]>([]);
  const visibleItems = items.filter(item => !processed.includes(item.id));

  async function update(id: string, status: "approved" | "rejected") {
    let note: string | null = null;
    if (status === "rejected") {
      note = window.prompt("Tuliskan alasan penolakan:")?.trim() || null;
      if (!note) {
        setError("Alasan penolakan wajib diisi.");
        return;
      }
    }
    setBusy(id);
    setError("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sesi berakhir. Silakan masuk kembali.");
      const { data, error: updateError } = await supabase.from("leave_requests")
        .update({ status, approved_by: user.id, rejection_note: note })
        .eq("id", id).eq("status", "pending").select("id").maybeSingle();
      if (updateError) throw new Error(updateError.code === "23P01"
        ? "Tanggal atau sesi bertumpang tindih dengan pengajuan lain."
        : updateError.message);
      if (!data) setError("Pengajuan sudah diproses atau tidak dapat diperbarui.");
      else setProcessed(previous => [...previous, id]);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pengajuan gagal diperbarui.");
    } finally {
      setBusy("");
    }
  }
  return <div className="space-y-4">{error&&<p role="alert" className="rounded-xl bg-red-50 text-red-700 p-3 text-sm">{error}</p>}{visibleItems.length?visibleItems.map(item=><article key={item.id} className="panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4"><div className="h-11 w-11 rounded-full bg-[#e2eee7] grid place-items-center font-bold shrink-0">{item.profile?.full_name.split(" ").map(value=>value[0]).slice(0,2).join("")||"?"}</div><div className="flex-1 min-w-0"><h2 className="font-bold">{item.profile?.full_name||"Pekerja"} <span className="badge bg-[#fff4db] text-[#8a6313] ml-2">{typeLabel[item.type]||item.type}</span></h2><p className="text-sm text-[var(--muted)]">{leaveDurationLabel(item.duration, item.session)} · {item.start_date}{item.end_date!==item.start_date?` – ${item.end_date}`:""} · {item.profile?.department||"Tanpa departemen"}</p><p className="text-sm mt-2">{item.reason}</p>{item.attachment_url&&<a href={item.attachment_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-[#196c4a] mt-2"><ExternalLink size={12}/>Lihat lampiran</a>}</div>{item.status==="pending"?<div className="flex gap-2 w-full sm:w-auto"><button disabled={Boolean(busy)} onClick={()=>update(item.id,"rejected")} className="btn btn-secondary text-red-600 flex-1 sm:flex-none justify-center"><X size={16}/>Tolak</button><button disabled={Boolean(busy)} onClick={()=>update(item.id,"approved")} className="btn btn-primary flex-1 sm:flex-none justify-center"><Check size={16}/>Setujui</button></div>:<span className={`badge ${item.status==="approved"?"bg-[#e5f7ed] text-[#176b49]":"bg-red-50 text-red-700"}`}>{item.status==="approved"?"Disetujui":"Ditolak"}</span>}</article>):<div className="panel p-12 text-center"><h2 className="font-black text-xl">Belum ada pengajuan</h2><p className="text-sm text-[var(--muted)] mt-2">{emptyMessage}</p></div>}</div>}
