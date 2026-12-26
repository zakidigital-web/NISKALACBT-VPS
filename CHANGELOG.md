# Changelog Pembaruan Niskala CBT

Seluruh catatan pembaruan fitur, optimasi, dan perbaikan bug pada **Niskala CBT (Versi VPS & Vercel)** dicatat secara berurutan di dokumen ini.

---

## [v1.6.0] - [2026-12-26] — Efisiensi Tampilan Identitas & White Label (Collapsible Accordion)

### Pembaruan UI
- **Pengaturan White Label Ringkas & Collapsible (`AdminBrandingSettings.tsx`)**:
  - Mengubah 4 bagian pengaturan (*Identitas Sekolah*, *Logo & Fitur Akses/Geofence*, *Warna & Latar CBT*, dan *Profil Admin*) menjadi kartu akordeon *collapsible* dengan tombol **Buka Semua / Tutup Semua** serta tombol **Simpan Tema & White Label** yang selalu mudah dijangkau di bagian bawah.

---

## [v1.5.0] - [2026-12-26] — Mode Universal SD, SMP, SMA/SMK & Kuliah (Mahasiswa)

### Fitur Baru
- **Normalisasi Kelas & Jenjang Universal (`src/lib/gradeLevels.ts`)**:
  - Mendukung penuh jenjang **SD/MI (`Kelas I`–`VI`, `Tryout SD`)**, **SMP/MTs (`Kelas VII`–`IX`)**, **SMA/SMK/MA (`Kelas X`–`XII`)**, **Kuliah / Mahasiswa (`Mahasiswa / Kuliah`)**, serta kelas/prodi custom (`Umum / Lainnya`) pada backend (`server.ts`, `scoringEngine.ts`) maupun portal siswa (`StudentPortal.tsx`).
- **Pengaturan Peserta & Kelas Fleksibel (`AdminAcademicSetup.tsx`)**:
  - Menambahkan tombol **Preset Cepat Jenjang** (`SD (6-A)`, `Tryout SD`, `SMP (VII-A)`, `SMA/SMK (X-A)`, `Kuliah (MHS-S1)`) saat menambah peserta, serta input kelas/prodi bebas dengan `datalist` saran kelas terdaftar.
  - Memperbarui dropdown jenjang di manajemen kelas, bank soal (`TeacherQuestionBank.tsx`), dan penjadwalan ujian (`AdminCrossGradeOrchestrator.tsx`) dengan pengelompokan **SD/MI, SMP/MTs, SMA/SMK/MA, dan Kuliah/Umum**.
- **Distribusi & Konfigurasi Exam Browser Kiosk (Opsi 1 — Ringan di VPS)**:
  - Menambahkan menu Admin **Exam Browser & Kiosk** (`AdminExamBrowserCenter.tsx`), API konfigurasi `/api/exambrowser/config` & `/api/exambrowser/config.niskala`, QR Code koneksi instan, serta template starter prebuilt di folder `exam-browser/` (Electron Desktop & Android Kotlin `MainActivity.kt` dengan `FLAG_SECURE` + Lock Task).

---

## [v1.1.0] - [2026-12-26] — Sidebar Collapsible & Minimize Ikon + Pemisahan Menu Papan Peringkat + Laporan Kehadiran

### Fitur Baru
- **Pemisahan Menu Papan Peringkat**: Memisahkan menu **Papan Peringkat** (`LeaderboardPage.tsx`) dari grup *Pelaksanaan Ujian* menjadi grup menu mandiri di sidebar (`App.tsx`).
- **Sidebar Collapsible & Mode Ikon Minimalis**:
  - Setiap grup menu di panel kiri kini dapat di-*collapse/expand* (`ChevronDown`/`ChevronRight`).
  - Menambahkan tombol **Minimize Sidebar ke Ikon** (`w-[72px]`) pada panel kiri sehingga panel utama kanan menjadi jauh lebih lega (hingga `1720px`).
- **Laporan Siswa Mengerjakan vs Tidak Mengerjakan**:
  - Menambahkan tab **Mengerjakan vs Tidak** di **4. Nilai & Koreksi** (`TeacherAnalyticsAndGrading.tsx`), sheet **`Kehadiran & Pengerjaan`** di ekspor Excel, serta tabel **`Peserta Tidak / Belum Mengerjakan`** di ekspor PDF (`exportReports.ts`).

---

## [v1.0.0] - [2026-12-26] — Rilis Awal Resmi (Baseline v1.0)

Menetapkan rilis stabil perdana **Niskala CBT v1.0.0** sebagai versi dasar resmi untuk pengembangan dan pembaruan selanjutnya, mencakup:
- **Rollback Update GitHub (Khusus VPS)**:
  - Menyimpan commit sebelumnya (`last_update_previous_commit`) saat menjalankan **Update dari GitHub**, serta menampilkan daftar 10 commit terakhir di **Backup, Audit & Reset DB** (`AdminBackupAuditCenter.tsx`).
  - Menambahkan tombol **Rollback Versi** (`POST /api/admin/system/update-rollback`) untuk mengembalikan kode aplikasi ke commit/versi sebelumnya, membangun ulang (`npm run build`), dan merestart layanan VPS secara aman.
