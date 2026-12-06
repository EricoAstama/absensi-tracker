# Attendance — Phase 5

Phase 5 menambahkan kalkulator rekap harian bersama di
`src/lib/attendance-summary.ts`. Kalkulator ini tidak menyimpan tabel rekap
baru dan tidak mengubah tap historis.

Inputnya adalah coverage izin Approved untuk satu tanggal, tap yang tersimpan,
tanggal bisnis, dan waktu sekarang. Outputnya selalu berisi:

- `present_portion`: `0`, `0.5`, atau `1`.
- `leave_portion`: `0`, `0.5`, atau `1`.
- `needs_review` dan `review_reasons`.
- `daily_status`: `present`, `partial_present`, `leave`, `in_progress`, atau
  `needs_review`.

Full-Day Approved atau dua Half-Day Approved menghasilkan `0` hadir dan `1`
izin. Satu Half-Day memberi bobot izin `0.5`; dua slot kerja yang lengkap
memberi bobot hadir `0.5`. Untuk hari normal yang lengkap, bobot hadir `1`.
Tap pada slot yang dibebaskan tidak dihitung sebagai hadir, tetapi bukti tap
tetap dibaca dan disimpan sesuai Phase 3.

Status Perlu Tinjauan muncul hanya setelah sesi kerja berakhir dan slot wajib
masih kosong. Sebelum itu hasilnya `in_progress`, sehingga slot pulang yang
belum waktunya tidak langsung ditandai sebagai masalah. Pergantian tanggal
Jakarta dipakai untuk menentukan bahwa sesi hari sebelumnya sudah selesai.
Kalkulator tidak memakai asumsi durasi kerja minimum.

Dashboard employee dan HC memakai kalkulator yang sama untuk porsi, status,
slot wajib, dan indikator tinjauan. Perubahan format export dan kolom laporan
berbobot tetap menjadi Phase 6.

Pengujian `src/lib/attendance-summary.test.ts` mencakup hari normal lengkap,
kedua arah Half-Day lengkap/tidak lengkap, dua Half-Day tanpa double counting,
Full-Day dengan tap lama, sesi yang belum selesai, dan batas total bobot.
