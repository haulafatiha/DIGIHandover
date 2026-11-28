# Project Status — DIGIHandover

**Terakhir Diperbarui:** 2026-11-28

## 1. Tujuan & Gambaran Singkat Proyek
**DIGIHandover** adalah platform digitalisasi serah terima (*handover*) dan inspeksi fisik armada Mobil Tangki (MT) BBM untuk lingkungan Fuel Terminal PT Pertamina Patra Niaga.
- **Backend**: Node.js (`v22`), Express (`^5.2.1`), Prisma ORM (`^5.22.0`), MySQL (Laragon), JWT + `bcrypt`, `multer` + `sharp`, `exceljs`, `pdfkit-table`, `firebase-admin` (opsional).
- **Frontend**: React Native (`0.88.0`), Expo (`^58.0.0`), React Navigation, Axios, `twrnc` (Web & Mobile).

## 2. Fitur yang Sudah Selesai
- Autentikasi & Single Active Session (`POST /api/auth/login`, `/refresh`, `/logout`, `/session/activity`, `/session/status`) dengan proteksi brute-force (`login_attempt`).
- Manajemen Pengguna & RBAC (`AMT`/`USER`, `PENGAWAS`, `ADMIN`, `SUPER_ADMIN`) beserta soft delete (`deletedAt`) dan reset password (`password_reset_request`).
- Manajemen Armada (`Vehicle`), QR Code barcode & poster, serta pemindaian QR wajib (`scanTokenService`).
- Inspeksi & Handover (`mulai` / `akhiri`), upload foto terkompresi WebP (`imageOptimizer`), pencatatan lokasi GPS & reverse geocoding.
- Siklus Isu Kendaraan (Kategori A) & Kepatuhan AMT (Kategori B), verifikasi perbaikan, serta ekspor laporan resmi Excel & PDF.
- Pusat Pesan & Notifikasi in-app (`Notification`) serta Audit Log (`audit_log`).

## 3. Tahap Pengerjaan yang Sedang Aktif
- **Tahap 1 — Prisma Schema SOS (`SosAlert`)**: **SELESAI** (`backend/prisma/schema.prisma` valid dan Prisma Client telah di-generate).
- **Tahap 2 — Backend API SOS & Notifikasi In-App**: **SELESAI & DISETUJUI**.
- **Tahap 3.1 — Audit Kesiapan Database Testing**: **LULUS**.
- **Tahap 3.2A, 3.2A.1–3.2A.4 — Isolasi Database Testing & Penataan Legacy Test Suites**: **SELESAI & DISETUJUI**.
- **Tahap 3.2B — Persiapan Database & Eksekusi Integration Test (`digihandover_test`)**: **SELESAI & DISETUJUI**.
- **Tahap 3.3 — SOS Backend Integration Testing (`digihandover_test`)**: **SELESAI & DISETUJUI**.
- **Tahap 4A — Frontend AMT Fitur SOS**: **SELESAI & DISETUJUI**.
- **Tahap 5A — Frontend Emergency Dashboard (`PENGAWAS`, `ADMIN`, `SUPER_ADMIN`)**: **SELESAI & DISETUJUI**.
- **Tahap 6 — Integrasi Notifikasi SOS & Navigasi (`VIEW_SOS`)**: **SELESAI & DISETUJUI**.
- **Tahap 7 — Regression Testing Menyeluruh (Tahap 1–6)**: **SELESAI & DISETUJUI (PASS)**.
- **Tahap 8A & 8B — Audit & Sinkronisasi Database Development (`handover_pertamina`)**: **SELESAI & DISETUJUI (PASS)**.
- **Tahap F1 — Schema `SosAttachment` (Lampiran Foto SOS)**: **SELESAI & DISETUJUI**.
- **Tahap F2 — Backend Upload & Serving Foto SOS**: **SELESAI** — Implementasi `sosUpload.js` (validasi MIME + *magic bytes* + konversi Sharp WebP full/thumb <= 5 MB + penamaan `crypto.randomUUID()`), penyimpanan privat non-static `backend/private_uploads/sos/`, endpoint `POST /api/sos/:id/attachments` (row lock `FOR UPDATE` batas 3 foto, `AuditLog` `SOS_ATTACHMENT_ADDED`, rollback cleanup file yatim) & `GET /api/sos/:id/attachments/:attachmentId/file` (otorisasi header Bearer, tanpa `?token=`).
- **Tahap F3 / F4 — Frontend Lampiran Foto Kondisi Darurat SOS**: **SELESAI** — Pemasangan `expo-image-picker` (`~58.0.10`) & izin `app.json`, alur kirim 2 tahap non-blocking (`createSosWithAttachments` di `sosService.js`), validasi kuota maks 3 foto / 5 MB / format JPEG-PNG-WebP (`validateSosAttachment` di `sosHelper.js`), UI `SosTriggerModal` (**khusus kamera langsung tanpa galeri**, preview, hapus, tetap opsional), `AuthenticatedSosImage` (Web `fetch` Bearer + Blob URL dengan `URL.revokeObjectURL`; Mobile `FileSystem.downloadAsync` Bearer ke cache lokal; tanpa `?token=`), `SosPhotoViewerModal`, serta integrasi galeri di `SosHistoryScreen` dan `SosDetailScreen`.
- **Tahap F5 — Sinkronisasi Schema `sos_attachment` ke Database Development (`handover_pertamina`)**: **SELESAI & TERVERIFIKASI** — Backup penuh `mysqldump` (`D:\AntiGravity\backups\handover_pertamina_pre_sos_attachment_20261128_075651.sql`, `130.543 bytes`) berhasil sebelum eksekusi, `npx prisma db push` (`245ms`, Prisma Client `v5.22.0` di-generate `398ms`), verifikasi *read-only* memastikan tabel `sos_attachment` (`7` kolom, PK `id`, index `sosId`, FK `sos_attachment_sosId_fkey` -> `sos_alert.id` `ON DELETE CASCADE`, `InnoDB`, `utf8mb4_unicode_ci`) aktif serta ke-16 tabel lama utuh dengan jumlah record identik (`338` user, `83` kendaraan, `1` `sos_alert`, `30` notification, `42` audit_log).
- **Tahap F6 — Audit Keamanan, Regression Test, & Persiapan E2E Lampiran Foto SOS**: **REGRESSION & API SECURITY PASS; F6 UI MANUAL MASIH TERTUNDA** — Audit keamanan prates & seluruh regression test lulus setelah F5. Panduan & checklist pengujian manual Android/Web tersedia di `docs/project/SOS_MANUAL_E2E_CHECKLIST.md`; eksekusi UI interaktif tertunda menunggu uji manual pada perangkat Android/browser serta penyediaan akun test `SUPER_ADMIN` & `AMT` kedua.

