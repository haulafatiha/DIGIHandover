# Development Log — DIGIHandover

---

## 2026-11-28 — Setup Awal, Audit Keamanan/Bug, & Perencanaan Fitur SOS

- **Tahap Pengerjaan**: Setup lingkungan lokal, audit menyeluruh codebase, serta audit & perancangan awal fitur SOS.
- **Status Fitur SOS**: **BELUM DIIMPLEMENTASIKAN** (Tahap 1 implementasi penuh/database **BELUM DIMULAI**).
- **Perubahan yang Benar-Benar Dilakukan**:
  1. **Perbaikan Bug & Keamanan Hasil Audit**:
     - Memperbaiki celah *privilege escalation* dan menambahkan validasi Joi + cek duplikasi username pada CRUD Worker dan Pengawas.
     - Menambahkan validasi Joi pada update checklist dan update kendaraan, serta sanitasi *path traversal* pada `barcode`.
     - Menambahkan batas ukuran/jumlah file dan filter MIME gambar pada `multer` serta error handling `400` di `imageOptimizer`.
     - Membungkus `JSON.parse(itemsData)` dengan `try/catch` pada verifikasi perbaikan isu.
     - Memperbaiki interceptor *refresh token* di `frontend/App.js` agar token kedaluwarsa (`401` + `isTokenExpired: true`) melakukan refresh sebelum logout.
     - Mengetatkan konfigurasi `CORS_ORIGIN` agar menolak wildcard `*` saat `NODE_ENV=production`.
     - Menambahkan `eslint` ke `devDependencies` backend & frontend, serta memperbarui `handover_full_dump.sql`.
  2. **Draft Skema SOS**:
     - Menambahkan rancangan model `SosAlert` dan relasi balik pada `User` (`onDelete: Restrict` untuk pelapor), `Handover`, dan `Vehicle` di `backend/prisma/schema.prisma` (belum di-push ke database).
- **File Utama yang Berubah**:
  - `backend/index.js`, `backend/package.json`
  - `backend/src/routes/workers.js`, `backend/src/routes/pengawas.js`, `backend/src/routes/checklists.js`, `backend/src/routes/vehicles.js`, `backend/src/routes/handovers.js`, `backend/src/routes/issues.js`
  - `backend/src/middleware/imageOptimizer.js`
  - `backend/prisma/schema.prisma` *(draft `SosAlert`, belum dimigrasi ke DB)*
  - `frontend/App.js`, `frontend/app.json`, `frontend/package.json`
  - `handover_full_dump.sql`
- **Hasil Validasi & Pengujian**:
  - Backend `npm test`: **13/13 suites passed (110/110 tests)** *(dijalankan setelah audit fix, sebelum draft `SosAlert`)*.
  - Frontend `npm test`: **11 suites, 56/56 tests passed**.
  - Backend & Frontend `npm run lint -- --quiet`: **0 error**.
  - `npx prisma validate`: **Valid** *(terhadap `backend/prisma/schema.prisma` dengan draft `SosAlert`)*.
- **Kendala yang Ditemukan**:
  - `expo-notifications` belum terpasang di frontend dan `serviceAccountKey.json` Firebase belum ada, sehingga push notification FCM belum aktif secara penuh.
  - Database testing belum terpisah dari `DATABASE_URL` lokal.

---

## 2026-11-28 — Tahap 1 (Selesai) & Tahap 2 (Backend API SOS & Notifikasi In-App)

