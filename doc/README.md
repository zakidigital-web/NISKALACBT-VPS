# Dokumentasi Sistem CBT SMP (White-Label Cloud & Offline-First)

Selamat datang di direktori dokumentasi resmi aplikasi **Computer Based Test (CBT) SMP** berbasis web (PWA). Aplikasi ini dirancang khusus untuk mendukung pelaksanaan ujian sekolah tingkat SMP (Kelas VII, VIII, dan IX) secara aman, terstruktur, fleksibel (*white-label*), dan tahan terhadap gangguan koneksi internet.

---

## Daftar Dokumen

| Dokumen | Target Pembaca | Isi Utama |
| :--- | :--- | :--- |
| **[TECH_STACK.md](./TECH_STACK.md)** | Developer, Arsitek Sistem, Tim IT Sekolah | Daftar lengkap teknologi, versi dependensi, arsitektur frontend/backend, keamanan E2EE, PWA offline, dan integrasi AI. |
| **[DOKUMENTASI_TEKNIS.md](./DOKUMENTASI_TEKNIS.md)** | Backend/Frontend Engineer, DevOps, Administrator Server | Struktur folder, skema database SQLite (17 tabel), referensi endpoint REST API, event WebSocket, alur kriptografi, dan variabel lingkungan. |
| **[USER_GUIDE.md](./USER_GUIDE.md)** | Panitia Ujian (Admin), Guru Mapel, Proktor Ruang, dan Siswa | Panduan operasional lengkap langkah-demi-langkah mulai dari persiapan sekolah, pembuatan soal, pelaksanaan ujian, remedial/susulan, hingga cetak leger DKN dan backup data. |

---

## Ringkasan Kapabilitas Utama

1. **Alur Kerja CBT Terstruktur**: Bank Soal (5 tipe soal + rumus LaTeX) $\rightarrow$ Manajemen & Jadwal Ujian $\rightarrow$ Pemantauan Live & Proktor Ruang $\rightarrow$ Koreksi, Analitik & Leger DKN.
2. **Pemisahan Kelas Akademik & Ruang Ujian**: Penetapan ruang ujian per siswa saat impor Excel memungkinkan cetak **Kartu Peserta QR** dan **Berita Acara** per ruang ujian tanpa bergantung pada pembagian kelas/rombel.
3. **White-Label Identitas Sekolah**: Kustomisasi nama aplikasi, nama sekolah, NPSN, kop surat, logo, gambar halaman login, warna tema, dan profil akun administrator.
4. **Operasional Panitia & Proktor Ruang**:
   - **Tambah Waktu Live** (per siswa maupun massal per ruang ujian) tersinkron langsung ke timer siswa via WebSocket.
   - **Ujian Susulan & Remedial Otomatis** dengan kebijakan skor remedial (*Nilai Terbaik*, *Maksimal KKM*, atau *Nilai Terakhir*) dan pengarsipan riwayat percobaan.
   - **Leger Nilai Gabungan (DKN)** lintas mata pelajaran lengkap dengan peringkat otomatis, ekspor Excel e-Rapor, dan PDF kop sekolah.
   - **Pembahasan Siswa Terkontrol** (buka/tutup pembahasan dan kunci jawaban per ujian oleh panitia/guru).
   - **Backup/Restore Data Sekolah** terverifikasi checksum SHA-256 dengan titik pengaman otomatis pra-restore, serta **Audit Log Panitia** yang dapat diekspor ke Excel.
5. **Keamanan & Ketahanan Jaringan**: Enkripsi lembar jawaban *End-to-End* (RSA-OAEP-256 + AES-256-GCM), antrean kirim otomatis (*IndexedDB Outbox*) saat internet terputus, anti-cheat browser, dan opsi pengawasan kamera/AI proctoring.

---

## Menjalankan Proyek Secara Lokal

### Prasyarat
- **Node.js** versi 20 atau lebih baru
- **npm** versi 10 atau lebih baru

### Langkah Cepat
```bash
# 1. Pasang dependensi
npm install

# 2. Salin konfigurasi environment dan isi API key bila menggunakan fitur AI
cp .env.example .env

# 3. Jalankan server pengembangan (Express + Vite + WebSocket di port 3000)
npm run dev

# 4. Validasi tipe TypeScript dan bangun bundle produksi
npm run lint
npm run build
```

Aplikasi akan berjalan di `http://localhost:3000`. Database SQLite (`cbt-smp.db`) dan data demo awal akan diinisialisasi otomatis saat pertama kali server dijalankan.