## 4. Tahap Berikutnya
1. **Pengujian E2E Interaktif Manual (Android & Web)**: dijalankan oleh tim/user pada perangkat Android (kamera/galeri) dan browser Web (file picker + *Network tab*) menggunakan akun test yang disetujui.

## 5. Bug atau Kendala yang Masih Terbuka
- **Kebutuhan Akun Test E2E (`handover_pertamina`)**: Tersedia `test_amt_1795806692863` (`AMT`), `test_pengawas_1795806692893` (`PENGAWAS`), dan `test_admin_1795806692905` (`ADMIN`), namun belum ada akun test `SUPER_ADMIN` maupun akun `AMT` test kedua untuk uji IDOR lintas AMT di UI `handover_pertamina`.
- **Push Notification FCM Frontend**: `expo-notifications` belum terpasang dan frontend belum memanggil `POST /api/auth/fcm-token`; `serviceAccountKey.json` Firebase belum tersedia di lingkungan lokal.
- **Identifikasi AMT 2**: Kolom `Handover.amt1` dan `Handover.amt2` bertipe string nama (bukan foreign key `userId`); di endpoint SOS sudah dimitigasi dengan exact full-name match dan guard duplikasi nama.
- **Pembaruan Real-Time**: Belum ada WebSocket/SSE sehingga pembaruan alert di dashboard bergantung pada polling 12 detik saat fokus atau pull-to-refresh.

## 6. Status Pengujian Terakhir
- **Integration Test (`npm run test:integration` pada `digihandover_test`)**: **9/9 Suites Passed, 101/101 Tests Passed** (`125.099 s`), termasuk `sosWorkflow.integration.test.js` & `sosAttachments.integration.test.js`.
- **Unit Test & Guard Test Backend (`npm test`, 100% Non-DB)**: **9/9 Suites Passed, 46/46 Tests Passed** (`13.897 s`), termasuk `sosUpload.test.js` & `sosWorkflow.test.js`.
- **Unit Test Frontend (`npm test` via `node --test`)**: **11 Suites, 77/77 Tests Passed** (`5.458 s`).
- **Linting Backend & Frontend**: **0 error**.