- **Tahap Pengerjaan**:
  - **Tahap 1 (Prisma Schema SOS)**: **Selesai** (skema divalidasi dengan `npx prisma validate`, tanpa migrasi/push ke database).
  - **Tahap 2 (Backend API SOS & Notifikasi In-App)**: **Selesai & Disetujui**.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Menambahkan validasi `createSosSchema` (tanpa field `shift` dari request body) dan `resolveSosSchema` di `backend/src/validators/schemas.js`.
  - Membuat `backend/src/routes/sos.js` dengan 7 endpoint (`/api/sos`, `/my`, `/summary`, `/:id`, `/:id/acknowledge`, `/:id/resolve`), pembatasan role ketat (`requireAmtOnly` untuk kirim/riwayat SOS agar `SUPER_ADMIN` tidak lolos), identifikasi pelapor & `shift`/`noPolisi`/`handoverId`/`vehicleId`/`partnerName` murni dari DB/JWT, pencarian handover aktif AMT 1/AMT 2 dengan *exact normalized full-name* + guard duplikasi nama + helper `isHandoverActive`, dukungan semua shift & fallback tanpa handover/GPS, transaksi atomik + `AuditLog` (`SOS_CREATED`, `SOS_ACKNOWLEDGED`, `SOS_RESOLVED`), serta proteksi concurrency (`updateMany` bertahap + `409 Conflict`).
  - Menambahkan `sendSosCreatedNotifications` (target `PENGAWAS`, `ADMIN`, `SUPER_ADMIN`) dan `sendSosStatusNotification` (target `AMT` pelapor) di `backend/src/services/notificationService.js` dengan FCM terisolasi dalam `try/catch`.
  - Mengisolasi notifikasi `actionType: 'VIEW_SOS'` per `targetUserId` pada `GET`, `PUT /:id/read`, dan `PUT /read-all` di `backend/src/routes/notifications.js`.
  - Mendaftarkan `/api/sos` di `backend/index.js` dan menambahkan `backend/tests/sosWorkflow.test.js` (mocked Prisma & Firebase, termasuk uji rollback `AuditLog`).
- **File Utama yang Berubah**:
  - `backend/prisma/schema.prisma`, `backend/index.js`
  - `backend/src/validators/schemas.js`, `backend/src/services/notificationService.js`, `backend/src/routes/notifications.js`
  - `backend/src/routes/sos.js` *(baru)*, `backend/tests/sosWorkflow.test.js` *(baru)*
- **Hasil Validasi & Pengujian**:
  - `npx prisma generate`: **Berhasil** setelah menghentikan proses dev backend (`nodemon` PID 17896 & `node index.js` PID 18972) yang mengunci `query_engine-windows.dll.node`.
  - `npm run lint -- --quiet` (backend): **0 error**.
  - Unit test aman mocked DB: **6/6 suites passed (30/30 tests)**.
  - Database `handover_pertamina`: Tidak disentuh.
- **Kendala yang Ditemukan**:
  - `authorizeRole` di `backend/src/middleware/auth.js` memberi akses implisit kepada `SUPER_ADMIN` untuk semua role; diatasi dengan middleware khusus `requireAmtOnly` pada endpoint kirim/riwayat SOS.

---

## 2026-11-28 — Tahap 3.2A & 3.2A.1–3.2A.4 (Isolasi Database Testing & Penataan Test Suites)

- **Tahap Pengerjaan**: **Tahap 3.2A – 3.2A.4** — Pemisahan unit/integration test, database safety guard ketat (`digihandover_test`), isolasi penuh environment unit test, serta audit & refactor 7 suite legacy berbasis Prisma asli.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat `backend/src/utils/testDbGuard.js` (`mysql:`, `localhost`/`127.0.0.1`, port `3306`, username wajib, hanya `digihandover_test`, menolak `handover_pertamina` dan query parameter mencurigakan), `backend/tests/setupIntegrationEnv.js`, `backend/jest.unit.config.js`, `backend/jest.integration.config.js`, `.env.test` (gitignored), `.env.test.example`, dan `backend/tests/testDbGuard.test.js`.
  - Memperbarui `backend/index.js` agar `NODE_ENV === 'test'` tidak memuat `.env` development dan menyetel placeholder non-DB sebelum `prisma.js` di-import, serta guard di `backend/src/config/prisma.js`.
  - Merename 5 suite legacy siap pakai dan merefaktor `amtComplianceLogic` (menghapus `user.findFirst` & cleanup global `notIn`) serta `notificationsScoping` (filter unik `testRunId`) ke `*.integration.test.js`.
- **File Utama yang Berubah**:
  - `.gitignore`, `backend/.gitignore`, `backend/package.json`, `backend/index.js`, `backend/src/config/prisma.js`
  - `backend/src/utils/testDbGuard.js`, `backend/tests/setupIntegrationEnv.js`, `backend/jest.unit.config.js`, `backend/jest.integration.config.js`, `backend/.env.test.example`, `backend/tests/testDbGuard.test.js`
  - `backend/tests/*.integration.test.js` (7 suite legacy hasil penataan)
