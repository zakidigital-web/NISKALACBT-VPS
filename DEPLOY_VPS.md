# Panduan Deploy & Rekomendasi Infrastruktur Niskala CBT SMP

Dokumentasi ini membahas pilihan infrastruktur deploy yang kompatibel, rekomendasi spesifikasi VPS (termasuk paket lokal seperti VPSIndonesia), instalasi produksi di **Ubuntu 24.04 LTS**, konfigurasi **Nginx + WebSocket + HTTPS (Let's Encrypt)**, manajemen proses **PM2**, serta prosedur backup dan optimasi database.

---

## 1. Ringkasan Arsitektur & Syarat Wajib Lingkungan Server

- **Frontend:** React 19 + Vite 8 + Tailwind CSS v4 + PWA (`dist/` setelah `npm run build` / `bun run build`).
- **Backend:** Node.js + Express 4 + WebSocket Server (`ws` pada `/ws`) di `server.ts`.
- **Database:** SQLite lokal (`niskala_cbt_smp.db`) via `better-sqlite3` dalam mode `WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`, `cache_size = 32 MB`, dan indeks relasional (`server/database.ts`).
- **Keamanan & Enkripsi:** Enkripsi payload ujian E2EE (`RSA-OAEP-256` + `AES-256-GCM`), autentikasi sesi, Mode Wajib Fullscreen, serta anti-cheat dengan 3 mode *auto-unlock* (`manual`, `custom`, `progressive`).

> **Syarat Kritis Arsitektur:**
> 1. Database SQLite membutuhkan **disk lokal read-write persisten** (NVMe SSD sangat disarankan).
> 2. Pemantauan proktor *real-time* memakai **WebSocket persisten (`/ws`)** dan penjadwal *auto-unlock* di memori proses server.
> 3. Server wajib berjalan sebagai **1 proses Node.js tunggal** (`fork` mode, **jangan** mode *cluster* multi-worker) agar tidak terjadi bentrok kunci tulis SQLite (`SQLITE_BUSY`).

---

## 2. Perbandingan Pilihan Hosting & Rekomendasi Deploy

| Platform / Lingkungan | Status | Penjelasan Teknis & Rekomendasi |
| :--- | :---: | :--- |
| **Cloud VPS KVM (Ubuntu/Debian + NVMe)** | **Direkomendasikan Utama** | Penuh kontrol root, mendukung proses Node.js tunggal persisten, WebSocket `/ws`, kompilasi `better-sqlite3`, dan IOPS NVMe tinggi. |
| **Server Lokal Sekolah / Laptop via LAN** | **Cocok untuk Ujian di Sekolah** | Tanpa biaya sewa VPS. Ideal memakai koneksi kabel LAN ke router sekolah + listrik/UPS stabil. Untuk akses internet luar, perlu **Cloudflare Tunnel (`cloudflared`)** atau port forwarding. |
| **Cloud Hosting Developer (cPanel + Node.js Selector)** | **Terbatas (Uji Coba / Skala Kecil)** | Bisa jalan hanya jika mendukung Node.js 20+, kompilasi native `better-sqlite3`, dan WebSocket. Rawan limit CloudLinux LVE (CPU/RAM/Entry Processes) saat ujian serentak. |
| **Shared Hosting Standar (PHP/cPanel biasa)** | **Tidak Bisa** | Tidak mendukung runtime server Node.js persisten maupun WebSocket `/ws`. |
| **Serverless (Vercel Free/Pro, Netlify)** | **Tidak Bisa** | Filesystem *stateless/ephemeral* (data SQLite hilang) dan tidak mendukung server WebSocket persisten. |

---

## 3. Rekomendasi Spesifikasi VPS (Termasuk Skala 2 Core / 4 GB RAM)

| Skenario Penggunaan | vCPU | RAM | Storage | Catatan Mode Proktoring |
| :--- | :---: | :---: | :---: | :--- |
| **Skala Kecil–Menengah** (<500–1.000 peserta serentak) | **2 vCPU** | **4 GB** | **50 GB NVMe SSD** | Sangat cukup untuk **Tanpa Kamera (Anti-Cheat Browser)** atau **Kamera Pengawas Non-AI** dengan interval snapshot ringan. |
| **Rekomendasi Utama** (10.000 terdaftar / 1.000–3.000 serentak) | **4 vCPU** | **8 GB** | **80–100 GB NVMe SSD** | Stabil untuk ujian serentak lintas jenjang + *live monitoring* aktif + ekspor laporan massal. |
| **Ujian Serentak Penuh** (>3.000–5.000 online + kamera) | **8 vCPU** | **16 GB** | **160 GB NVMe SSD** | Untuk trafik tinggi bersamaan dan unggah snapshot kamera aktif. |

### Catatan Paket Lokal (mis. VPSIndonesia) & Panel Kontrol
- **Pilihan Paket:** Pilih paket **Cloud VPS KVM dengan storage NVMe SSD** (datacenter Jakarta/Indonesia agar latensi ke siswa rendah). Paket **VPS Starter** (<2 GB RAM) hanya cocok untuk uji coba/skala sangat kecil (<150 peserta tanpa kamera); untuk ujian sekolah nyata, mulai dari **2 vCPU / 4 GB RAM / 50 GB NVMe**.
- **Rekomendasi Panel Kontrol:**
  - **Tanpa Panel (Nginx + PM2 + Certbot):** Paling ringan, hemat RAM (~150 MB OS overhead), dan paling stabil untuk Node.js + SQLite.
  - **Jika butuh Panel GUI:** Gunakan panel ringan gratis seperti **aaPanel** atau **Coolify/Dokploy** (hindari **cPanel/WHM** karena lisensi mahal dan memakan 1,5–2 GB RAM hanya untuk panel).

---

## 4. Persiapan Awal Server VPS (Ubuntu 24.04 LTS)

Login ke VPS melalui SSH:
```bash
ssh root@IP_VPS_ANDA
```

Perbarui sistem dan instal dependensi sistem (`build-essential` dan `python3` wajib ada untuk kompilasi modul native `better-sqlite3`):
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git build-essential python3 nginx ufw openssl
```

### Instal Node.js 22 LTS
Gunakan **Node.js v22 LTS** (v22.18+) agar `node server.ts` dapat langsung mengeksekusi TypeScript (`package.json` memakai `"start": "node server.ts"`):
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

### Instal PM2 (Process Manager)
```bash
sudo npm install -g pm2
```

### Naikkan Batas File Descriptor (untuk Ribuan Koneksi WebSocket)
```bash
ulimit -n 65535
```
Agar permanen di `/etc/security/limits.conf`:
```text
* soft nofile 65535
* hard nofile 65535
```

---

## 5. Upload Aplikasi, Konfigurasi `.env`, dan Build Production

Siapkan direktori aplikasi di `/var/www/niskala-cbt`:
```bash
sudo mkdir -p /var/www/niskala-cbt
sudo chown -R $USER:$USER /var/www/niskala-cbt
cd /var/www/niskala-cbt
```

Upload proyek ke `/var/www/niskala-cbt` langsung dengan `git clone` dari repository VPS (atau `rsync` dari komputer lokal):
```bash
# Cara 1 (Direkomendasikan): Clone dari GitHub versi VPS
git clone https://github.com/zakidigital-web/NISKALACBT-VPS.git /var/www/niskala-cbt
cd /var/www/niskala-cbt

# Cara 2: Via rsync dari komputer lokal (jangan ikutkan node_modules dan database lokal jika ingin DB baru):
rsync -avz --exclude 'node_modules' --exclude 'dist' --exclude '*.db*' --exclude 'data/' \
  /path/ke/niskala-cbt-vps/ user@IP_VPS_ANDA:/var/www/niskala-cbt/
```

Instal dependensi, buat `.env`, cek tipe TypeScript, dan build frontend:
```bash
cd /var/www/niskala-cbt
npm install

cat > .env << 'EOF'
NODE_ENV=production
PORT=3000
HTTPS_PORT=3443
# Opsional jika mengaktifkan AI Proctoring Gemini:
# GEMINI_API_KEY=ISI_API_KEY_ANDA
EOF

npm run lint
npm run build
```

> **Penjelasan Mode Produksi:** Saat `NODE_ENV=production`, `server.ts` melayani file statis `dist/` (React + PWA), seluruh endpoint `/api/*`, dan WebSocket `/ws` pada port `3000`.

---

## 6. Menjalankan Server dengan PM2 (Single Process)

Jalankan aplikasi sebagai **1 proses tunggal** (`fork` mode):
```bash
cd /var/www/niskala-cbt
NODE_ENV=production pm2 start server.ts --name niskala-cbt --interpreter node --max-memory-restart 1500M
pm2 save
pm2 startup
```

Salin dan jalankan perintah `sudo env PATH=...` yang ditampilkan oleh `pm2 startup` agar server otomatis menyala setelah VPS reboot.

Perintah pemantauan PM2:
```bash
pm2 status
pm2 logs niskala-cbt --lines 50
pm2 restart niskala-cbt
```

---

## 7. Konfigurasi Nginx Reverse Proxy, WebSocket, & Gzip

Buat konfigurasi `/etc/nginx/sites-available/niskala-cbt`:
```nginx
server {
    listen 80;
    server_name cbt.sekolahanda.sch.id;

    # Izinkan unggah backup JSON, Excel soal/siswa, dan snapshot kamera hingga 30 MB
    client_max_body_size 30M;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types
        text/plain
        text/css
        application/json
        application/javascript
        text/xml
        application/xml
        image/svg+xml;

    # Proxy WebSocket Real-Time (/ws)
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400;
        proxy_send_timeout 86400;
    }

    # Proxy HTTP Aplikasi & API
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Aktifkan konfigurasi:
```bash
sudo ln -s /etc/nginx/sites-available/niskala-cbt /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

---

## 8. Firewall (`ufw`) & Sertifikat SSL HTTPS (Let's Encrypt)

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

Aktifkan HTTPS dengan Certbot (wajib agar kamera live, QR scanner, dan Service Worker PWA berjalan penuh di Chrome/Brave/Safari/Edge):
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d cbt.sekolahanda.sch.id
sudo certbot renew --dry-run
```

---

## 9. Checklist Kesiapan Sebelum Ujian Resmi

1. **Ubah Password Admin Default:** Login pertama kali (`admin` / `admin123`), lalu segera ganti password admin.
2. **Matikan One-Click Demo:** Nonaktifkan switch **One-Click Demo** di header Admin / **Identitas & White Label** agar tombol uji coba tersembunyi dan endpoint demo diblokir (`HTTP 403`).
3. **Atur Identitas, Kertas Cetak, & Hak Akses Guru:** Sesuaikan nama sekolah, logo, tema, ukuran kertas default (**A4 / F4**), serta hak akses per akun guru.
4. **Siapkan Jadwal & Pengamanan Ujian:** Atur visibilitas nilai/pembahasan, kebijakan mode kamera (**Tanpa Kamera** jika peserta sangat padat pada VPS 4 GB), **Mode Wajib Fullscreen** (opsional), dan kebijakan *auto-unlock* (`manual`, `custom`, atau `progressive`).
5. **Reset Progress Uji Coba (Jika Perlu):** Gunakan fitur **Reset Progress Massal** di tab **Data Siswa** (per ujian, rentang waktu, atau semua) untuk membersihkan data simulasi sebelum hari-H.

---

## 10. Backup, Maintenance Database, & Update Aplikasi

### Backup Harian Otomatis (Cronjob `sqlite3 .backup`)
```bash
sudo apt install -y sqlite3
mkdir -p /var/backups/niskala-cbt
```
Tambahkan di `crontab -e`:
```cron
0 2 * * * sqlite3 /var/www/niskala-cbt/niskala_cbt_smp.db ".backup '/var/backups/niskala-cbt/cbt-$(date +\%F).db'" && find /var/backups/niskala-cbt -name "cbt-*.db" -mtime +14 -delete
```

### Pembersihan Snapshot & Optimasi Database
Setelah ujian selesai, buka menu **Backup, Audit & Reset DB** → **Optimasi DB & Bersihkan Snapshot** (atau unduh/hapus snapshot lama) agar WAL checkpoint dan ukuran database tetap ramping.

### Prosedur Update Aplikasi Tanpa Menghapus Data
```bash
cd /var/www/niskala-cbt
git pull            # atau rsync kode terbaru (jangan menimpa niskala_cbt_smp.db & .env)
npm install
npm run lint
npm run build
pm2 restart niskala-cbt
```

---

## 11. Troubleshooting Cepat

| Masalah | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| **502 Bad Gateway di Nginx** | Proses Node.js belum jalan / crash | Jalankan `pm2 status` dan `pm2 logs niskala-cbt` |
| **Monitor Live tidak update real-time** | Header `Upgrade` WebSocket belum dipasang di Nginx | Pastikan blok `location /ws` memakai `proxy_http_version 1.1` & header `Upgrade`/`Connection` |
| **Kamera ditolak di Brave / Chrome** | Diakses lewat `http://` bukan `https://` | Gunakan HTTPS (`certbot`) atau di LAN lokal pakai port HTTPS `:3443` |
| **Gagal impor/upload file besar** | Batas upload default Nginx hanya `1M` | Pastikan `client_max_body_size 30M;` terpasang di Nginx lalu `sudo systemctl reload nginx` |
| **Database terkunci (`SQLITE_BUSY`)** | Menjalankan >1 proses Node.js (mode cluster) | Pastikan PM2 berjalan dalam mode `fork` dengan 1 instance saja |
