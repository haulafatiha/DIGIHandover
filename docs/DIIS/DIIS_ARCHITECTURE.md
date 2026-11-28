# DIGIHandover Intelligent Inspection System (DIIS) — System Architecture

## 1. Gambaran Umum
**DIGIHandover Intelligent Inspection System (DIIS)** mengintegrasikan sistem inspeksi serah terima mobil tangki (AMT) yang sudah ada pada DIGIHandover dengan:
- **Manajemen Checklist Dinamis & Versioned (`DRAFT` / `PUBLISHED` / `ARCHIVED`)**
- **Kriteria AI Vision & Persyaratan Foto per-Item** (termasuk 4 foto tampak kendaraan sebagai item dinamis)
- **Server-Side Authoritative Inspection Session** dengan perhitungan progress deterministik
- **Penyimpanan Bukti Foto Privat** (Original + Sharp WebP Preview + Thumb + SHA-256 + dHash)
- **Antrean Validasi Asinkron (`BullMQ` + `ioredis`)** beserta mekanisme retry/timeout dan fallback yang aman
- **Validation Decision Engine (Server-Side)** yang memisahkan status keabsahan bukti (*Evidence Validation*) dari temuan inspeksi (*Inspection Finding*)
- **Smart Checklist Generator**, **Before/After Evidence Comparison**, **AI Analytics**, dan **Automated PDF & Excel Reporting**

## 2. Arsitektur Lapisan Sistem

```text
[React Native / Web UI (Admin, Pengawas, AMT)]
   │  Bearer JWT + Camera-Only Evidence Upload (Multipart JPEG/PNG/WebP)
   ▼
[Express API Layer — /api/diis/* & /api/handovers]
   ├── Auth & RBAC Middleware (authenticateToken, authorizeRole, aiRateLimiter)
   ├── Evidence Upload Processor (backend/src/middleware/evidenceUpload.js + Sharp)
   ├── Checklist Version Service (backend/src/services/checklistVersionService.js)
   ├── Inspection Session Service (backend/src/services/inspectionSessionService.js)
   ├── Inspection Queue Service (backend/src/services/inspectionQueueService.js)
   │      ├── Redis Available  -> BullMQ Queue & Worker (exponential backoff + timeout)
   │      └── Redis Unavailable -> strict_redis => AI_ERROR | auto => bounded inline runner
   ├── AI Provider Registry & Adapters (backend/src/services/aiVision/)
   │      ├── GeminiVisionAdapter (primary via GEMINI_API_KEY)
   │      └── OpenAiCompatibleAdapter (secondary OpenAI-compatible vision endpoint)
   ├── Validation Decision Engine (ValidationDecisionEngine.js)
   │      └── Enforces: VALID/INVALID/INCOMPLETE/BLUR/UNCERTAIN/AI_ERROR + PASS/FAIL/UNABLE_TO_ASSESS
   ├── Before/After Comparison Service (beforeAfterService.js)
   ├── Analytics Service (diisAnalyticsService.js)
   └── Reporting Controllers (diisReportController.js, reportController.js)
   │
   ▼
[MySQL (Prisma ORM)] + [Private Storage: backend/private_uploads/evidences/]
```

## 3. Prinsip Desain Utama
1. **Backend-Authoritative**: Progress sesi, kelayakan finalisasi, pencocokan database (`DATABASE_MATCH`), dan penetapan status `Handover` / `Vehicle` sepenuhnya dihitung di backend.
2. **Pemisahan Evidence Status vs Inspection Finding**: Foto yang jelas memperlihatkan kerusakan kendaraan tetap diterima sebagai bukti foto **`VALID`**, sedangkan **`inspectionFinding`** ditetapkan **`FAIL`** sehingga otomatis membentuk `Issue` dan memperbarui status kendaraan (`Major` → `Maintenance`).
3. **Immutability Checklist**: Versi checklist yang sudah `PUBLISHED` tidak pernah dimodifikasi langsung. Semua perubahan harus melalui `DRAFT` baru lalu dipublikasikan. Sinkronisasi dari endpoint legacy `/api/checklists` juga otomatis mengkloning versi baru apabila versi aktif telah memiliki sesi inspeksi.
4. **Backward Compatibility**: Data handover lama tanpa `inspectionSessionId` tetap dapat dibaca, ditampilkan di UI, dan diekspor ke PDF/Excel tanpa migrasi destruktif.

## 4. Peta Modul Utama
| Lapisan | File | Tanggung Jawab |
| :--- | :--- | :--- |
| Schema | `backend/prisma/schema.prisma` | 12 model DIIS + perluasan kolom opsional tabel legacy |
| Middleware | `backend/src/middleware/evidenceUpload.js` | Validasi signature file, Sharp preview/thumb, SHA-256, dHash |
| Validators | `backend/src/validators/diisSchemas.js` | Validasi Joi seluruh endpoint `/api/diis` |
| AI Adapters | `backend/src/services/aiVision/*` | Interface, Gemini adapter, OpenAI-compatible adapter, Decision Engine |
| Core Services | `backend/src/services/checklistVersionService.js`, `inspectionSessionService.js`, `inspectionQueueService.js` | Versioning checklist, state machine sesi, antrean validasi AI |
| Feature Services | `backend/src/services/beforeAfterService.js`, `diisAnalyticsService.js` | Komparasi Before/After & analitik database riil |
| Reporting | `backend/src/controllers/diisReportController.js`, `reportController.js` | PDF DIIS, summary JSON, Sheet Excel Validasi AI |
| Routes | `backend/src/routes/diis.js`, `backend/src/routes/handovers.js` | API `/api/diis/*` & anti-bypass `POST /api/handovers` |
| Frontend | `frontend/components/DiisSmartCameraModal.js`, `DiisEvidenceViewerModal.js`, `AuthenticatedEvidenceImage.js`, `frontend/screens/admin/DiisChecklistStudioScreen.js`, `DiisAnalyticsScreen.js`, `frontend/utils/diisService.js`, `diisHelper.js` | Studio checklist, kamera bukti AI per-item, polling validasi, audit viewer, analitik |