- **Hasil Validasi & Pengujian**:
  - `npm test` (tanpa filter, 100% Non-DB): **8/8 Suites Passed, 42/42 Tests Passed**.
  - `npm run lint -- --quiet` (backend): **0 error**.
- **Kendala yang Ditemukan**: Tidak ada.

---

## 2026-11-28 — Tahap 3.2B & 3.3 (Database `digihandover_test` & SOS Backend Integration Testing)

- **Tahap Pengerjaan**: **Tahap 3.2B – 3.3** — Persiapan database MySQL `digihandover_test`, sinkronisasi schema Prisma (`npx prisma db push`), dan eksekusi integration test fitur SOS nyata.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat database `digihandover_test` dan menyinkronkan 15 tabel termasuk `sos_alert`.
  - Membuat `backend/tests/sosWorkflow.integration.test.js` (mock hanya `../src/config/firebase`, menguji 33 skenario wajib: pembuatan SOS, RBAC, notifikasi privat `VIEW_SOS`, kegagalan FCM, concurrency `Promise.all` nyata `200`/`409`, `AuditLog`, rollback `prisma.$transaction`, dan non-interferensi kendaraan/handover).
- **File Utama yang Berubah**:
  - `backend/tests/sosWorkflow.integration.test.js` *(baru)*
- **Hasil Validasi & Pengujian**:
  - `npm run test:integration` pada `digihandover_test`: **8/8 Suites Passed, 97/97 Tests Passed** (`16.201 s`).
  - `npm test`: **8/8 Suites Passed, 42/42 Tests Passed**.
  - `npm run lint -- --quiet`: **0 error**.
- **Kendala yang Ditemukan**: Tidak ada.

---

## 2026-11-28 — Tahap 4A, 5A, & 6 (Frontend SOS: AMT, Emergency Dashboard, & Integrasi Notifikasi)

- **Tahap Pengerjaan**: **Tahap 4A, 5A, & 6** — Implementasi UI AMT (tombol SOS, `SosTriggerModal`, `SosHistoryScreen`), UI Petugas (`EmergencyDashboardScreen`, `SosDetailScreen`), dan integrasi navigasi notifikasi `VIEW_SOS`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat `frontend/utils/sosHelper.js` (`SOS_STATUS_META`, `buildCreateSosPayload`, `isAmtRole`, `isResponderRole`, `resolveSosNotificationNavigation`), `frontend/utils/sosService.js`, `frontend/components/SosTriggerModal.js`, `frontend/screens/user/SosHistoryScreen.js`, `frontend/screens/shared/EmergencyDashboardScreen.js`, `frontend/screens/shared/SosDetailScreen.js`, dan `frontend/__tests__/sosHelper.test.js`.
  - Mengintegrasikan rute dan navigasi pada `frontend/App.js`, `frontend/components/WebSidebar.js`, `frontend/components/NotificationSheet.js`, `frontend/screens/user/UserDashboardScreen.js`, `frontend/screens/admin/AdminDashboardScreen.js`, `frontend/screens/pengawas/PengawasDashboardScreen.js`, dan `frontend/screens/pengawas/MessageCenterScreen.js`.
- **File Utama yang Berubah**:
  - `frontend/utils/sosHelper.js`, `frontend/utils/sosService.js`, `frontend/components/SosTriggerModal.js`, `frontend/screens/user/SosHistoryScreen.js`, `frontend/screens/shared/EmergencyDashboardScreen.js`, `frontend/screens/shared/SosDetailScreen.js`, `frontend/__tests__/sosHelper.test.js`
  - `frontend/App.js`, `frontend/components/WebSidebar.js`, `frontend/components/NotificationSheet.js`, `frontend/screens/user/UserDashboardScreen.js`, `frontend/screens/admin/AdminDashboardScreen.js`, `frontend/screens/pengawas/PengawasDashboardScreen.js`, `frontend/screens/pengawas/MessageCenterScreen.js`
- **Hasil Validasi & Pengujian**:
  - `frontend` `npm test` (`node --test`): **11 Suites, 70/70 Tests Passed (0 fail)**.
  - `frontend` `npm run lint`: **0 error**.
- **Kendala yang Ditemukan**: Penamaan payload backend aktual adalah `locationLat`, `locationLng`, `locationAddress` (frontend disesuaikan penuh ke `createSosSchema`).

