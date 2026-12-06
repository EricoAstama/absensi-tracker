# Attendance Tracker — Phase 6

Phase 6 mengintegrasikan ringkasan kehadiran Half-Day ke dashboard HC, matriks 4-slot, dan ekspor Excel tanpa mengubah struktur slot Full-Day yang sudah ada.

## Perubahan

- Matriks HC tetap menampilkan empat slot; slot yang dikecualikan oleh Full-Day/Half-Day ditandai `Slot dibebaskan`.
- Matriks menampilkan status hari (`Hadir penuh`, `Hadir 0,5 hari`, `Izin/Cuti/Sakit`, `Berjalan`, atau `Perlu Tinjauan`) dan label durasi/sesi.
- Laporan absensi mempertahankan sepuluh kolom lama lalu menambahkan porsi hadir, porsi izin, status hari, dan indikator tinjauan.
- Laporan `Izin & Cuti` mempertahankan kolom lama lalu menambahkan durasi dan sesi.
- API ekspor mengambil `duration` dan `session`; kalkulasi porsi memakai `calculateDailySummary`.

Tidak ada migrasi produksi atau deployment yang dijalankan.
