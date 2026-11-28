# DIIS Database Design (`MySQL` + `Prisma ORM`)

## 1. Perluasan Tabel Existing (Backward-Compatible)
Seluruh perubahan pada tabel lama bersifat nullable/opsional sehingga tidak merusak data handover historis:
- **`Vehicle` (`vehicle`)**: Menambahkan kolom `sealNumber` (`VARCHAR(100) NULL`) sebagai target pencocokan `DATABASE_MATCH` pada kriteria segel.
- **`ChecklistItem` (`checklistitem`)**: Menambahkan metadata konfigurasi DIIS (`description`, `instruction`, `appliesToType`, `vehicleType`, `photoRequired`, `photoCount`, `requiredAngle`, `photoCriteria`, `aiValidationEnabled`, `isActive`, `isArchived`, `sortOrder`).
- **`Handover` (`handover`)**: Menambahkan `checklistVersionId`, `checklistVersionNo`, `inspectionSessionId` (`@unique`), dan `aiValidationSummary` (`Json?`).
- **`HandoverItem` (`handoveritem`)**: Menambahkan `itemVersionId` dan `aiValidationMeta` (`Json?`).
- **`Photo` (`photo`)**: Menambahkan `evidenceId` (`@unique`), `sha256Hash`, dan `perceptualHash`.

## 2. Daftar 12 Model Baru DIIS

| Model Prisma | Nama Tabel MySQL | Fungsi Utama |
| :--- | :--- | :--- |
| `ChecklistCategory` | `checklist_category` | Kategori checklist fleksibel (`A`, `B`, `OVERVIEW`, serta kategori custom Admin) |
| `ChecklistTemplate` | `checklist_template` | Master template inspeksi per `vehicleType` / `appliesToType` (`ALL`, `mulai`, `akhiri`) |
| `ChecklistVersion` | `checklist_version` | Versi immutable (`DRAFT` \| `PUBLISHED` \| `ARCHIVED`), nomor versi unik per template |
| `ChecklistItemVersion` | `checklist_item_version` | Snapshot item (`CHECKLIST_ITEM` atau `OVERVIEW_PHOTO`), severity, `aiValidationEnabled`, `maxRetries` |
| `ChecklistCriterion` | `checklist_criterion` | Aturan validasi AI (`VISUAL` \| `OCR` \| `DATABASE_MATCH` \| `MEASUREMENT`), `confidenceThreshold`, `ocrRules`, `matchField` |
| `ChecklistPhotoRequirement` | `checklist_photo_requirement` | Kebutuhan foto wajib (sudut kamera, `minPhotos`, `maxPhotos`, `cameraOnly`, `requireWhenDamagedOnly`) |
| `InspectionSession` | `inspection_session` | Sesi inspeksi server-authoritative, menyimpan `checklistSnapshot`, `scanTokenHash`, `idempotencyKey`, dan counter progress |
| `InspectionSessionItem` | `inspection_session_item` | Status per item dalam sesi (`PENDING`, `EVIDENCE_REQUIRED`, `PROCESSING`, `RETAKE_REQUIRED`, `AI_ERROR`, `COMPLETED`) & `retakeCount` |
| `InspectionEvidence` | `inspection_evidence` | Bukti foto privat per item (`originalFileKey`, `previewFileKey`, `thumbFileKey`), hash integritas (`sha256Hash`, `perceptualHash`), GPS, `validationStatus`, `inspectionFinding`, `supersededByEvidenceId`, `isActive` |
| `AiValidationResult` | `ai_validation_result` | Log terstruktur hasil analisis AI dan keputusan backend (`criteriaChecks`, `damageDetections`, `imageQuality`, `rawResponse`, `latencyMs`) |
| `ValidationAttempt` | `validation_attempt` | Riwayat eksekusi antrean/retry (`attemptNumber`, `jobId`, `queueMode`, `status`, `errorCode`, `errorMessage`, `latencyMs`) |
| `BeforeAfterComparison` | `before_after_comparison` | Rekaman perbandingan kondisi sebelum/sesudah (`comparable`, `incompatibilityReason`, `changesDetected`, `visualDiffDetails`, `confidence`) |

## 3. File Migrasi & Strategi Keamanan Database
- File migrasi SQL tersimpan di `backend/prisma/migrations/20261128095000_add_diis_intelligent_inspection_system/migration.sql`.
- Pengujian dan verifikasi skema dijalankan secara terisolasi pada database uji (`digihandover_test`) tanpa menyentuh database operasional `handover_pertamina`.
