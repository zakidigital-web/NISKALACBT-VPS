# Niskala CBT SMP

**Niskala CBT SMP** adalah platform **Computer-Based Test (CBT)** modern berbasis web dan PWA untuk jenjang sekolah (SMP/sederajat) yang dirancang untuk pelaksanaan ulangan harian, PTS/STS, PAS/SAS, hingga ujian serentak lintas jenjang (Kelas VII–IX) secara lokal (LAN/WiFi sekolah) maupun online melalui VPS.

---

## Fitur Utama

### 1. Portal Pengguna, Keamanan Akun, & White Label
- **3 Peran Terpisah:** Admin, Guru (dengan **hak akses granular per guru** seperti batas kelas/mapel, izin kelola siswa, bank soal, reset ujian, dan cetak dokumen), serta Siswa.
- **Identitas & White Label Sekolah:** Kustomisasi nama sekolah, logo, warna tema, ukuran kertas cetak default (**A4 / F4**), serta switch **One-Click Demo** (bisa dinonaktifkan total dari panel Admin sebelum ujian resmi).
- **Manajemen Password:** Siswa login menggunakan **NISN** sebagai username & password awal, dapat mengubah password mandiri, dan Admin dapat melakukan reset password siswa.

### 2. Manajemen Kelas, Siswa, Bank Soal, & Reset Progress
- **Impor Excel Massal + Progress Bar:** Impor data kelas dan siswa dari template Excel secara bertahap dengan animasi progres *real-time* dan paginasi tabel siswa.
- **Bank Soal Kaya Tipe:** Mendukung **Pilihan Ganda**, **Pilihan Ganda Kompleks**, **Benar/Salah**, **Menjodohkan**, **Esai**, serta render rumus matematika (**KaTeX**).
- **Duplikasi & Arsip Terpisah:** Paket bank soal dapat diedit, diduplikasi otomatis dengan nama berbeda, diarsipkan ke menu **Arsip**, dan dipulihkan kapan saja.
- **Reset Progress Siswa:** Admin dapat melihat, mengedit, atau menghapus progress per siswa maupun melakukan **Reset Progress Massal** berdasarkan **1 proses ujian**, **rentang tanggal tertentu**, atau **seluruh progress siswa**.

### 3. Orkestrator Ujian, Cetak Dokumen, & Leger DKN
- **Ujian Tunggal & Serentak Lintas Jenjang (VII–IX):** Pemilihan paket soal, target kelas spesifik atau seluruh jenjang, opsi token masuk atau langsung via akun, serta pengaturan awal **tampilkan nilai**, **pembahasan**, dan **kunci jawaban**.
- **Pusat Cetak & Pelaporan Terpisah:** Cetak **Kartu Login Siswa** (username & password NISN, opsi kertas A4/F4) terpisah dari dokumen **Berita Acara, Daftar Hadir, dan Leger DKN** (ekspor PDF & Excel).

### 4. Ruang Ujian Siswa, Anti-Cheat, & Proktoring Real-Time
- **Mode Wajib Fullscreen (Opsional per Ujian):** Jika diaktifkan, siswa tidak dapat mengklik/mengubah jawaban sebelum kembali masuk ke mode layar penuh (mendukung Chrome, Brave, Edge, Firefox desktop & Android; browser iOS Safari melewati penguncian ini agar tidak terkunci permanen).
- **Anti-Cheat Browser & Pelaporan Pelanggaran:** Deteksi pindah tab/aplikasi/kehilangan fokus, blokir klik kanan/print/shortcut tertentu, *watermark* identitas peserta, serta catatan pelanggaran dan total reset tampil di akun siswa maupun riwayat nilai.
- **Peringatan Jawaban Ragu-Ragu & Auto-Unlock:** Peringatan sebelum menyelesaikan ujian jika masih ada soal ragu-ragu, serta 3 mode pembukaan kunci pelanggaran: **Manual (Admin/Proktor)**, **Otomatis Custom (menit tetap)**, dan **Otomatis Bertahap** lengkap dengan *countdown timer* di layar siswa.
- **3 Mode Pengawasan Proktor:**
  1. **Kamera + AI Proctoring** (deteksi anomali dengan integrasi Gemini / analisis frame).
  2. **Kamera Pengawas (Non-AI)** dengan *live preview* ringan di dasbor pemantauan.
  3. **Tanpa Kamera (Anti-Cheat Browser)** — mode paling ringan untuk ribuan peserta serentak.