---

## 2026-11-28 — Tahap 7 (Regression Testing Menyeluruh DIGIHandover)

- **Tahap Pengerjaan**: **Tahap 7** — Pengujian regresi penuh (Backend Unit, Backend Integration di `digihandover_test`, Frontend Unit, & ESLint) serta audit pasca-implementasi SOS Tahap 1–6.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Memperbaiki potensi pengiriman ganda `PUT /api/notifications/:id/read` pada `frontend/screens/pengawas/MessageCenterScreen.js` dengan menambahkan guard idempotensi `markingReadIdsRef` pada `markAsRead`.
- **File Utama yang Berubah**:
  - `frontend/screens/pengawas/MessageCenterScreen.js`
- **Hasil Validasi & Pengujian**:
  - Backend Unit (`npm test`): **8/8 Suites Passed, 42/42 Tests Passed** (`3.17 s`).
  - Backend Integration (`npm run test:integration` pada `digihandover_test`): **8/8 Suites Passed, 97/97 Tests Passed** (`16.802 s`).
  - Frontend Unit (`npm test`): **11 Suites, 70/70 Tests Passed (0 fail)**.
  - ESLint Backend & Frontend: **0 error**.
  - Pengujian E2E interaktif UI <-> `handover_pertamina` & FCM background: **Belum dijalankan** (`handover_pertamina` tidak disentuh dan `serviceAccountKey.json` belum tersedia).
- **Kendala yang Ditemukan**: Tidak ada.

---

## 2026-11-28 — Tahap F1 (Implementasi Schema `SosAttachment`)

- **Tahap Pengerjaan**: **Tahap F1** — Penambahan model `SosAttachment` dan relasi `attachments` pada `SosAlert`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Menambahkan `model SosAttachment` (`id`, `sosId`, `fileKey`, `thumbKey`, `mimeType`, `sizeBytes`, `createdAt`, `@@index([sosId])`, `@@map("sos_attachment")`) pada `backend/prisma/schema.prisma`.
  - Menambahkan relasi `attachments SosAttachment[]` pada `SosAlert` (`onDelete: Cascade` di `SosAttachment`, sedangkan `SosAlert.reporter` tetap `onDelete: Restrict`).
  - Menyinkronkan schema **hanya** ke database testing `digihandover_test` via `.env.test` + `testDbGuard`.
- **File Utama yang Berubah**:
  - `backend/prisma/schema.prisma`
- **Hasil Validasi & Pengujian**:
  - `npx prisma validate`: **Valid**.
  - `npx prisma db push` ke `digihandover_test`: **Berhasil** (`242ms`, tabel `sos_attachment` terverifikasi via `DESCRIBE` & `SHOW INDEX`).
  - Backend Unit (`npm test`): **8/8 Suites Passed, 42/42 Tests Passed** (`3.18 s`).
  - `npm run lint -- --quiet` (backend): **0 error**.
  - Database `handover_pertamina`: **Tidak disentuh**.
- **Kendala yang Ditemukan**: `prisma generate` di dalam `db push` sempat mengalami `EPERM` rename `query_engine-windows.dll.node` karena server backend lokal sedang berjalan; perlu `npx prisma generate` ulang sebelum Tahap F2/F3.

---

## 2026-11-28 — Tahap F2 (Backend Upload & Serving Foto SOS)

- **Tahap Pengerjaan**: **Tahap F2** — Implementasi middleware upload privat, endpoint `POST /api/sos/:id/attachments`, dan endpoint `GET /api/sos/:id/attachments/:attachmentId/file`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat `backend/src/middleware/sosUpload.js` dengan `multer.memoryStorage()` (maks 3 file, maks 10 MB mentah, format hanya `image/jpeg`, `image/png`, `image/webp`), validasi *magic bytes* (`detectImageSignature`), konversi paralel `sharp` ke WebP (`full` & `thumb`, maks 5 MB), penamaan `crypto.randomUUID()`, serta `cleanupSosFiles` & `resolveSafeSosFilePath`.
  - Menambahkan endpoint `POST /api/sos/:id/attachments` (`authenticateToken`, `requireAmtOnly`, row lock `SELECT ... FOR UPDATE` mencegah race condition > 3 foto, `AuditLog` `SOS_ATTACHMENT_ADDED`, cleanup otomatis file baru saat rollback DB) dan `GET /api/sos/:id/attachments/:attachmentId/file` (`authenticateToken` header Bearer only tanpa `?token=`, otorisasi pemilik/petugas, `Content-Type: image/webp`, `Cache-Control: private`) pada `backend/src/routes/sos.js`, serta menyertakan metadata `attachments` pada `GET /my`, `GET /`, dan `GET /:id`.
  - Mengabaikan `private_uploads/*` di `backend/.gitignore` dan menambahkan `backend/tests/sosUpload.test.js` + `backend/tests/sosAttachments.integration.test.js`.
