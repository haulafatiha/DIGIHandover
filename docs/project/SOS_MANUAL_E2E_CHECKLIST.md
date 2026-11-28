# Panduan & Checklist Pengujian Manual E2E — Fitur Lampiran Foto Kondisi Darurat SOS (F6)

**Status Dokumen:** Menunggu Eksekusi Manual (Belum Dijalankan)  
**Target Aplikasi:** DIGIHandover (Android & Web)  
**Database Development:** `handover_pertamina` (`localhost:3306`, tabel `sos_attachment` sudah tersedia sejak Tahap F5)

---

## 1. Konfigurasi Lingkungan & Cara Menjalankan Aplikasi

### A. Menjalankan Backend
```powershell
cd backend
npm start
# atau mode development dengan auto-reload:
npm run dev
```
- Backend berjalan pada port `3000` (`0.0.0.0:3000`) menggunakan konfigurasi `backend/.env` yang mengarah ke database `handover_pertamina`.

### B. Menjalankan Frontend Expo Web
```powershell
cd frontend
npm run web
```
- Membuka aplikasi pada browser lokal (`http://localhost:8081` atau port Metro yang tampil).

### C. Menjalankan Frontend Android
```powershell
cd frontend
npm run android
# atau untuk scan QR via Expo Go di perangkat fisik:
npm start
```

### D. Resolusi Base URL API (`frontend/config.js`)
- **Web lokal (`localhost` / `127.0.0.1`)**: `http://localhost:3000` (atau `EXPO_PUBLIC_API_URL` jika diawali `https://`).
- **Web melalui LAN IP**: `http://<hostname>:3000`.
- **Android Expo Go (perangkat fisik satu jaringan Wi-Fi)**: otomatis mendeteksi host Metro (`http://<expoHost>:3000`).
- **Android Emulator**: fallback ke `http://10.0.2.2:3000`.

### E. Endpoint Fitur Lampiran Foto SOS
- Buat SOS utama: `POST /api/sos`
- Unggah lampiran foto: `POST /api/sos/:id/attachments` (`multipart/form-data`, field `photos`, maks 3 foto, format JPEG/PNG/WebP, batas frontend 5 MB / backend 10 MB mentah -> WebP maks 5 MB).
- Akses file foto privat: `GET /api/sos/:id/attachments/:attachmentId/file?variant=thumb|full` (wajib header `Authorization: Bearer <TOKEN>`, tanpa `?token=` di query URL).

### F. Persyaratan Izin Kamera & Galeri (Expo SDK 58 — `frontend/app.json`)
- Android permissions: `android.permission.CAMERA`, `android.permission.READ_EXTERNAL_STORAGE`, `android.permission.READ_MEDIA_IMAGES`.
- Plugin terpasang: `expo-image-picker` (`~58.0.10`) dan `expo-camera` (`~58.0.12`).

---

## 2. Daftar Akun Test & Batasan Keamanan

| Role | Username Akun Test | Status Ketersediaan |
| :--- | :--- | :--- |
| `AMT` (Pelapor) | `test_amt_1795806692863` (`USR-0001`) | **Tersedia** |
| `PENGAWAS` | `test_pengawas_1795806692893` (`USR-0002`) | **Tersedia** |
| `ADMIN` | `test_admin_1795806692905` (`USR-0003`) | **Tersedia** |
| `SUPER_ADMIN` | *(Belum tersedia akun test khusus)* | **Tidak Tersedia (`BLOCKED`)** |
| `AMT` #2 (Uji Lintas AMT) | *(Belum tersedia akun test kedua)* | **Tidak Tersedia (`BLOCKED`)** |

> [!CAUTION]
> **Aturan Wajib Selama Pengujian Manual:**
> 1. **DILARANG** mengirim SOS menggunakan akun AMT operasional nyata.
> 2. **DILARANG** mengubah, menonaktifkan, atau menghapus data pengguna maupun SOS operasional yang bukan hasil uji ini.
> 3. **DILARANG** menghapus file pada `backend/private_uploads/sos/` milik pengguna lain.
> 4. Skenario yang membutuhkan akun `SUPER_ADMIN` atau `AMT` test kedua ditandai **`BLOCKED`** hingga akun test khusus disetujui dan disediakan.

---

## 3. Checklist Pengujian Manual E2E

### A. Pengujian Android (Perangkat Fisik / Emulator)