- **Dukungan Akun & Jadwal Tryout SD**:
  - Memperbarui normalisasi kelas pada `server.ts`, `AdminAcademicSetup.tsx`, `AdminCrossGradeOrchestrator.tsx`, dan `StudentPortal.tsx` agar kelas `SD-TRYOUT`, `VI-*`, atau `6-*` otomatis dikenali sebagai jenjang **`Tryout SD`**.
  - Menambahkan tombol preset cepat **Pakai Preset Tryout SD** pada modal tambah peserta serta filter jenjang **Tryout SD** di Setup Akademik & Penjadwalan Ujian.
- **Leaderboard Tryout (Opsional & Halaman Khusus)**:
  - Menambahkan kolom `exams.show_leaderboard` (default `0` / disembunyikan) dan opsi **Tampilkan Leaderboard Tryout ke Peserta (Opsional)** saat membuat jadwal ujian maupun di toolbar **Analitik & Penilaian** (`TeacherAnalyticsAndGrading.tsx`).
  - Menambahkan halaman khusus **Leaderboard Tryout** (`LeaderboardPage.tsx`) di sidebar Admin/Guru serta rute publik **`/leaderboard`** (auto-refresh 10 detik, podium Top 3, pencarian peserta) yang dapat **diaktifkan / dinonaktifkan oleh Admin** (`POST /api/admin/leaderboard-page` & sakelar di `AdminBrandingSettings.tsx`).
  - Menambahkan endpoint `GET /api/exams/:examId/leaderboard` & `GET /api/leaderboard/public` serta tombol **Leaderboard** di Portal Siswa (`StudentPortal.tsx`, hanya muncul jika diaktifkan panitia).

---

## [2026-12-26] — Geofencing Area Sekolah (Opsional) & Pemantauan Live Lebih Lebar/Detil

### Fitur Baru
- **Pembatasan Area Sekolah / Geofence (Opsional)**:
  - Menambahkan pengaturan **Geofence / Radius Sekolah** di **Identitas & White Label** (`AdminBrandingSettings.tsx`): sakelar aktif/nonaktif, input titik koordinat sekolah + tombol **Ambil Lokasi Saya Saat Ini**, radius maksimal (meter), serta **Whitelist IP Publik / Prefix LAN Sekolah** agar PC lab tanpa GPS tetap dapat mengakses.
  - Saat diaktifkan, siswa di luar radius (atau tanpa izin GPS & di luar whitelist IP) ditolak pada `POST /api/auth/login` dan `POST /api/sessions/start`, sementara admin & guru tetap bebas mengakses.
- **Pemantauan Live Lebih Lebar, Paginasi & Detil Lokasi/Perangkat**:
  - Melebarkan area kerja **Pemantauan Live** (`max-w-[1720px]`), menambahkan tombol buka/tutup **Log Insiden**, dan menambahkan **paginasi (`25 / 50 / 100` per halaman)** untuk kelancaran ujian serentak berskala besar.
  - Menampilkan kolom **Perangkat, Browser & Lokasi** (`deviceInfo`, IP klien, titik koordinat `lat, lng`, jarak dari sekolah, dan tautan langsung **Google Maps ↗**).

---

## [2026-12-23] — Optimasi VPS, Self-Update GitHub, Export Gambar Word & Info Perangkat

### Fitur Baru
- **Efisiensi Tampilan Pemantauan Live**:
  - Menyederhanakan toolbar **3. Pemantauan Live** (`AdminCloudMonitor.tsx`): menghapus bar KPI duplikat menjadi 1 strip KPI interaktif (klik langsung memfilter status), mengelompokkan pengaturan Kamera/Token/Auto-Unlock/Tambah Waktu Ruang ke panel **Pengaturan** yang ringkas, serta menampilkan bar buka-kunci massal secara kontekstual hanya saat ada peserta terkunci.
- **Update Mandiri via GitHub (Khusus VPS)**:
  - Menambahkan tombol **Cek Pembaruan** & **Update dari GitHub** pada menu **Backup, Audit & Reset DB** (`GET /api/admin/system/update-status` & `POST /api/admin/system/update-apply`).
  - Mendukung `-c safe.directory`, inisialisasi otomatis `.git` pada instalasi dari arsip ZIP, `npm install`, `npm run build`, dan restart otomatis server tanpa menimpa `.env` maupun database SQLite.