- **File Utama yang Berubah**:
  - `backend/src/middleware/sosUpload.js` *(baru)*, `backend/tests/sosUpload.test.js` *(baru)*, `backend/tests/sosAttachments.integration.test.js` *(baru)*
  - `backend/src/routes/sos.js`, `backend/.gitignore`
- **Hasil Validasi & Pengujian**:
  - Backend Unit (`npm test`): **9/9 Suites Passed, 46/46 Tests Passed** (`4.117 s`).
  - Backend Integration (`npm run test:integration` pada `digihandover_test`): **9/9 Suites Passed, 101/101 Tests Passed** (`18.234 s`).
  - `npm run lint -- --quiet` (backend): **0 error**.
  - Database `handover_pertamina`: **Tidak disentuh**.
- **Kendala yang Ditemukan**: Tidak ada.

---

## 2026-11-28 — Tahap 8A & 8B (Audit & Sinkronisasi Database Development `handover_pertamina`)

- **Tahap Pengerjaan**: **Tahap 8A & 8B** — Audit read-only pra-sinkronisasi, backup penuh `mysqldump`, sinkronisasi schema SOS via `npx prisma db push`, dan verifikasi pasca-sinkronisasi pada `handover_pertamina`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat backup penuh database `handover_pertamina` di luar repository (`D:\AntiGravity\backups\handover_pertamina_pre_sos_20261128_033842.sql`, `36.027 bytes`, exit code `0`).
  - Memverifikasi target `.env` (`localhost:3306/handover_pertamina`) dan menjalankan `npx prisma db push` (exit code `0`, `839ms`).
  - Memverifikasi tabel `sos_alert` (22 kolom, PK `id`, unique `sosNo`, 6 index, 5 FK dengan `userId` = `RESTRICT` dan 4 FK lainnya = `SET NULL`) serta keutuhan seluruh 15 tabel lama.
- **File Utama yang Berubah**:
  - Tidak ada perubahan kode aplikasi, `schema.prisma`, maupun `.env` (hanya pembaruan `PROJECT_STATUS.md` & `DEVELOPMENT_LOG.md`).
- **Hasil Validasi & Pengujian**:
  - `npx prisma validate`: **Valid**.
  - Verifikasi *read-only* `information_schema` & `DESCRIBE sos_alert` / `SHOW INDEX`: **Seluruh struktur & data lama utuh**.
  - Database `digihandover_test`: **Tidak disentuh**.
- **Kendala yang Ditemukan**: Tidak ada.

---

## 2026-11-28 — Tahap F3/F4 (Frontend Lampiran Foto Kondisi Darurat SOS) & Audit Kesiapan `sos_attachment`

