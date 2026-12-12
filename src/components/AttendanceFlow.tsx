/* eslint-disable @next/next/no-img-element */
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, LocateFixed, MapPin, RefreshCw } from "lucide-react";
import type { LeaveCoverage } from "@/lib/leave";
import { displaySlotStatus, getActiveSlot, getDaySlots, slots, statusLabel, type RecordedAttendance } from "@/lib/attendance";
import { jakartaDate } from "@/lib/date-time";
import { matchGeofence } from "@/lib/haversine";
import { createClient } from "@/lib/supabase/client";

type Phase="ready"|"starting"|"camera"|"preview"|"saving"|"done";
type Office={id:string;name:string;latitude:number;longitude:number;radius_meters:number};
type AttendanceTimes=Partial<Record<`slot_${1|2|3|4}_time`,string|null>>;

function recordedTime(value:string){return new Intl.DateTimeFormat("id-ID",{timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value))}

export function AttendanceFlow({initialAttendance,initialDate,coverage="none"}:{initialAttendance:AttendanceTimes;initialDate:string;coverage?:LeaveCoverage}){
  const router=useRouter();
  const[phase,setPhase]=useState<Phase>("ready"),[error,setError]=useState(""),[photo,setPhoto]=useState<Blob|null>(null),[preview,setPreview]=useState(""),[location,setLocation]=useState<GeolocationCoordinates|null>(null),[offices,setOffices]=useState<Office[]>([]),[locationsLoaded,setLocationsLoaded]=useState(false),[cameraReady,setCameraReady]=useState(false);
  const[attendance,setAttendance]=useState({date:initialDate,times:initialAttendance});
  const[recorded,setRecorded]=useState<RecordedAttendance|null>(null);
  const[now,setNow]=useState(()=>new Date());
  const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null);
  const scheduleCurrent = jakartaDate(now) === initialDate;
  const slot = scheduleCurrent ? getActiveSlot(now, coverage) : null;
  const info = slot ? getDaySlots(coverage)[slot-1] : null;
  const existingTime = slot && (initialAttendance[`slot_${slot}_time`] ||
    (attendance.date === initialDate && attendance.times[`slot_${slot}_time`]));

  const locationMatch=useMemo(()=>location?matchGeofence({latitude:location.latitude,longitude:location.longitude},offices):null,[location,offices]);
  const office=locationMatch?.location||null,distance=locationMatch?.distanceMeters??null,inside=locationMatch?.inside??false;

  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),1000);return()=>clearInterval(timer)},[]);
  useEffect(()=>{createClient().from("company_locations").select("id,name,latitude,longitude,radius_meters").eq("is_active",true).order("name").then(({data,error})=>{setLocationsLoaded(true);if(error)setError("Lokasi kantor belum dapat dimuat. Hubungi administrator.");else if(!data?.length)setError("Belum ada lokasi kantor aktif.");else setOffices(data)})},[]);
  useEffect(()=>{if(phase==="camera"&&video.current&&stream.current){video.current.srcObject=stream.current;video.current.play().catch(()=>setError("Preview kamera gagal dimulai. Tutup aplikasi kamera lain lalu coba lagi."))}},[phase]);
  useEffect(()=>{if(!photo){setPreview("");return}const url=URL.createObjectURL(photo);setPreview(url);return()=>URL.revokeObjectURL(url)},[photo]);
  useEffect(()=>()=>stream.current?.getTracks().forEach(track=>track.stop()),[]);

  useEffect(() => {
    if (recorded && jakartaDate(new Date(recorded.time)) < initialDate) {
      setRecorded(null);
      setPhoto(null);
      setPhase("ready");
    }
  }, [initialDate, recorded]);

  function locate(){setError("");if(!navigator.geolocation){setError("Perangkat ini tidak mendukung GPS.");return}navigator.geolocation.getCurrentPosition(p=>setLocation(p.coords),e=>setError(e.code===1?"Izin lokasi ditolak. Aktifkan lokasi presisi di pengaturan browser.":"Lokasi belum terbaca. Pindah ke area terbuka dan coba lagi."),{enableHighAccuracy:true,timeout:15000,maximumAge:0})}
  async function startCamera(){setError("");setCameraReady(false);setPhase("starting");if(!navigator.mediaDevices?.getUserMedia){setError("Browser ini tidak mendukung akses kamera. Gunakan Chrome atau Safari terbaru melalui HTTPS.");setPhase("ready");return}try{stream.current=await navigator.mediaDevices.getUserMedia({video:{facingMode:"user",width:{ideal:1280},height:{ideal:960}},audio:false});setPhase("camera")}catch(e){const name=e instanceof DOMException?e.name:"";setError(name==="NotAllowedError"?"Izin kamera ditolak. Izinkan kamera di pengaturan browser lalu coba lagi.":"Kamera tidak dapat dibuka. Pastikan kamera tidak dipakai aplikasi lain.");setPhase("ready")}}
  function capture(){const v=video.current;if(!v||!cameraReady||!v.videoWidth){setError("Kamera belum siap. Tunggu preview muncul sebelum mengambil foto.");return}const canvas=document.createElement("canvas");canvas.width=v.videoWidth;canvas.height=v.videoHeight;const context=canvas.getContext("2d");if(!context){setError("Foto gagal diproses oleh browser.");return}context.translate(canvas.width,0);context.scale(-1,1);context.drawImage(v,0,0);canvas.toBlob(blob=>{if(!blob){setError("Foto gagal dibuat. Coba ambil ulang.");return}setPhoto(blob);stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;setPhase("preview")},"image/jpeg",0.86)}
  async function submit() {
    if (!photo || !location || !office || !inside) {
      setError("Selfie dan lokasi yang valid wajib tersedia sebelum presensi dikirim.");
      return;
    }
    setPhase("saving");
    setError("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sesi berakhir. Silakan masuk kembali.");
      // Browser time is an estimate only. The RPC checks leave and chooses
      // the slot after upload; its conditional write prevents duplicate taps.
      const signResponse = await fetch("/api/cloudinary-sign", { method: "POST" });
      if (!signResponse.ok) throw new Error("Gagal menyiapkan upload foto.");
      const sign = await signResponse.json();
      const form = new FormData();
      form.append("file", photo, "selfie.jpg");
      form.append("api_key", sign.apiKey);
      form.append("timestamp", String(sign.timestamp));
      form.append("signature", sign.signature);
      form.append("folder", sign.folder);
      const upload = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloudName}/image/upload`, { method: "POST", body: form });
      if (!upload.ok) throw new Error("Upload selfie gagal.");
      const image = await upload.json();
      const { data: result, error: saveError } = await supabase.rpc("record_attendance", {
        p_latitude: location.latitude, p_longitude: location.longitude, p_photo_url: image.secure_url,
      });
      if (saveError) {
        if (saveError.message.includes("attendance_outside_window")) throw new Error("Presensi belum dibuka. Silakan kirim mulai pukul 05:00 WIB.");
        if (saveError.message.includes("attendance_exempt_approved_leave")) {
          router.refresh();
          throw new Error("Slot pada waktu server dibebaskan oleh pengajuan yang telah disetujui.");
        }
        if (saveError.message.includes("attendance_slot_already_recorded")) throw new Error("Slot presensi menurut waktu server sudah tercatat dan tidak dapat diulang.");
        if (saveError.message.includes("outside_geofence")) throw new Error("Lokasi di luar area kantor. Perbarui lokasi dan coba lagi.");
        throw new Error(saveError.message);
      }
      const saved = result as RecordedAttendance;
      const date = jakartaDate(new Date(saved.time));
      setAttendance(value => ({ date, times: {
        ...(value.date === date ? value.times : {}), [`slot_${saved.slot}_time`]: saved.time,
      } }));
      setRecorded(saved);
      setPhase("done");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Presensi gagal disimpan.");
      setPhase("preview");
    }
  }
  function retry(){setPhoto(null);setPreview("");startCamera()}

  if(phase==="done"&&recorded)return <div className="panel p-7 sm:p-10 text-center"><CheckCircle2 className="mx-auto text-[#196c4a]" size={54}/><h2 className="text-2xl font-black mt-4">Presensi berhasil!</h2><p className="text-[var(--muted)] mt-2">{slots[recorded.slot-1].name} telah tersimpan pukul {recordedTime(recorded.time)} WIB dan sekarang terkunci.</p><p className="text-sm mt-2">{statusLabel(displaySlotStatus(recorded.slot,recorded.time,recorded.status))}{recorded.late_minutes>0?` · ${recorded.late_minutes} menit dari target`:""}</p><a href="/employee" className="btn btn-primary mt-6">Kembali ke ringkasan</a></div>;
  return <div className="grid lg:grid-cols-[1.3fr_.7fr] gap-4 md:gap-5">
    <div className="panel p-3 sm:p-5"><div className="aspect-[3/4] sm:aspect-[4/3] max-h-[68vh] rounded-2xl bg-[#183b2e] overflow-hidden grid place-items-center relative">
      {phase==="camera"?<><video ref={video} autoPlay muted playsInline onLoadedMetadata={()=>setCameraReady(true)} className="w-full h-full object-cover -scale-x-100"/><button type="button" disabled={!cameraReady} onClick={capture} className="absolute bottom-5 h-16 w-16 rounded-full border-4 border-white bg-white/30 disabled:opacity-40" aria-label="Ambil foto"/></>:preview?<img src={preview} alt="Pratinjau selfie" className="w-full h-full object-cover"/>:<div className="text-center text-white/65 px-5"><Camera size={45} className="mx-auto mb-3"/><p className="font-bold">{phase==="starting"?"Membuka kamera…":"Selfie untuk verifikasi"}</p><p className="text-xs mt-1">Wajah harus terlihat jelas dan pencahayaan cukup</p></div>}
    </div>{phase==="ready"&&<button className="btn btn-primary w-full mt-3" onClick={startCamera}><Camera size={17}/>Aktifkan kamera</button>}{phase==="preview"&&<button className="btn btn-secondary w-full mt-3" onClick={retry}><RefreshCw size={16}/>Ambil ulang</button>}</div>
    <aside className="space-y-4">{existingTime&&info&&<div className="panel p-5" role="status"><p className="font-bold">Slot sudah tercatat</p><p className="text-sm text-[var(--muted)] mt-2">{info.name} tersimpan pukul {recordedTime(existingTime)} WIB. Waktu server akan menentukan slot saat pengiriman; slot yang sama tidak dapat ditimpa.</p></div>}<div className="panel p-5"><p className="label">Estimasi slot aktif</p><h2 className="text-xl font-black mt-2">{!scheduleCurrent?"Menunggu jadwal dari server":info?.name||(coverage==="none"?"Presensi belum dibuka":"Tidak ada slot aktif")}</h2><p className="text-sm text-[var(--muted)]">{!scheduleCurrent?"Waktu server menentukan slot saat pengiriman.":info?`Target ${info.target} · ${info.window} WIB`:coverage==="morning"?"Mulai 11:30 WIB":coverage==="afternoon"?"05:00–12:30 WIB":"Mulai 05:00 WIB"}</p>{(slot===1||slot===3)&&<p className="text-xs text-[var(--muted)] mt-1">Batas tepat waktu {slot===1?"07:40:59":"13:10:59"} WIB</p>}</div>
      <div className="panel p-5"><div className="flex justify-between gap-2"><p className="label">Verifikasi lokasi</p>{distance!==null&&<span className={`badge ${inside?"bg-[#e5f7ed] text-[#176b49]":"bg-red-50 text-red-700"}`}>{inside?"Dalam area":"Di luar semua area"}</span>}</div><div className="h-28 rounded-xl bg-[#e6eee9] mt-3 grid place-items-center text-[#196c4a]"><MapPin size={30}/></div><p className="font-bold mt-3">{office?.name||(locationsLoaded?`${offices.length} lokasi aktif tersedia`:"Memuat lokasi…")}</p><p className="text-xs text-[var(--muted)]">{location&&distance!==null?`Akurasi ±${Math.round(location.accuracy)} m · jarak ${Math.round(distance)} m · radius ${office?.radius_meters} m`:`Lokasi belum diverifikasi · ${offices.length} area aktif`}</p><button onClick={locate} disabled={!offices.length} className="btn btn-secondary w-full mt-3 disabled:opacity-50"><LocateFixed size={16}/>{location?"Perbarui lokasi":"Verifikasi lokasi"}</button></div>
      {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-700 text-sm p-3">{error}</p>}<button disabled={!photo||!inside||phase==="saving"} onClick={submit} className="btn btn-primary w-full disabled:opacity-40">{phase==="saving"?"Mengunggah & menyimpan…":"Kirim presensi"}</button>
    </aside>
  </div>;
}
