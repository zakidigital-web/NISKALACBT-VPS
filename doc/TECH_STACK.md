# Tech Stack & Arsitektur Sistem

Dokumen ini merinci seluruh teknologi, pustaka (*libraries*), protokol komunikasi, dan keputusan arsitektur yang digunakan pada aplikasi CBT SMP.

---

## 1. Gambaran Arsitektur Umum

Aplikasi menggunakan arsitektur **Unified Full-Stack TypeScript Monorepo** yang dijalankan dari satu *entry point* server (`server.ts`):
- Pada mode pengembangan (`npm run dev`), Express memuat `vite.middlewares` sehingga Frontend (React SPA), REST API (`/api/*`), dan WebSocket (`/ws`) berjalan serentak pada satu origin di **port 3000**.
- Pada mode produksi (`npm run build` + `npm start`), Express menyajikan hasil kompilasi statis Vite dari folder `dist/` sekaligus melayani REST API dan WebSocket.
- Seluruh penyimpanan data persisten dikelola secara lokal dan atomik menggunakan **SQLite (WAL Mode)** melalui `better-sqlite3`, sementara ketahanan offline di sisi peramban siswa menggunakan **PWA Service Worker** dan **IndexedDB**.

```text
+-------------------------------------------------------------------+
|                      BROWSER / PWA CLIENT                         |
|  React 19 + TypeScript + Tailwind CSS v4 + KaTeX + WebCrypto API  |
|  Offline Cache (Workbox PWA) + Encrypted Outbox (IndexedDB)       |
+-------------------------------+-----------------------------------+
                                | HTTPS (REST /api/*) & WSS (/ws)
                                v
+-------------------------------------------------------------------+
|                   NODE.JS + EXPRESS SERVER                        |
|  - Auth & RBAC Middleware (HMAC-SHA256 Token + Scrypt Hash)       |
|  - E2EE Decryption Engine (RSA-OAEP-256 + AES-256-GCM)            |
|  - Scoring & Remedial Policy Engine + Leger DKN Aggregator        |
|  - Real-Time WebSocket Hub (Live Monitor, Extra Time, Proctor)    |
|  - Multi-AI Service Router (@google/genai & OpenAI-compatible)    |
|  - Atomic Backup/Restore Engine (SHA-256) & Audit Logger          |
+-------------------------------+-----------------------------------+
                                | Synchronous ACID Transactions
                                v
+-------------------------------------------------------------------+
|                   SQLITE DATABASE (WAL MODE)                      |
|               cbt-smp.db (17 Tabel Relasional)                    |
+-------------------------------------------------------------------+
```

---

## 2. Stack Frontend

| Teknologi | Versi (`package.json`) | Peran & Kegunaan |
| :--- | :--- | :--- |
| **React** & **React DOM** | `^19.0.1` | Pustaka UI berbasis komponen fungsional dan hooks. |
| **TypeScript** | `^7.0.2` | Pengetikan statis end-to-end antara kontrak API backend (`server/`) dan UI (`src/`). |
| **Vite** | `^8.3.0` | Bundler modern dan dev server berkecepatan tinggi. |
| **Tailwind CSS** (`@tailwindcss/vite`) | `^4.3.3` | Styling utility-first dengan sistem desain institusional (*Plus Jakarta Sans*, *Public Sans*, *JetBrains Mono* / `tabular-nums`). |
| **Lucide React** | `^0.546.0` | Paket ikon UI vektor yang konsisten dan ringan. |
| **Motion** | `^12.23.24` | Transisi antarmuka halus untuk modal dan elemen interaktif. |
| **Recharts** | `^3.11.3` | Visualisasi grafik distribusi nilai dan analitik hasil ujian guru/admin. |
| **KaTeX** | `^0.19.1` | Rendering rumus matematika, fisika, dan kimia berformat LaTeX (`$...$` dan `$$...$$`) pada soal maupun pembahasan siswa. |
| **Vite Plugin PWA** | `^2.0.0` | Menghasilkan Web App Manifest dan Service Worker agar aplikasi dapat diinstal (*installable*) serta tahan gangguan koneksi. |

---

## 3. Stack Backend & Real-Time