| Nomor Skenario | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status (PASS / FAIL / BLOCKED) |
| :--- | :--- | :--- | :--- | :--- |
| **AND-01** | Login di aplikasi Android menggunakan akun test `test_amt_1795806692863`. | Berhasil masuk ke Beranda AMT dan tombol SOS darurat terlihat. | *Belum dijalankan* | **PENDING** |
| **AND-02** | Tekan tombol SOS untuk membuka `SosTriggerModal`. | Modal terbuka menampilkan bagian **Lampiran Foto Kondisi Darurat** dengan counter `0/3`, hanya tombol **Ambil Foto (Kamera)**, dan **tidak ada** tombol/opsi pilih dari galeri. | *Belum dijalankan* | **PENDING** |
| **AND-03** | Ketuk **Ambil Foto (Kamera)**, berikan izin kamera saat diminta, lalu ambil 1 foto. | Kamera in-app terbuka layar penuh menyerupai kamera Scan QR (tombol kembali kiri atas, kontrol flash kanan atas, tombol shutter bawah, **tanpa** kotak QR dan **tanpa** teks "Posisikan QR"); foto berhasil diambil, muncul thumbnail preview dengan tombol hapus (`x`), dan counter menjadi `1/3`. | *Belum dijalankan* | **PENDING** |
| **AND-04** | Ketuk **Ambil Foto (Kamera)** lagi sebanyak 2 kali untuk mengambil foto ke-2 dan ke-3. | Total 3 foto tampil pada strip preview, counter menjadi `3/3`, dan tombol **Ambil Foto (Kamera)** berubah menjadi **Kuota Foto Penuh (3/3)** (nonaktif). | *Belum dijalankan* | **PENDING** |
| **AND-05** | Ketuk tombol hapus (`x`) pada salah satu thumbnail di preview sebelum mengirim. | Foto tersebut terhapus dari preview dan counter kembali menjadi `2/3`. | *Belum dijalankan* | **PENDING** |
| **AND-06** | Pastikan tidak ada jalur pengambilan foto dari galeri di UI `SosTriggerModal` serta batas maksimal tetap `3` foto. | Opsi galeri tidak tersedia; tombol kamera kembali nonaktif begitu foto mencapai `3/3`. | *Belum dijalankan* | **PENDING** |
| **AND-07** | Isi deskripsi uji (misal `[TEST] Uji foto SOS Android`) lalu ketuk **Kirim SOS**. | Status modal berubah menjadi **SOS Terkirim** dengan nomor `SOS-...` tanpa error; di backend tercatat 1 `sos_alert` dan lampiran di `sos_attachment` serta file WebP di `backend/private_uploads/sos/`. | *Belum dijalankan* | **PENDING** |
| **AND-08** | Buka menu **Riwayat SOS** (`SosHistoryScreen`), temukan laporan uji, dan ketuk thumbnail foto. | Thumbnail foto tampil terotentikasi; saat diketuk, `SosPhotoViewerModal` terbuka layar penuh dan dapat berpindah antar foto (`prev`/`next`). | *Belum dijalankan* | **PENDING** |
| **AND-09** | Buka `SosTriggerModal` lagi, isi deskripsi `[TEST] SOS tanpa foto`, jangan pilih foto, lalu ketuk **Kirim SOS**. | Laporan SOS tetap berhasil dikirim tanpa mewajibkan lampiran foto. | *Belum dijalankan* | **PENDING** |
| **AND-10** | Pilih 1 foto, matikan/putus sementara endpoint upload atau unggah file tidak valid/rusak, lalu kirim SOS (atau simulasikan kegagalan Stage 2). | Laporan SOS utama tetap tercatat (`POST /api/sos` sukses) dan modal menampilkan banner peringatan kuning bahwa foto gagal terunggah tanpa menghapus SOS. | *Belum dijalankan* | **PENDING** |

---

### B. Pengujian Web (Browser Desktop)

