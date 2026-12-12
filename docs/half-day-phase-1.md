# Half-Day — Phase 1

Scope: schema dan validasi pengajuan saja. Window/grace period, pembebasan
slot Half-Day, pemilih durasi/sesi UI, approval UI, rekap, dan export Half-Day
belum diimplementasikan (Phase 2–7). Jangan mengaktifkan Half-Day kepada
pengguna sebelum consumer absensi/rekap pada phase berikutnya siap; consumer
existing masih memperlakukan pengajuan Approved sebagai izin satu hari penuh.

## Kontrak pengajuan

| Durasi | Sesi | Tanggal |
| --- | --- | --- |
| `full_day` (default) | `NULL` | Satu tanggal atau rentang inklusif |
| `half_day` | `morning` (Pagi) / `afternoon` (Siang) | Mulai = selesai |

`duration` tidak boleh NULL. Baris lama otomatis terbaca `full_day` / NULL;
nilai historis lainnya tidak ditulis ulang. Jenis `sick`, `leave`, dan
`permission` memakai aturan yang sama. Tanggal adalah tanggal kalender WIB,
bukan timestamp yang dikonversi menurut zona waktu browser.

`validateLeavePeriod()` memvalidasi dan menormalisasi input TypeScript.
Field yang tidak disertakan menghasilkan Full-Day tanpa sesi. Form existing
menggunakan helper ini dan tetap mengirim pengajuan Full-Day berstatus Pending,
dengan alasan, foto, watermark, dan autentikasi existing.

## Anti-overlap atomik

Migrasi `0014_half_day_leave.sql` mengaktifkan `btree_gist` dan menambahkan
exclusion constraint `leave_requests_no_active_overlap` pada:

- Pegawai yang sama.
- Rentang tanggal inklusif yang beririsan.
- Sesi yang beririsan: Full-Day `[0,2)`, Pagi `[0,1)`, Siang `[1,2)`.

Hanya status Pending dan Approved yang memblokir. Rejected tidak memblokir;
perubahan Rejected kembali ke status aktif tetap diperiksa. Dua Half-Day beda
sesi diperbolehkan, termasuk jika jenis pengajuannya berbeda.

Constraint berlaku pada INSERT, UPDATE, dan write langsung/bulk, termasuk
transaksi bersamaan. PostgreSQL menunggu transaksi pesaing dan menolak konflik
dengan SQLSTATE `23P01`; jika transaksi pertama rollback, transaksi pesaing
dapat berhasil. Karena proteksi berada pada tabel, RPC baru dan perubahan hak
akses tidak diperlukan. RLS, grant, batas alasan, dan kewajiban lampiran tetap
existing. Form menampilkan pesan overlap yang dapat dipahami pengguna.

## Persiapan migrasi (belum dijalankan ke produksi)

Gunakan runner migrasi yang menjalankan file dalam **satu transaksi**.
Migrasi membutuhkan extension `btree_gist`. Jangan mengubah migrasi 0001–0013.

Jika data existing mengandung overlap Pending/Approved, pembuatan constraint
akan gagal dan transaksi harus rollback. Tidak ada cleanup otomatis. Query
read-only berikut mengidentifikasi pasangan yang perlu ditinjau sebelum
migrasi; semua pengajuan sebelum Phase 1 adalah Full-Day:

```sql
select a.user_id, a.id as first_request, b.id as second_request,
       a.start_date, a.end_date, b.start_date, b.end_date
from public.leave_requests a
join public.leave_requests b on a.user_id = b.user_id and a.id < b.id
where a.status in ('pending', 'approved')
  and b.status in ('pending', 'approved')
  and a.start_date <= b.end_date
  and b.start_date <= a.end_date;
```

Jangan mengubah status atau menghapus data historis tanpa keputusan pemilik
data. Pengujian kegagalan migrasi mencakup rollback tanpa perubahan baris lama.

## Pengujian lokal

```sh
npm test
npm run test:db:leave
npm run lint
npm run build
```

Test database memerlukan Node.js dengan `node:test` dan Docker Linux pada
`/var/run/docker.sock`, serta image `postgres:17` (unduh dengan
`docker pull postgres:17` bila belum tersedia). Runner membuat container
sementara tanpa jaringan dan tanpa port publik, lalu menghapusnya setelah test.
Runner tidak membaca URL database atau kredensial Supabase dari environment.

Bootstrap lokal menyediakan schema `auth`, role, dan publication minimal;
schema aplikasi, fungsi, serta kebijakan RLS berasal dari migrasi asli 0001–0013.
Baris legacy dibuat sebelum migrasi 0014 untuk menguji upgrade. Ini pengujian
PostgreSQL nyata, bukan emulator atau pengujian HTTP PostgREST.

Coverage mencakup Full-Day legacy/multi-tanggal; Half-Day pada semua jenis;
validasi durasi/sesi/tanggal dan NULL; batas overlap inklusif; status aktif dan
Rejected; perubahan user/tanggal/durasi/sesi; RLS Employee/HC/Superadmin/anon;
alasan dan lampiran; transaksi INSERT bersamaan pada READ COMMITTED dan
REPEATABLE READ; INSERT vs approval; rollback pesaing; serta kegagalan migrasi
pada data lama yang sudah overlap.