- **Tahap Pengerjaan**: **Tahap F3/F4 (Frontend Android & Web)** — Penyelesaian UI/service lampiran foto SOS, komponen gambar terotentikasi lintas platform, uji unit frontend, serta audit *read-only* kesiapan tabel `sos_attachment` pada `handover_pertamina`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Memasang `expo-image-picker` (`~58.0.10`) di `frontend/package.json` dan menambahkan izin `READ_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES`, serta konfigurasi plugin `expo-image-picker` di `frontend/app.json`.
  - Memperbarui `frontend/utils/sosHelper.js` dengan helper validasi & formatting (`MAX_SOS_ATTACHMENTS = 3`, `MAX_PHOTO_SIZE_BYTES = 5 MB`, `formatFileSize`, `getRemainingAttachmentSlots`, `buildSosAttachmentFileUrl`, dan `validateSosAttachment` termasuk dukungan asset `type: 'image'`, `blob:`, `data:` URI, dan `file.file.size`).
  - Menambahkan `uploadSosAttachments` (`FormData` `photos` untuk Web & Android) dan `createSosWithAttachments` (pengiriman 2 tahap non-blocking: `POST /api/sos` lalu `POST /api/sos/:id/attachments`) pada `frontend/utils/sosService.js`.
  - Membuat `frontend/components/AuthenticatedSosImage.js` (Web `fetch` + header `Authorization: Bearer` + `URL.createObjectURL`/`URL.revokeObjectURL` dengan guard race condition `requestSeqRef`; Mobile `FileSystem.downloadAsync` + header Bearer ke cache lokal) dan `frontend/components/SosPhotoViewerModal.js` (layar penuh dengan navigasi prev/next & strip thumbnail).
  - Memperbarui `frontend/components/SosTriggerModal.js` (section *Lampiran Foto Kondisi Darurat*, tombol kamera & galeri dengan `mediaTypes: ['images']`, preview thumbnail, hapus foto, batas 3 foto, dan banner peringatan non-blocking), `frontend/screens/user/SosHistoryScreen.js`, serta `frontend/screens/shared/SosDetailScreen.js`.
  - Menambahkan 6 kasus uji pada `frontend/__tests__/sosHelper.test.js` dan menjalankan audit *read-only* `information_schema` terhadap `handover_pertamina`.
- **File Utama yang Berubah**:
  - `frontend/package.json`, `frontend/package-lock.json`, `frontend/app.json`
  - `frontend/utils/sosHelper.js`, `frontend/utils/sosService.js`, `frontend/components/SosTriggerModal.js`, `frontend/screens/user/SosHistoryScreen.js`, `frontend/screens/shared/SosDetailScreen.js`, `frontend/__tests__/sosHelper.test.js`
  - `frontend/components/AuthenticatedSosImage.js` *(baru)*, `frontend/components/SosPhotoViewerModal.js` *(baru)*
- **Hasil Validasi & Pengujian**:
  - Frontend ESLint (`npm run lint -- --quiet`): **0 error** *(540 warning `no-unused-vars` bawaan kode lama)*.
  - Frontend Unit (`npm test` via `node --test`): **11 Suites, 77/77 Tests Passed (0 fail)**.
  - `npx prisma validate`: **Valid**.
  - Audit *read-only* `handover_pertamina` & `npx prisma migrate diff`: `16` tabel terdeteksi (`338` user, `83` kendaraan, `1` `sos_alert`, engine default `InnoDB`, `utf8mb4_unicode_ci`), diff schema **hanya** berupa pembuatan tabel `sos_attachment` (7 kolom, PK `id`, index `sosId`, FK `ON DELETE CASCADE` ke `sos_alert.id`) tanpa modifikasi tabel lama; backup `D:\AntiGravity\backups\handover_pertamina_pre_sos_20261128_033842.sql` (`36.027 bytes`) belum diuji restore dan belum mencakup data seed setelahnya sehingga backup baru wajib sebelum F5. Database development tidak dimodifikasi.
- **Kendala yang Ditemukan**: Tabel `sos_attachment` belum disinkronkan ke `handover_pertamina` (menunggu persetujuan Tahap F5), dan pengujian UI interaktif end-to-end (kamera/galeri fisik Android & browser Web) belum dijalankan.

---

## 2026-11-28 — Tahap F5 (Sinkronisasi `sos_attachment` ke Database Development `handover_pertamina`)

