# DIIS Deployment & Environment Guide

## 1. Variabel Environment Backend (`backend/.env`)
Salin rujukan dari `backend/.env.example`:

| Variable | Contoh / Default | Keterangan |
| :--- | :--- | :--- |
| `AI_VISION_PROVIDER` | `gemini` | Provider aktif (`gemini` atau `openai-compatible`) |
| `GEMINI_API_KEY` | *(secret)* | API key Google Gemini Vision (hanya di backend, tidak pernah di frontend) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Model Gemini Vision untuk inspeksi & Smart Generator |
| `OPENAI_VISION_API_KEY` | *(opsional)* | API key adapter sekunder OpenAI-compatible |
| `OPENAI_VISION_BASE_URL` | `https://api.openai.com/v1` | Endpoint base OpenAI-compatible |
| `OPENAI_VISION_MODEL` | `gpt-4o-mini` | Model adapter sekunder |
| `REDIS_URL` | `redis://127.0.0.1:6379` | URL Redis untuk antrean BullMQ (`inspectionQueueService`) |
| `DIIS_QUEUE_MODE` | `auto` | `auto` (gunakan BullMQ jika Redis siap, inline async jika offline) atau `strict_redis` |
| `AI_VISION_TIMEOUT_MS` | `25000` | Timeout panggilan API Vision (ms) |
| `AI_JOB_TIMEOUT_MS` | `30000` | Timeout job antrean validasi (ms) |
| `AI_MAX_RETRIES` | `3` | Batas maksimum retry validasi AI per foto |
| `AI_WORKER_CONCURRENCY` | `2` | Concurrency worker BullMQ |

## 2. Database Migration
File SQL migrasi berada di:
`backend/prisma/migrations/20261128095000_add_diis_intelligent_inspection_system/migration.sql`

Langkah deployment ke target database baru / staging / produksi setelah backup penuh:
1. Pastikan variabel `DATABASE_URL` menunjuk ke database target yang benar.
2. Terapkan migrasi secara non-destruktif (atau inspeksi SQL terlebih dahulu):
   ```bash
   cd backend
   npx prisma generate
   ```
   Terapkan file SQL `migration.sql` atau jalankan `npx prisma migrate deploy` sesuai workflow migrasi server target.
3. **Peringatan Penting**: Pastikan proses Node.js (`nodemon`/`node index.js`) dihentikan sesaat sebelum `npx prisma generate` di Windows agar binary `query_engine-windows.dll.node` tidak terkunci `EPERM`.

## 3. Penyimpanan Privat & Retensi File
- Pastikan direktori `backend/private_uploads/evidences/` writable oleh user service backend dan **tidak pernah** diekspos melalui `express.static`.
- Gunakan Docker volume persisten untuk `backend/private_uploads/` pada environment container (`docker-compose.yml`).

## 4. Redis & Graceful Shutdown
- Backend mendaftarkan `closeQueue()` pada sinyal `SIGTERM`/`SIGINT` di `backend/index.js` agar worker dan koneksi Redis menutup dengan rapi saat restart.
- Jika Redis belum berjalan dan `DIIS_QUEUE_MODE=auto`, backend tetap beroperasi memakai inline async bounded runner tanpa crash startup.
