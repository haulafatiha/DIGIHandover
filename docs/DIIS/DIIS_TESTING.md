# DIIS Testing & Verification Report

## 1. Cakupan Pengujian DIIS

### A. Backend Unit Tests (`backend/tests/diisEngine.test.js`)
- **`ValidationDecisionEngine`**:
  - Foto jelas + kriteria sesuai → `evidenceStatus = VALID`, `inspectionFinding = PASS`.
  - Foto jelas kendaraan **rusak** → tetap `evidenceStatus = VALID`, `inspectionFinding = FAIL` (tidak pernah salah ditolak sebagai `INVALID`).
  - Foto buram (`imageQuality.isBlurry`) → dipaksa `BLUR` + `UNABLE_TO_ASSESS` + instruksi retake.
  - Foto gelap / resolusi rendah / tertutup → `INVALID` + `UNABLE_TO_ASSESS`.
  - Sudut tidak lengkap (`requiredViewStatus.satisfied === false`) → `INCOMPLETE` + `UNABLE_TO_ASSESS`.
  - Confidence di bawah `confidenceThreshold` → diturunkan ke `UNABLE_TO_ASSESS` (`UNCERTAIN`).
  - Output AI null/rusak → `AI_ERROR` + `UNABLE_TO_ASSESS` (tidak pernah dianggap `VALID`).
  - `DATABASE_MATCH` deterministik terhadap `vehicleContext` (`noPolisi`).
  - `MEASUREMENT` selalu `UNABLE_TO_ASSESS` (mencegah AI mengklaim pengukuran fisik hanya dari foto biasa).
- **Evidence Integrity & Compression (`evidenceUpload.js`)**:
  - Perhitungan `SHA-256`, 64-bit `dHash`, Hamming distance, preview/thumb WebP, dan penolakan buffer non-gambar palsu (`400`).
- **Session State Machine (`computeSessionItemStatus`)**:
  - Penentuan status `EVIDENCE_REQUIRED`, `PROCESSING`, `AI_ERROR`, `RETAKE_REQUIRED`, `COMPLETED`, serta aturan `requireWhenDamagedOnly`.
- **Provider Registry & Joi Schemas**:
  - `getProviderStatus()` jujur `available: false` saat `GEMINI_API_KEY` tidak ada; test override hook berjalan terisolasi.

### B. Backend Integration & End-to-End Tests (`backend/tests/diisWorkflow.integration.test.js`)
Dijalankan melawan Express app asli + MySQL `digihandover_test` + gambar PNG sintetis (`Sharp`) + mock AI provider (`setOverrideProvider`):
1. **Checklist Studio, Versioning & Immutability**:
   - RBAC menolak AMT membuat kategori (`403`).
   - Admin membuat kategori custom, template, `DRAFT` v1, item `aiValidationEnabled`, kriteria `VISUAL`, persyaratan foto, dan item `OVERVIEW_PHOTO`, lalu `publish` → `PUBLISHED`.
   - Mutasi langsung pada versi `PUBLISHED` ditolak (`409`).
   - Smart Generator merespons `503` saat provider AI tidak terkonfigurasi, dan berhasil menyimpan draft item (`201`) saat provider aktif.
2. **Alur E2E Inspeksi, Anti-Bypass, Keamanan File, Retake, Retry, Auto-Issue & Analytics**:
   - Pembuatan sesi (`POST /api/diis/sessions`) terikat QR scan token.
   - Anti-bypass memblokir `POST /api/handovers` legacy (`400`, `requireInspectionSession: true`) ketika standar `PUBLISHED` aktif mewajibkan AI validation.
   - Isolasi kepemilikan AMT (`403` saat AMT 2 membaca sesi atau file bukti milik AMT 1).
   - Keamanan file privat: tanpa token (`401`), `?token=` query string (`400`), owner (`200`).
   - Siklus Penolakan & Pemulihan: Upload foto buram → `BLUR` + blokir finalisasi (`400`) → `Retake` menonaktifkan foto lama (`supersededByEvidenceId`) & menambah `retakeCount` → simulasi `AI_ERROR` memblokir finalisasi (`409`) → `Retry Validation` sukses → `VALID` + `FAIL` (kerusakan Major) → upload Overview photo → progress `100%` (`READY_TO_FINALIZE`).
   - Finalisasi atomik (`POST /api/diis/sessions/:id/finalize`) membentuk `Handover` (`status: 'Ada Masalah'`), `Issue`, memindahkan `Vehicle.status` → `'Maintenance'`, serta memverifikasi idempotency replay (`200`, `idempotentReplay: true`).
   - Komparasi Before/After: sudut berbeda ditandai `comparable: false` beserta `incompatibilityReason`; sudut sama berhasil membentuk perbandingan (`201`).
   - Analitik DIIS (`GET /api/diis/analytics`), summary laporan (`GET /api/diis/reports/summary/:handoverId`), dan ekspor PDF DIIS (`GET /api/diis/reports/pdf/:handoverId` menghasilkan header `%PDF`).

### C. Frontend Unit Tests (`frontend/__tests__/diisHelper.test.js`)
- Translasi label status bukti, status sesi, status temuan (`PASS`/`FAIL`/`UNABLE_TO_ASSESS`), warna UI (`VALID+FAIL` vs `VALID+PASS`), predikat diterima/ditolak, dan builder URL endpoint privat bebas `?token=`.

## 2. Hasil Eksekusi Terakhir
- **Backend ESLint** (`cd backend && npm run lint`): **0 errors** (13 warnings).
- **Backend Unit Tests** (`cd backend && npm test`): **10 suites passed / 10 total, 60 tests passed / 60 total**.
- **Backend Integration Tests** (`cd backend && npm run test:integration`): **10 suites passed / 10 total, 103 tests passed / 103 total**.
- **Frontend ESLint & Unit Tests**: `cd frontend && npm run lint -- --quiet` (**0 errors**) dan `cd frontend && npm test` (**11 suites, 80 tests passed / 80 total, 0 failed, 0 skipped**).
