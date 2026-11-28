# DIIS API Reference (`/api/diis`)

Seluruh endpoint di bawah prefix `/api/diis` mewajibkan header `Authorization: Bearer <JWT>` (`authenticateToken`).

## 1. Kategori & Manajemen Versi Checklist (Admin / Super Admin)
| Method | Endpoint | Role | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/diis/categories` | All Auth | Daftar kategori checklist aktif |
| `POST` | `/api/diis/categories` | Admin | Buat kategori baru (`code`, `name`, `affectsVehicleStatus`) |
| `PUT` | `/api/diis/categories/:id` | Admin | Ubah metadata kategori |
| `GET` | `/api/diis/checklists/active` | All Auth | Ambil versi `PUBLISHED` aktif (filter `vehicleType`, `processType`) |
| `GET` | `/api/diis/checklists/templates` | Admin/Pengawas | Daftar template checklist beserta daftar versi |
| `POST` | `/api/diis/checklists/templates` | Admin | Buat template baru otomatis dengan `DRAFT` v1 |
| `GET` | `/api/diis/checklists/versions` | Admin/Pengawas | Daftar versi (`templateId` opsional) |
| `GET` | `/api/diis/checklists/versions/:versionId` | All Auth | Detail lengkap versi checklist + item + kriteria + foto req |
| `POST` | `/api/diis/checklists/versions/:versionId/draft` | Admin | Klon versi ke `DRAFT` baru (menjaga versi `PUBLISHED` immutable) |
| `PUT` | `/api/diis/checklists/versions/:versionId/draft` | Admin | Perbarui judul/catatan `DRAFT` |
| `POST` | `/api/diis/checklists/versions/:versionId/publish` | Admin | Terbitkan `DRAFT` → `PUBLISHED` & arsipkan versi `PUBLISHED` sebelumnya |
| `POST` | `/api/diis/checklists/versions/:versionId/items` | Admin | Tambah item inspeksi atau `OVERVIEW_PHOTO` ke dalam `DRAFT` |
| `PUT` | `/api/diis/checklists/items/:itemVersionId` | Admin | Ubah item dalam `DRAFT` |
| `DELETE` | `/api/diis/checklists/items/:itemVersionId` | Admin | Hapus item dalam `DRAFT` |
| `POST` | `/api/diis/items/:itemVersionId/criteria` | Admin | Tambah aturan validasi AI (`ChecklistCriterion`) ke item `DRAFT` |
| `PUT` | `/api/diis/criteria/:criterionId` | Admin | Ubah aturan AI dalam `DRAFT` |
| `DELETE` | `/api/diis/criteria/:criterionId` | Admin | Arsipkan aturan AI dalam `DRAFT` |
| `POST` | `/api/diis/items/:itemVersionId/photo-requirements` | Admin | Tambah kebutuhan foto (`ChecklistPhotoRequirement`) pada item `DRAFT` |
| `PUT` | `/api/diis/photo-requirements/:reqId` | Admin | Ubah kebutuhan foto dalam `DRAFT` |
| `DELETE` | `/api/diis/photo-requirements/:reqId` | Admin | Hapus kebutuhan foto dari `DRAFT` |
| `POST` | `/api/diis/smart-generator` | Admin | Generate draft item & kriteria AI via provider terkonfigurasi (`503` jika belum terkonfigurasi) |

## 2. Sesi Inspeksi & Finalisasi (`InspectionSession`)
| Method | Endpoint | Role | Deskripsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/diis/sessions` | All Auth | Buat sesi inspeksi baru terikat QR scan token & snapshot versi `PUBLISHED` (mendukung `idempotencyKey`) |
| `GET` | `/api/diis/sessions` | All Auth | Daftar sesi (AMT hanya melihat miliknya sendiri) |
| `GET` | `/api/diis/sessions/:sessionId` | All Auth (Owner/Officer) | Detail sesi + item + evidence aktif |
| `GET` | `/api/diis/sessions/:sessionId/progress` | All Auth (Owner/Officer) | Progress backend otoritatif (`progressPercent`, counter item, status sesi) |
| `PUT` | `/api/diis/sessions/:sessionId/items/:itemVersionId` | All Auth (Owner/Officer) | Simpan jawaban `isGood` & `notes` item |
| `POST` | `/api/diis/sessions/:sessionId/finalize` | All Auth (Owner/Officer) | Finalisasi sesi menjadi `Handover` resmi + `Photo` + `Issue`/`AmtIssue` + status `Vehicle` (idempoten) |
| `GET` | `/api/diis/sessions/:sessionId/finalization-status` | All Auth (Owner/Officer) | Cek status finalisasi sesi |

## 3. Bukti Foto Privat & Validasi AI
| Method | Endpoint | Role | Deskripsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/diis/sessions/:sessionId/evidences` | All Auth (Owner/Officer) | Upload foto bukti multipart (field `photo`), proses Sharp + SHA-256 + dHash + enqueue AI |
| `POST` | `/api/diis/evidences/:evidenceId/retake` | All Auth (Owner/Officer) | Ambil ulang foto bukti (menonaktifkan evidence lama via `supersededByEvidenceId`, increment `retakeCount`) |
| `POST` | `/api/diis/evidences/:evidenceId/retry-validation` | All Auth (Owner/Officer) | Ulangi validasi AI untuk evidence berstatus non-`VALID` selama belum melewati `maxRetries` |
| `GET` | `/api/diis/evidences/:evidenceId` | All Auth (Owner/Officer) | Detail bukti + hasil validasi & riwayat percobaan |
| `GET` | `/api/diis/evidences/:evidenceId/status` | All Auth (Owner/Officer) | Polling ringan status validasi AI bukti foto |
| `GET` | `/api/diis/evidences/:evidenceId/validation-attempts` | All Auth (Owner/Officer) | Daftar log percobaan antrean validasi AI |
| `GET` | `/api/diis/evidences/:evidenceId/file` | All Auth (Owner/Officer) | Sajikan file gambar (`variant=original\|preview\|thumb`). Menolak `?token=` (`400`), hanya menerima header `Authorization: Bearer` |

## 4. Provider Status, Komparasi, Analytics & Reporting
| Method | Endpoint | Role | Deskripsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/diis/provider/status` | Admin/Pengawas | Status konektivitas dan kesiapan provider AI Vision aktif |
| `GET` | `/api/diis/analytics` | Admin | Agregasi metrik validasi AI, retake, error rate, kerusakan terdeteksi |
| `POST` | `/api/diis/comparisons` | Admin/Pengawas | Bandingkan 2 evidence (`beforeEvidenceId`, `afterEvidenceId`) untuk kendaraan yang sama |
| `GET` | `/api/diis/vehicles/:noPolisi/comparisons` | Admin/Pengawas | Riwayat komparasi Before/After kendaraan |
| `GET` | `/api/diis/reports/summary/:handoverId` | All Auth (Owner/Officer) | Ringkasan audit AI JSON untuk 1 handover |
| `GET` | `/api/diis/reports/pdf/:handoverId` | Admin | Unduh laporan PDF audit AI lengkap per handover |
