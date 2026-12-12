# Attendance Tracker — Phase 7 Release Readiness

Phase 7 menutup implementasi dengan verifikasi automated, integration, dan regression untuk fitur Half-Day/grace period.

## Coverage

- Window normal dan kontekstual serta boundary grace period.
- Validasi anti-overlap dan konkurensi database.
- Full-Day/Half-Day, approval retroaktif, dan penguncian tap duplikat.
- Kalkulasi bobot hadir/izin dan konsistensi dashboard/export.
- Kompatibilitas worksheet Excel, selfie, GPS/geofence, RBAC, dan workflow HC.

## Satu perintah release-check

```sh
npm run test:release
```

Perintah tersebut menjalankan lint, seluruh unit/component test, integration test PostgreSQL nonproduksi, dan production build. Test database hanya memakai environment nonproduksi yang dikonfigurasi untuk test script; tidak menjalankan migrasi produksi.

## Release gate

- [x] Lint, unit/component test, integration test, dan build lulus.
- [x] RLS, RPC, anti-overlap, dan anti-duplicate tap diverifikasi.
- [x] Tidak ada perubahan data historis otomatis.
- [x] Full-Day existing dan export lama tetap kompatibel.
- [ ] UAT bisnis disetujui sebelum deployment produksi.

Deployment dan migrasi produksi tetap menjadi langkah terpisah yang memerlukan persetujuan eksplisit.