| Teknologi | Versi (`package.json`) | Peran & Kegunaan |
| :--- | :--- | :--- |
| **Node.js** + **tsx** | `tsx ^4.21.0` | Runtime JavaScript/TypeScript server-side tanpa langkah kompilasi tambahan saat development. |
| **Express** | `^4.21.2` | Framework HTTP untuk REST API, manajemen middleware autentikasi, RBAC, dan penyajian SPA. |
| **ws** | `^8.23.2` | Server WebSocket native (`/ws`) untuk komunikasi dua arah: pemantauan status sesi live, pengiriman perintah proktor (*unlock/lock/warn/force-submit*), sinkronisasi **Tambah Waktu (Extra Time)** ke timer siswa, dan notifikasi nilai. |
| **better-sqlite3** | `^13.2.0` | Driver SQLite sinkron berkinerja tinggi dengan dukungan *WAL mode*, *foreign keys*, dan transaksi atomik untuk scoring serta backup/restore database. |
| **dotenv** | `^17.2.3` | Pemuatan variabel lingkungan dari file `.env` secara aman di sisi server. |

---

## 4. Pengolahan Dokumen, QR Code & Ekspor Laporan

| Teknologi | Versi (`package.json`) | Peran & Kegunaan |
| :--- | :--- | :--- |
| **SheetJS (`xlsx`)** | `^0.18.5` | Impor data siswa (termasuk ruang ujian terpisah dari kelas), impor soal 5 tipe, ekspor hasil ujian, ekspor **Leger Nilai Gabungan (DKN)** siap e-Rapor, dan ekspor **Audit Log Panitia**. |
| **jsPDF** & **jsPDF-AutoTable** | `^4.2.1` / `^5.0.9` | Pembuatan dokumen PDF resmi ber-kop sekolah (*white-label*): Kartu Peserta QR, Daftar Hadir & Berita Acara per ruang ujian, Laporan Analitik Ujian, dan **Leger DKN Landscape A4**. |
| **QRCode (`qrcode`)** | `^1.5.4` | Generasi kode QR login cepat untuk setiap kartu peserta ujian siswa. |
| **JSZip** | `^3.10.2` | Parsing dan generasi dokumen Microsoft Word (`.docx`) untuk impor/ekspor soal beserta gambar tertanam (`src/lib/wordQuestionCodec.ts`). |

---

## 5. Keamanan, Kriptografi & Ketahanan Offline

- **Web Crypto API (Browser) + `node:crypto` (Server)**:
  - **Enkripsi Lembar Jawaban E2EE**: Jawaban siswa dienkripsi di browser menggunakan kunci sesi **AES-256-GCM** acak, lalu kunci sesi tersebut dibungkus menggunakan kunci publik server **RSA-OAEP-256**. Server mendekripsi amplop secara aman dan memverifikasi sidik integritas **SHA-256**.
  - **Hashing Kata Sandi**: Menggunakan `crypto.scryptSync` dengan salt acak per pengguna dan perbandingan `crypto.timingSafeEqual`.
  - **Token Sesi Autentikasi**: Token bertanda tangan **HMAC-SHA256** dengan masa berlaku dan verifikasi sisi server pada setiap request API maupun handshake WebSocket.
  - **Integritas Backup/Restore**: Setiap arsip cadangan JSON disertai hash **SHA-256** yang diverifikasi dengan `timingSafeEqual` sebelum transaksi pemulihan dijalankan.
- **IndexedDB (`src/lib/offlineStore.ts`)**:
  - Menyimpan cache soal terenkripsi dan **Outbox Antrean Pengumpulan Offline**. Bila koneksi internet terputus saat siswa menekan tombol selesai, amplop E2EE tetap tersimpan lokal dan otomatis dikirim ke server segera setelah koneksi pulih.

---

## 6. Integrasi AI (Opsional & Multi-Provider)

| Teknologi | Versi (`package.json`) | Peran & Kegunaan |
| :--- | :--- | :--- |
| **`@google/genai`** | `^3.7.0` | SDK resmi Google Gemini API untuk pembuatan soal otomatis, rekomendasi penilaian esai berbasis rubrik, dan analisis frame kamera AI Proctoring (opsional). |
| **Multi-AI Router (`server/geminiService.ts`)** | Internal | Mendukung perutean tugas AI ke beberapa provider (Gemini, OpenAI, Anthropic, Groq, DeepSeek, OpenRouter, atau Custom OpenAI-compatible endpoint) secara aman di sisi server tanpa pernah mengekspos API key ke browser. |
