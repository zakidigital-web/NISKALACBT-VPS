# Panduan Lengkap Deploy Testing Niskala CBT ke Vercel + Turso (libSQL)

Dokumentasi ini menjelaskan langkah demi langkah cara menjalankan **Niskala CBT SMP (Edisi Vercel)** secara gratis/testing di **Vercel Serverless** menggunakan database persisten **Turso (libSQL)** dari repository `https://github.com/zakidigital-web/NISKALACBT.git`.

> **Catatan Penggunaan:** Edisi Vercel ditujukan untuk **testing, demo, dan staging online**. Untuk pelaksanaan ujian resmi sekolah (ratusan–ribuan peserta serentak dengan WebSocket real-time & kamera), gunakan edisi VPS (`https://github.com/zakidigital-web/NISKALACBT-VPS.git`) dan ikuti [DEPLOY_VPS.md](DEPLOY_VPS.md).

---

## 1. Perbedaan Arsitektur Vercel vs VPS

| Komponen | Edisi Vercel (`NISKALACBT`) | Edisi VPS (`NISKALACBT-VPS`) |
| :--- | :--- | :--- |
| **Database** | **Turso (`@libsql/client`)** via `TURSO_DATABASE_URL` | **SQLite lokal (`better-sqlite3` WAL)** |
| **Entrypoint Server** | `api/index.ts` (Serverless Function) + `vercel.json` | `server.ts` (Node.js single process, HTTP `:3000` / HTTPS `:3443`) |
| **Pemantauan Realtime** | **HTTP Polling** berkala (tanpa WebSocket `/ws`) | **WebSocket `/ws`** + *auto-unlock scheduler* |
| **Batas Eksekusi** | Vercel Hobby: maks. payload **4,5 MB**, timeout **10 detik** | Bebas (tergantung RAM/CPU VPS) |

---

## 2. Langkah 1 — Buat Database Gratis di Turso

1. Buka [https://turso.tech](https://turso.tech) dan login (bisa menggunakan akun GitHub).
2. Buat database baru (pilih region terdekat seperti **Singapore (`sin`)** atau **Tokyo (`nrt`)**).
3. Atau melalui **Turso CLI** di terminal:
   ```bash
   # Login ke Turso
   turso auth login

   # Buat database di region Singapura
   turso db create niskala-cbt-test --location sin

   # Ambil URL database (format: libsql://nama-db-anda.turso.io)
   turso db show niskala-cbt-test --url

   # Buat Auth Token
   turso db tokens create niskala-cbt-test
   ```
4. Simpan kedua nilai ini:
   - `TURSO_DATABASE_URL` → contoh: `libsql://niskala-cbt-test-zakidigital.aws-ap-southeast-1.turso.io`
   - `TURSO_AUTH_TOKEN` → token panjang hasil perintah di atas.

---

## 3. Langkah 2 — Siapkan `CBT_SESSION_SECRET`

Agar sesi login Admin, Guru, dan Siswa tidak ter-logout saat Vercel berpindah *serverless instance*, buat string acak minimal 32 karakter:

```bash
openssl rand -hex 32
```

---

## 4. Langkah 3 — Import & Deploy di Vercel

1. Login ke [https://vercel.com](https://vercel.com) menggunakan akun GitHub `zakidigital-web`.
2. Klik **Add New... → Project**.
3. Pilih repository **`zakidigital-web/NISKALACBT`** (branch **`main`**), lalu klik **Import**.
4. Pada bagian **Build & Output Settings** (otomatis terbaca dari `vercel.json`, pastikan sesuai):
   - **Framework Preset:** `Vite` (atau `Other`)
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
5. Buka bagian **Environment Variables**, lalu tambahkan variabel berikut (centang *Production*, *Preview*, dan *Development*):

   | Name | Value | Wajib? |
   | :--- | :--- | :---: |
   | `TURSO_DATABASE_URL` | `libsql://...turso.io` dari Turso | **Ya** |
   | `TURSO_AUTH_TOKEN` | Token dari Turso | **Ya** |
   | `CBT_SESSION_SECRET` | Hasil `openssl rand -hex 32` | **Ya** |
   | `GEMINI_API_KEY` | API Key Google Gemini (jika menguji AI Proctoring/Generator Soal) | Opsional |

6. Klik **Deploy** dan tunggu proses build selesai (~1–2 menit).

---

## 5. Langkah 4 — Verifikasi Setelah Deploy

1. Buka URL hasil deploy Vercel (contoh: `https://niskalacbt.vercel.app`).
2. Pada request `/api/*` pertama kali, `server/database.ts` otomatis membuat seluruh **18 tabel + indeks** di Turso dan akun default:
   - **Username:** `admin`
   - **Password:** `admin123`
3. Login sebagai Admin, lalu:
   - Segera ubah password admin.
   - Atur **Identitas & White Label** serta matikan **One-Click Demo** jika dipakai untuk uji coba publik.
   - Uji tambah kelas/siswa/bank soal, lalu refresh halaman untuk memastikan data tersimpan persisten di Turso.

---

## 6. Menjalankan Versi Vercel Secara Lokal

Jika ingin menguji folder `niskala-cbt-vercel` di komputer lokal sebelum push:

```bash
npm install
cp .env.example .env
# Opsional: isi TURSO_DATABASE_URL & TURSO_AUTH_TOKEN di .env (jika kosong, otomatis pakai file:niskala_cbt_smp.db)
npm run dev
```

---

## 7. Troubleshooting Vercel

| Masalah | Penyebab | Solusi |
| :--- | :--- | :--- |
| **Error 500 saat login / API** | `TURSO_DATABASE_URL` atau `TURSO_AUTH_TOKEN` belum diisi / salah di Vercel | Cek ulang **Vercel → Project Settings → Environment Variables**, lalu **Redeploy** |
| **Login selalu keluar (401 Unauthorized)** | `CBT_SESSION_SECRET` belum diset di Environment Variables | Tambahkan `CBT_SESSION_SECRET` minimal 32 karakter lalu Redeploy |
| **Gagal import Excel / backup JSON besar** | Batas payload Vercel Serverless maksimal **4,5 MB** dan timeout **10 detik** | Pecah file impor Excel per ~200–300 siswa; untuk backup besar gunakan edisi VPS |
| **Kamera / QR tidak bisa dibuka** | Browser memblokir izin kamera atau perangkat iOS | Pastikan akses lewat `https://` milik Vercel dan izinkan akses kamera di browser |
