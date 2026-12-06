# Presensi Half-Day

Pengajuan yang disetujui menentukan slot wajib untuk tanggal Asia/Jakarta.

| Pengajuan disetujui | Slot wajib | Window kontekstual |
| --- | --- | --- |
| Tidak ada | S1–S4 | Window normal Phase 2 |
| Pagi | S3, S4 | S3 dibuka 11:30 WIB |
| Siang | S1, S2 | S2 ditutup setelah menit 12:30 WIB |
| Full-Day atau kedua sesi | Tidak ada | Semua slot dibebaskan |

Target, grace, dan perhitungan status mengikuti Phase 2. Bukti yang tercatat sebelum approval tetap dapat dilihat pada slot asalnya. Ringkasan pekerja hanya menghitung slot wajib.

Halaman presensi dan ringkasan pekerja memuat ulang data server saat tanggal Jakarta berganti, termasuk ketika tab kembali aktif setelah tengah malam. Jika tanggal perangkat berbeda dari tanggal jadwal, estimasi slot menunggu data server. RPC tetap memeriksa waktu dan pengajuan saat tap dikirim.

## Transaksi database

Migrasi 0016 menyimpan satu baris pengunci per pekerja yang pernah melakukan tap atau memiliki perubahan pengajuan sejak migrasi. Tabel berada di schema privat, hanya berisi UUID, digunakan kembali untuk semua tanggal, dan ikut dihapus ketika profil dihapus. Penguncian per pekerja mencakup rentang Full-Day tanpa perlu membuat baris untuk setiap tanggal. Tidak ada pembaruan historis saat migrasi.

Trigger baris pada penambahan, perubahan, dan penghapusan pengajuan serta RPC tap memperbarui baris pengunci yang sama. Saat pemilik pengajuan diubah, kedua UUID dikunci secara berurutan. Pada READ COMMITTED, RPC membaca pengajuan setelah memperoleh kunci. Pada REPEATABLE READ atau SERIALIZABLE, snapshot yang kedaluwarsa dapat menghasilkan SQLSTATE 40001 sehingga transaksi harus diulang. Seperti transaksi multibaris PostgreSQL lain, transaksi yang terkena deadlock 40P01 juga harus diulang. Waktu tap memakai jam server saat RPC mulai.

Jalankan `npm test`, `npm run test:db:attendance`, dan `npm run test:db:leave` untuk memverifikasi aplikasi dan migrasi dengan PostgreSQL lokal.
