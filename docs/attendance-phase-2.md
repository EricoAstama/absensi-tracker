# Attendance — Phase 2

Implementasi hanya mencakup window absensi normal dan grace period.
Window kontekstual Half-Day, kalkulator rekap, dan perubahan laporan/UI
Half-Day pada Phase 3–7 belum diimplementasikan. Migrasi produksi belum
dijalankan.

## Aturan waktu (Asia/Jakarta)

| Slot | Window inklusif sampai detik | Target | Batas tepat waktu |
| --- | --- | --- | --- |
| S1 Masuk pagi | 05:00:00–09:30:59 | 07:30 | 07:40:59 |
| S2 Keluar istirahat | 09:31:00–12:15:59 | 12:00 | Tanpa grace |
| S3 Masuk istirahat | 12:16:00–14:30:59 | 13:00 | 13:10:59 |
| S4 Pulang kerja | 14:31:00–23:59:59 | 16:30 | Tanpa grace |

Pecahan detik dalam detik terakhir juga termasuk. Window diterapkan sebagai
interval setengah terbuka `[05:00,09:31)`, `[09:31,12:16)`, `[12:16,14:31)`,
dan `[14:31,tengah malam)`, sehingga tidak ada celah. Tap 00:00–04:59:59
ditolak RPC dengan `attendance_outside_window`, tanpa membuat baris absensi.

S1 pukul 07:41:00 dan S3 pukul 13:11:00 berstatus `late`. Durasi dihitung
dalam menit penuh dari target awal, bukan dari akhir grace: 07:41 = 11 menit,
07:45:59 = 15 menit. Dalam grace durasi keterlambatan adalah 0.

Perilaku S2 dan S4 existing dipertahankan: S2 sebelum 12:00 berstatus
`early_out` (label “Istirahat lebih awal”); S4 sebelum 16:30 `early_out`,
selama menit 16:30 `on_time`, mulai 16:31 `overtime`. Overtime pada S4 tidak
mengubah status/timestamp/bukti keterlambatan S1 atau S3.

## Server sebagai sumber kebenaran

Migrasi baru `0015_attendance_grace_period.sql` mengganti `record_attendance()`.
Signature tetap tiga parameter: koordinat dan URL selfie. Tidak ada parameter
waktu, slot, status atau mekanisme override jam dari client.

RPC mengambil `clock_timestamp()` sekali saat dipanggil setelah upload,
menentukan tanggal/slot/status dari waktu tersebut, lalu melakukan write
bersyarat pada slot yang masih kosong. Respons lama `slot` dan `time` tetap
ada, dengan field tambahan `status` dan `late_minutes`.

Form menampilkan estimasi slot yang diperbarui tiap detik. Estimasi window
tertutup atau slot sudah tercatat hanya berupa informasi, sehingga jam
perangkat yang berbeda tidak menghalangi RPC yang sah. Pengiriman tetap
memerlukan selfie, autentikasi dan lokasi valid. Pengecekan awal berbasis
tanggal/slot browser dihapus; keputusan izin dan duplikasi diperiksa RPC.
Konfirmasi menampilkan slot, waktu, status, dan durasi dari respons server,
termasuk ketika upload melewati pergantian slot/tanggal.

Dashboard employee menangani `getActiveSlot() === null` sebelum 05:00 dan
menggunakan label window dari helper bersama. Data awal form disertai tanggal
agar bukti hari sebelumnya tidak dianggap sebagai bukti hari ini.

## Kompatibilitas dan hak akses

- Migrasi 0001–0014 tidak diubah.
- Tidak ada backfill atau penulisan ulang data historis.
- Status tersimpan tetap digunakan saat menampilkan riwayat; aturan grace
  tidak mengubah arti status `late` yang sudah tersimpan.
- Validasi employee, foto Cloudinary milik pengguna, koordinat, geofence,
  serta pengecualian Approved Full-Day existing tetap dipertahankan.
- RLS, hak eksekusi RPC, trigger anti-overwrite, dan write atomik slot tetap
  dipertahankan. Tidak ada mekanisme koreksi tap.
- Migrasi harus diterapkan sebelum client baru agar field respons tambahan
  tersedia. Tidak ada deployment/migrasi produksi pada pekerjaan ini.

## Pengujian

```sh
npm test
npm run test:db:attendance
npm run test:db:leave
npm run lint
npm run build
```

Test database memerlukan Docker Linux pada `/var/run/docker.sock` dengan
image `postgres:17`. Runner membuat dan menghapus container lokal terisolasi
tanpa jaringan/port publik; tidak memakai URL database atau kredensial remote.
Seluruh migrasi 0001–0015 diuji pada PostgreSQL nyata.

Untuk boundary yang deterministik, runner mengganti satu pemanggilan
`clock_timestamp()` dalam definisi RPC **hanya pada database test sementara**.
Tidak ada test hook pada kode/migrasi produksi. Satu test tambahan memulihkan
RPC asli dan memastikan waktu kiriman client tidak mengganti waktu server.

Coverage mencakup boundary detik/pecahan detik, zona waktu, durasi keterlambatan,
riwayat tidak berubah, late + overtime, foto/GPS/geofence, izin Full-Day,
otorisasi/RLS, tap duplikat dan dua tap bersamaan. Test DOM memakai komponen
form asli dengan mock kamera/GPS/upload/Supabase untuk menguji pergantian slot,
penolakan setelah tengah malam dan selisih jam perangkat. Kamera fisik,
Cloudinary nyata, serta Supabase hosted tidak diuji.
