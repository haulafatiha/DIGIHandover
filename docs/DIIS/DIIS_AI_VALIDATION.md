# DIIS AI Vision & Validation Decision Engine

## 1. Arsitektur Provider Independen Vendor
Semua integrasi model AI diisolasi di `backend/src/services/aiVision/`:
- **`AiProviderInterface.js`**: Kontrak dasar adapter (`analyzeEvidence`, `generateChecklistDraft`, `compareBeforeAfter`, `getStatus`) serta builder prompt dinamis dari aturan database Admin.
- **`GeminiVisionAdapter.js`**: Adapter utama berbasis Gemini Vision API (konfigurasi via `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_VISION_TIMEOUT_MS`). Memparsing output JSON terstruktur secara ketat.
- **`OpenAiCompatibleAdapter.js`**: Adapter sekunder untuk endpoint vision berformat OpenAI Chat Completions (`OPENAI_VISION_BASE_URL`, `OPENAI_VISION_API_KEY`, `OPENAI_VISION_MODEL`, diaktifkan via `AI_VISION_PROVIDER=openai-compatible`).
- **`aiProviderRegistry.js`**: Mengelola pemilihan provider aktif, mempublikasikan status jujur (`available: false` bila API key kosong), serta menyediakan hook test `setOverrideProvider`.

## 2. Pemisahan Ketat: Evidence Validation vs Inspection Finding
`ValidationDecisionEngine.js` mengevaluasi respons AI mentah di backend dan memisahkan dua dimensi keputusan:

| Dimensi | Nilai Valid | Makna Operasional |
| :--- | :--- | :--- |
| **`evidenceStatus`** | `VALID`, `INVALID`, `INCOMPLETE`, `BLUR`, `UNCERTAIN`, `AI_ERROR` | Menentukan apakah **foto bukti** layak diterima atau harus *Retake*/*Retry* |
| **`inspectionFinding`** | `PASS`, `FAIL`, `UNABLE_TO_ASSESS` | Menentukan kondisi **objek/item kendaraan** berdasarkan bukti yang diterima |

### Aturan Penegakan Kritis
1. **Foto Kerusakan Nyata = `VALID` + `FAIL`**: Jika foto jernih, sudut sesuai, dan AI mendeteksi kerusakan/temuan pada kendaraan (`hasFailedCriterion || hasVisibleDamage`), bukti foto tetap diterima sebagai `VALID` (bukan ditolak), dan `inspectionFinding` ditetapkan `FAIL`. Saat finalisasi, item otomatis membentuk `Issue` (dan mengubah status `Vehicle` menjadi `Maintenance` jika severity `Major` pada kategori berdampak kendaraan).
2. **Foto Kualitas Buruk = Ditolak untuk Retake**:
   - `imageQuality.isBlurry === true` → **`BLUR`** (`UNABLE_TO_ASSESS`)
   - Gelap / overexposed / resolusi rendah / tertutup objek → **`INVALID`** (`UNABLE_TO_ASSESS`)
   - Sudut/bagian wajib tidak terlihat (`requiredViewStatus.satisfied === false`) → **`INCOMPLETE`** (`UNABLE_TO_ASSESS`)
3. **Kalibrasi Confidence Threshold**: Jika kriteria wajib (`isRequired !== false`) menghasilkan `PASS` tetapi `confidence < confidenceThreshold`, backend menurunkan status kriteria ke `UNABLE_TO_ASSESS` dan menetapkan evidence status menjadi **`UNCERTAIN`**.
4. **Pencocokan Database Deterministik (`DATABASE_MATCH`)**: Backend menormalisasi teks (`normalizeTextForMatch`) dari hasil OCR AI dan membandingkannya secara langsung terhadap kolom kendaraan resmi (`noPolisi`, `sealNumber`, `barcode`, `jenisKendaraan`, `brand`).
5. **Kejujuran Tipe `MEASUREMENT`**: Kriteria bertipe `MEASUREMENT` (misal ketebalan rem dalam mm atau tekanan angin) tidak diperbolehkan mengklaim `PASS` hanya dari foto kamera standar — selalu ditetapkan `UNABLE_TO_ASSESS` kecuali dihubungkan dengan sensor/alat ukur fisik.
6. **Kegagalan Layanan (`AI_ERROR`)**: Timeout atau respons AI rusak menghasilkan `AI_ERROR` dan **tidak pernah** disetujui sebagai `VALID`.