- **Deteksi Perangkat & Browser Peserta**:
  - Mendeteksi OS/perangkat (`Android`, `iPhone (iOS)`, `iPad (iPadOS)`, `Windows`, `macOS`, `Chromebook`, `Linux`) serta browser (`Chrome`, `Brave`, `Edge`, `Safari`, `Firefox`, `Opera`, `Samsung Internet`, `MiuiBrowser`) saat peserta memulai ujian.
  - Menampilkan keterangan perangkat & browser peserta secara langsung pada kartu peserta di **3. Pemantauan Live**.
- **Export Soal ke Word (`.docx`) Beserta Gambar Lengkap**:
  - Memperbaiki ekspor Word di `wordQuestionCodec.ts` agar gambar berformat **SVG** (termasuk ilustrasi hasil AI Generator) dikonversi otomatis ke PNG via `<canvas>` dan ikut tersemat bersama gambar PNG/JPEG/WebP ke dalam dokumen `.docx`.
- **Dokumentasi Upload & Update VPS via SSH**:
  - Menambahkan panduan langkah demi langkah di `doc/UPLOAD_VPS_SSH.md`.

### Optimasi Kinerja VPS
- **Code-Splitting Aman (`React.lazy` + `lazyWithRetry` + `ChunkErrorBoundary`)**: Memisahkan seluruh modul Admin & Guru ke chunk terpisah sehingga bundle awal siswa turun ~960 KB (dari ~2,76 MB menjadi ~1,80 MB), sementara jalur login & ruang ujian siswa tetap instan dan seluruh chunk otomatis di-*precache* oleh PWA Workbox (`91` entri) dengan *auto-reload guard* bila ada pembaruan versi server.
- Menambahkan kompresi **gzip** bawaan (`node:zlib`) untuk respons JSON API ≥ 1 KB di `server.ts`.
- Menambahkan header cache *immutable* 30 hari untuk aset statis `/assets/` serta `no-cache` untuk `index.html` & `sw.js`, dan `keepAliveTimeout` 65 detik untuk koneksi Nginx yang lebih ringan.

---

## [2026-12-21] — AI Generator Non-SVG, Batas 10 Soal, Hide Footer & Perbaikan Tampilan Mobile

### Fitur Baru & Peningkatan AI
- **Batas Maksimal 10 Soal & Auto-Batching AI**:
  - Membatasi generate soal AI maksimal **10 soal** per proses dengan pemecahan otomatis (*auto-batching* per 5 soal), `max_tokens: 8192`, dan ekstraktor JSON aman (`extractJsonArraySafe`) untuk mencegah error terpotong pada VPS.
- **Format Gambar AI Non-SVG (PNG) & Pilihan Model Gambar**:
  - Menambahkan pilihan format **Non-SVG (PNG AI)** dan **SVG Edukatif** (dengan fallback otomatis ke SVG bila provider hanya mendukung teks), serta pilihan model gambar (**Otomatis**, **2D Datar**, **3D Isometrik**, **Karikatur**, **Infografis**, **Sketsa**).
- **Toggle White-Label Footer (`created by zakidigital.web.id`)**:
  - Menambahkan sakelar di **Identitas & White Label** untuk menampilkan atau menyembunyikan teks `created by zakidigital.web.id` pada footer halaman login.
- **Label Switch Fitur Uji Coba**:
  - Memperjelas sakelar **Fitur Uji Coba** pada bar atas Admin untuk mengaktifkan/menonaktifkan tombol uji coba & akun demo di halaman depan.

### Perbaikan Bug
- **Tampilan Keterangan Gambar Halaman Login di Mobile**: Memperbaiki layout kartu showcase kanan di `LoginPortal.tsx` agar teks headline & subheadline tidak terpotong pada layar ponsel.

---

## [2026-12-14] — Hak Akses Guru 2 Mapel, Dashboard Profil & Isolasi Kepemilikan Soal

### Fitur Baru
- **Dashboard & Profil Guru**:
  - Menambahkan halaman awal khusus guru (`TeacherProfileDashboard`) berisi ringkasan profil, mapel yang diampu, statistik ujian, pintasan cepat, serta form ubah identitas (`PATCH /api/auth/profile`) dan ubah kata sandi (`POST /api/auth/change-password`).
- **Maksimal 2 Mata Pelajaran per Guru**:
  - Mendukung penetapan hingga **2 mata pelajaran** untuk setiap akun guru beserta isolasi akses bank soal, jadwal ujian, dan analitik sesuai mapel yang diampu.

### Keamanan & Hak Akses
- **Cetak Kartu QR & Berita Acara Khusus Admin**: Membatasi menu dan endpoint `/api/admin/minutes-archive` hanya untuk `admin`.
- **Isolasi Edit, Arsip, Pulihkan & Hapus Soal**: Membatasi aksi edit, tambah, arsip, pulihkan (*restore*), dan hapus bank soal/butir soal/ujian hanya untuk pembuatnya masing-masing atau `admin`.