- **Keamanan & Ketahanan Jaringan:** Enkripsi payload ujian **E2EE** (`RSA-OAEP-256` + `AES-256-GCM`) dan dukungan **PWA** tahan putus koneksi sementara dengan sinkronisasi otomatis.

---

## Tech Stack

| Lapisan | Teknologi |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, `vite-plugin-pwa`, Motion, Lucide React |
| **Matematika & Grafik** | KaTeX (`katex`), Recharts (`recharts`) |
| **Dokumen, QR, & Spreadsheet** | `jspdf`, `jspdf-autotable`, SheetJS (`xlsx`), `qrcode`, `jsqr`, `jszip` |
| **Backend & Realtime** | Node.js (v22+ LTS) / Bun, Express 4, WebSocket (`ws` pada `/ws`), `tsx` (development) |
| **Database** | SQLite via `better-sqlite3` (mode `WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`, `cache_size = 32 MB`, indeks relasional) |
| **AI Proctoring (Opsional)** | `@google/genai` |

---

## Struktur Direktori Utama

```text
niskala-cbt/
├── server.ts                  # Server utama Express + WebSocket (/ws) + API + static dist/
├── server/
│   ├── database.ts            # Skema SQLite, migrasi aman, WAL tuning, & indeks
│   ├── scoringEngine.ts       # Penilaian objektif/esai, analitik soal, & mapper ujian
│   ├── cryptoEngine.ts        # Utilitas enkripsi & digest E2EE
│   ├── committeeTools.ts      # Generator dokumen panitia & pelaporan
│   └── geminiService.ts       # Integrasi opsional AI Proctoring
├── src/
│   ├── components/            # Komponen Admin, Guru, Ruang Ujian Siswa, & Portal
│   ├── lib/                   # API client, ekspor PDF/Excel, utilitas E2EE
│   └── types/                 # Definisi tipe TypeScript (cbt.ts)
├── DEPLOY_VPS.md              # Panduan lengkap deploy VPS, perbandingan hosting, & optimasi
└── package.json
```

---

## Menjalankan Secara Lokal / Jaringan WiFi Sekolah

### Prasyarat
- **Node.js v22+ LTS** (atau **Bun**)
- Build tools untuk addon native `better-sqlite3` (di Linux: `build-essential` dan `python3`)

### Langkah Instalasi & Jalankan
```bash
# 1. Instal dependensi
npm install          # atau: bun install

# 2. (Opsional) Siapkan .env
cp .env.example .env # atau buat .env berisi PORT=3000, HTTPS_PORT=3443, GEMINI_API_KEY=...

# 3. Jalankan mode development (HTTP :3000 & HTTPS :3443 untuk akses kamera di LAN)
npm run dev          # atau: bun run dev

# 4. Cek tipe & build produksi
npm run lint
npm run build
NODE_ENV=production npm start
```

> **Akses di WiFi / LAN yang sama:** Saat server berjalan, akses aplikasi melalui IP lokal komputer/laptop (mis. `http://192.168.x.x:3000` atau `https://192.168.x.x:3443` jika membutuhkan izin kamera di browser perangkat lain).

---

## Panduan & Rekomendasi Deploy

- **Deploy Produksi di VPS (Direkomendasikan untuk Ujian Resmi):** Baca [**DEPLOY_VPS.md**](DEPLOY_VPS.md) — repo: `https://github.com/zakidigital-web/NISKALACBT-VPS.git` (SQLite WAL + WebSocket `/ws` + Nginx + PM2 + HTTPS).
- **Deploy Testing di Vercel + Turso (libSQL):** Baca [**DEPLOY_VERCEL.md**](DEPLOY_VERCEL.md) — repo: `https://github.com/zakidigital-web/NISKALACBT.git` (Serverless + `@libsql/client`).
