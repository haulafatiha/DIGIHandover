# DIIS Security & Access Control

## 1. Authentication & Private Evidence Serving
- Seluruh endpoint `/api/diis/*` dilindungi middleware `authenticateToken` yang memverifikasi JWT dan validitas sesi database (`activeSessionId`, `sessionExpiresAt`).
- Endpoint penyajian foto bukti (`GET /api/diis/evidences/:evidenceId/file`) **wajib menggunakan header `Authorization: Bearer <token>`**.
  - Pengiriman token pada query string (`?token=...`) ditolak secara eksplisit (`400 Bad Request`).
  - Komponen frontend `AuthenticatedEvidenceImage.js` mengunduh biner gambar dengan header `Authorization` (Blob object URL di Web dan file cache sementara di Native) tanpa membocorkan token di URL.
- **Path Traversal Prevention**: `resolveSafeEvidencePath` di `backend/src/middleware/evidenceUpload.js` memvalidasi `path.basename` dan memastikan path teresolusi berada di dalam `backend/private_uploads/evidences/`.

## 2. RBAC & Ownership Isolation
- **Admin / Super Admin**: Mengelola kategori (`POST/PUT /api/diis/categories`), template & versi checklist (`DRAFT` → `PUBLISHED`), kriteria AI, Smart Checklist Generator, Analytics (`/api/diis/analytics`), serta ekspor PDF DIIS (`/api/diis/reports/pdf/:handoverId`).
- **Pengawas**: Read-only terhadap versi checklist, dapat melihat bukti foto, status AI, laporan ringkasan DIIS, status provider, dan menjalankan perbandingan Before/After (`/api/diis/comparisons`). Pengawas **tidak** dapat menimpa atau mengesahkan manual foto yang ditolak AI.
- **AMT / USER**: Terbatas pada sesi miliknya sendiri (`session.userId === req.user.id` dan `evidence.userId === req.user.id`). Percobaan membaca sesi, mengunggah bukti, retake, retry, finalisasi, atau mengakses file bukti milik AMT lain ditolak (`403 Forbidden`).

## 3. Anti-Bypass & Integritas Bukti Foto
1. **QR Scan Token Enforcement**: `createInspectionSession` memvalidasi `scanToken` sekali pakai (`scanTokenService`) terikat pada `userId + vehicleId + processType`.
2. **Legacy Endpoint Anti-Bypass**: `POST /api/handovers` memblokir pengajuan langsung (`400`, `requireInspectionSession: true`) apabila terdapat item checklist `PUBLISHED` yang mewajibkan validasi foto AI, kecuali dipanggil dengan `inspectionSessionId` yang telah difinalisasi.
3. **Zero Manual Bypass di UI & Backend**: `DiisSmartCameraModal.js` hanya mendukung pengambilan foto kamera langsung (`Camera-Only`, tanpa galeri). Status selain `VALID` tidak pernah diizinkan pada `finalizeInspectionSession`.
4. **Integritas Kriptografis & Anti-Duplikasi**: Setiap foto yang diunggah dihitung `sha256Hash` (file asli) dan `perceptualHash` 64-bit dHash (`Sharp`), menandai indikasi duplikasi dalam sesi jika hash identik atau jarak Hamming `<= 4`.
5. **Rate Limiting**: `aiRateLimiter` diterapkan pada route unggahan bukti, retake, retry, Smart Generator, dan Before/After Comparison untuk melindungi biaya & stabilitas API AI.