| Nomor Skenario | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status (PASS / FAIL / BLOCKED) |
| :--- | :--- | :--- | :--- | :--- |
| **WEB-01** | Buka Expo Web (`http://localhost:8081`), buka DevTools (`F12` -> tab **Network**), lalu login sebagai `test_amt_1795806692863`. | Berhasil login ke Beranda AMT. | *Belum dijalankan* | **PENDING** |
| **WEB-02** | Buka `SosTriggerModal` pada perangkat Web yang memiliki kamera/webcam, pastikan tidak ada tombol galeri, lalu klik **Ambil Foto (Kamera)** untuk mengambil 2 foto. | Hanya tombol kamera yang tersedia (tanpa tombol galeri); thumbnail preview tampil di modal dan counter menunjukkan `2/3`. *(Jika desktop tidak memiliki webcam, catat sebagai keterbatasan perangkat).* | *Belum dijalankan* | **PENDING** |
| **WEB-03** | Hapus 1 foto dari preview dengan mengklik ikon `x`. | Thumbnail terhapus, counter menjadi `1/3`. | *Belum dijalankan* | **PENDING** |
| **WEB-04** | Isi deskripsi `[TEST] Uji foto SOS Web` lalu klik **Kirim SOS**. | Request `POST /api/sos` (`201`) diikuti `POST /api/sos/:id/attachments` (`201`) terlihat di tab Network; modal menampilkan sukses. | *Belum dijalankan* | **PENDING** |
| **WEB-05** | Buka **Riwayat SOS** dan klik thumbnail foto hingga terbuka di `SosPhotoViewerModal`. | Thumbnail dan foto ukuran penuh tampil jelas; menutup viewer/halaman tidak menyebabkan error console. | *Belum dijalankan* | **PENDING** |
| **WEB-06** | Periksa tab **Network** untuk seluruh request `.../attachments/.../file?variant=thumb` dan `variant=full`. | Request menggunakan header `Authorization: Bearer <TOKEN>`, respon `200 image/webp` (`blob`), dan **tidak ada** parameter `?token=` pada URL. | *Belum dijalankan* | **PENDING** |
| **WEB-07** | Simulasikan kegagalan Stage 2 (misal blokir URL `attachments` via DevTools Network Blocking), lalu kirim SOS dengan foto. | `POST /api/sos` hanya dipanggil **1 kali** (tidak membuat SOS ganda), SOS tercatat, dan muncul peringatan non-blocking bahwa foto gagal diunggah. | *Belum dijalankan* | **PENDING** |

---

### C. Pengujian Role Petugas (`PENGAWAS`, `ADMIN`, `SUPER_ADMIN`)

| Nomor Skenario | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status (PASS / FAIL / BLOCKED) |
| :--- | :--- | :--- | :--- | :--- |
| **PTR-01** | Login sebagai `test_pengawas_1795806692893` (`PENGAWAS`), buka Pusat Pesan / Notifikasi, lalu klik notifikasi `VIEW_SOS` dari SOS test di atas. | Notifikasi mengarahkan langsung ke `SosDetailScreen` untuk ID SOS test tersebut, dan seluruh lampiran foto tampil pada bagian **Lampiran Foto Kondisi Darurat**. | *Belum dijalankan* | **PENDING** |
| **PTR-02** | Pada SOS test (status `ACTIVE`), klik **TANGANI SOS** sebagai `PENGAWAS`. | Status SOS test berubah menjadi `RESPONDING` (`Sedang Ditangani`) dan foto tetap tampil. | *Belum dijalankan* | **PENDING** |
| **PTR-03** | Login sebagai `test_admin_1795806692905` (`ADMIN`), buka notifikasi / Dashboard Darurat, lalu buka detail SOS test yang sama. | Notifikasi & daftar SOS tampil, detail menampilkan foto lampiran dalam thumbnail maupun layar penuh, dan **SELESAIKAN SOS** mengubah status SOS test menjadi `RESOLVED`. | *Belum dijalankan* | **PENDING** |
| **PTR-04** | Uji login dengan akun test `SUPER_ADMIN`, buka notifikasi/detail SOS, lihat lampiran foto, dan verifikasi aksi penanganan pada SOS test baru. | Akun test `SUPER_ADMIN` belum tersedia di database `handover_pertamina` (hanya ada 1 akun `SUPER_ADMIN` operasional). | *Tidak dijalankan — menunggu akun test `SUPER_ADMIN`* | **BLOCKED** |

---

### D. Pengujian Keamanan Akses Foto

| Nomor Skenario | Langkah Pengujian | Hasil yang Diharapkan | Hasil Aktual | Status (PASS / FAIL / BLOCKED) |
| :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Buka URL `/api/sos/<SOS_ID>/attachments/<ATT_ID>/file?variant=full` langsung di tab browser baru (tanpa header `Authorization`). | Server menolak akses dengan status `401 Unauthorized` dan gambar tidak tampil. | *Belum dijalankan* | **PENDING** |
| **SEC-02** | Coba akses URL file via folder publik (`/uploads/sos/...` atau `/private_uploads/sos/<fileKey>`). | Server menolak / tidak melayani file (`404` / tidak ada static mount untuk `private_uploads`). | *Belum dijalankan* | **PENDING** |
| **SEC-03** | Login sebagai `AMT` kedua yang bukan pembuat SOS test, lalu coba akses detail/endpoint foto milik `test_amt_1795806692863`. | Akun `AMT` test kedua belum tersedia di `handover_pertamina` (hanya ada 1 akun `test_amt_*` dan sisanya akun AMT operasional). | *Tidak dijalankan — menunggu akun test `AMT` kedua* | **BLOCKED** |
| **SEC-04** | Periksa folder `backend/private_uploads/sos/` setelah upload foto test. | Nama file tersimpan berupa `<uuid>.webp` dan `<uuid>_thumb.webp`, bukan nama file asli perangkat pengguna. | *Belum dijalankan* | **PENDING** |