- **Tahap Pengerjaan**: **Tahap F5** — Backup penuh `mysqldump`, sinkronisasi tabel `sos_attachment` via `npx prisma db push`, dan verifikasi *read-only* pasca-sinkronisasi pada `handover_pertamina`.
- **Perubahan yang Benar-Benar Dilakukan**:
  - Membuat backup penuh `handover_pertamina` (`D:\AntiGravity\backups\handover_pertamina_pre_sos_attachment_20261128_075651.sql`, `130.543 bytes`, exit code `0`) tanpa menimpa backup lama.
  - Memverifikasi target `.env` (`localhost:3306/handover_pertamina`), `npx prisma validate`, dan `npx prisma migrate diff` (hanya `CREATE TABLE sos_attachment` + `ADD FOREIGN KEY sos_attachment_sosId_fkey`).
  - Menjalankan `npx prisma db push` (`245ms`, exit code `0`, generate Prisma Client `v5.22.0` dalam `398ms`).
  - Memverifikasi struktur tabel `sos_attachment` (`7` kolom, PK `id`, index `sos_attachment_sosId_idx`, FK `sos_attachment_sosId_fkey` -> `sos_alert.id` `ON DELETE CASCADE`, `InnoDB`, `utf8mb4_unicode_ci`), keutuhan 16 tabel lama (`17` tabel total), serta kesamaan jumlah record sebelum/sesudah (`user`: `338`, `vehicle`: `83`, `sos_alert`: `1`, `notification`: `30`, `audit_log`: `42`, `_prisma_migrations`: `1`, lainnya `0`, `sos_attachment`: `0`).
- **File Utama yang Berubah**:
  - Tidak ada perubahan kode aplikasi maupun `.env` (hanya pembaruan `PROJECT_STATUS.md` & `DEVELOPMENT_LOG.md`).
- **Hasil Validasi & Pengujian**:
  - `npx prisma validate`: **Valid**.
  - `npx prisma migrate diff` pasca-sinkronisasi: `-- This is an empty migration.`
- **Kendala yang Ditemukan**: Tidak ada.


---

## 2026-11-28 — Tahap F6 (Pre-Test Safety Audit, Full Regression, & Status Kesiapan E2E)

- **Tahap Pengerjaan**: **Tahap F6** — Audit keamanan prates, pemeriksaan akun test di `handover_pertamina`, dan eksekusi *regression test* menyeluruh pasca-F5.
- **Hasil Terpisah**:
  - **Pre-Test Safety Audit**: **PASS** (`private_uploads/sos/` tidak di-mount via `express.static`, akses foto hanya via header `Authorization: Bearer` tanpa `?token=`, endpoint frontend & backend konsisten, konfigurasi `expo-image-picker` SDK 58 sesuai).
  - **Regression Test**: **PASS** — Backend Unit `9/9` (`46/46`), Backend Integration di `digihandover_test` `9/9` (`101/101`), Backend ESLint `0 error`, Frontend Unit `11` suites (`77/77`), Frontend ESLint `0 error`.
  - **Role, Authorization, & Security API (`digihandover_test`)**: **PASS** (teruji nyata pada `sosAttachments.integration.test.js`: 401 tanpa token/token invalid, 403 IDOR lintas AMT, 404 mismatch `sosId`/`attachmentId`, penolakan path manipulation/spoofing MIME/GIF/SVG, concurrency lock 3 foto, dan akses `PENGAWAS`/`ADMIN`/`SUPER_ADMIN`).
  - **Android E2E**: **BLOCKED** — Tidak ada perangkat/emulator Android terhubung pada lingkungan eksekusi.
  - **Web E2E**: **BLOCKED** — Aturan workspace melarang `browser_subagent`; pengujian UI browser & inspeksi *Network tab* memerlukan eksekusi manual.
- **Akun Test di `handover_pertamina` (*Read-Only*)**: Ditemukan `test_amt_1795806692863` (`AMT`), `test_pengawas_1795806692893` (`PENGAWAS`), dan `test_admin_1795806692905` (`ADMIN`); belum ada akun test `SUPER_ADMIN` maupun `AMT` test kedua. Tidak ada akun atau data operasional yang diubah.

---

## 2026-11-28 — Pembatasan Foto SOS Khusus Kamera Langsung (Tanpa Galeri)

- **Tahap Pengerjaan**: Pembaruan kebijakan input foto pada `SosTriggerModal` & panduan E2E manual (`TD-18`).
- **Perubahan yang Benar-Benar Dilakukan**:
  - Menghapus `handlePickGallery` dan tombol **Pilih Galeri** di `frontend/components/SosTriggerModal.js` sehingga AMT hanya dapat melampirkan foto langsung dari kamera (`launchCameraAsync`), tetap maksimal 3 foto dengan preview dan tombol hapus.
  - Memperbarui `docs/project/SOS_MANUAL_E2E_CHECKLIST.md`, `docs/project/PROJECT_STATUS.md`, dan `docs/project/TECHNICAL_DECISIONS.md` (`TD-18`).
