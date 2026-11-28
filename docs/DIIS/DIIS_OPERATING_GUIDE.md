# DIIS Operating Guide

## 1. Panduan Admin (Konfigurasi & Analitik)
1. **Membuat & Mengubah Checklist**:
   - Buka menu **DIIS Checklist Studio** (`DiisChecklistStudio`) pada sidebar/dashboard Admin.
   - Versi `PUBLISHED` bersifat *immutable* (tidak dapat diedit langsung). Tekan **Buat Draft Baru** (`POST /api/diis/checklists/versions/:versionId/draft`) untuk menggandakan versi aktif menjadi `DRAFT`.
   - Tambahkan atau sesuaikan item pengecekan maupun item foto tampak kendaraan (`OVERVIEW_PHOTO`), atur kategori (`A`, `B`, `OVERVIEW`, atau kategori custom), dan tentukan apakah validasi AI aktif (`aiValidationEnabled`).
2. **Menentukan Kriteria AI & Kebutuhan Foto**:
   - Pada item di versi `DRAFT`, buka builder **Kriteria AI** untuk menambah aturan (`VISUAL`, `OCR`, `DATABASE_MATCH` seperti `vehicle.noPolisi` atau `vehicle.sealNumber`, atau `MEASUREMENT`) dan threshold keyakinan (`0.1`–`1.0`).
   - Pada **Persyaratan Foto**, tentukan sudut wajib, jumlah minimum foto, instruksi bagi AMT, dan opsi *hanya wajib saat rusak* (`requireWhenDamagedOnly`).
3. **Smart Checklist Generator**:
   - Masukkan prompt kebutuhan inspeksi pada form Smart Generator di **DIIS Checklist Studio** (memerlukan `GEMINI_API_KEY` atau provider AI aktif; jika belum dikonfigurasi sistem menampilkan status tidak tersedia).
4. **Publish Versi & Analitik**:
   - Tekan **Publish** untuk mengaktifkan `DRAFT` menjadi `PUBLISHED`. Versi sebelumnya otomatis menjadi `ARCHIVED`.
   - Buka **AI Inspection Analytics** (`DiisAnalytics`) untuk memantau status konektivitas provider AI, tingkat kelulusan foto, rasio retake/error, dan temuan kerusakan.

## 2. Panduan Pengawas (Monitoring & Komparasi)
- Buka **Monitoring Audit AI (DIIS)** atau **Riwayat Handover** → pilih transaksi handover → **Detail Handover**.
- Pengawas dapat memantau kartu **Bukti Foto & Validasi AI (DIIS)** untuk setiap item, membuka audit modal penuh (lihat confidence, kriteria per item, dan status kualitas foto), serta melihat riwayat perbandingan **Before/After**.
- Pengawas tetap menjalankan persetujuan perbaikan (`APPROVE_REPAIR` / `REJECT_REPAIR`) sesuai alur existing setelah temuan tercatat; tidak ada fitur pengesahan manual atas foto yang ditolak AI.

## 3. Panduan AMT / Driver (Pelaksanaan Inspeksi)
1. **Scan QR Kendaraan** (`ScannerScreen`) untuk memulai atau mengakhiri pekerjaan — sistem otomatis menginisiasi `InspectionSession` berdasarkan versi checklist `PUBLISHED` terbaru.
2. **Mengisi Checklist & Foto Bukti AI**:
   - Jawab kondisi setiap item checklist dan buka kamera (**Ambil Foto Bukti (AI)** / foto tampak kendaraan).
   - Ikuti instruksi sudut kamera pada layar. Setelah foto diambil, status akan berjalan: *Menunggu Upload* → *Menunggu AI* → *AI Memeriksa Foto*.
   - **Jika Foto Diterima (`VALID`)**: Dapat dilanjutkan (bahkan jika AI mendeteksi kerusakan nyata pada kendaraan — status tampil *Foto Diterima* dengan label *Temuan Kerusakan (FAIL)* dan tercatat otomatis sebagai temuan).
   - **Jika Foto Ditolak (`BLUR`, `INVALID`, `INCOMPLETE`, `UNCERTAIN`)**: Baca instruksi perbaikan dari AI, tekan **Ambil Ulang Foto (Retake)**.
   - **Jika `AI_ERROR`**: Layanan AI sedang bermasalah; tekan **Ulangi Validasi AI (Retry)** atau ambil ulang foto jika diperlukan.
3. **Finalisasi Handover**:
   - Tombol kirim/finalisasi aktif saat progress backend mencapai **100% (`READY_TO_FINALIZE`)**.
