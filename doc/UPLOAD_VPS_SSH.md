# Panduan Step-by-Step Upload & Update Script ke VPS via SSH

Panduan ini menjelaskan cara mengunggah (*upload*) atau memperbarui kode aplikasi **Niskala CBT (Versi VPS)** dari komputer lokal ke server VPS Linux menggunakan **SSH** (`rsync` / `scp`) secara aman tanpa menimpa file konfigurasi `.env` dan database `niskala_cbt_smp.db`.

---

## 1. Persiapan di Komputer Lokal

Pastikan Anda memiliki:
1. Akses SSH ke VPS: **IP/Host**, **Port SSH** (misal `22` atau port NAT seperti `20100`), **Username** (`root` atau user sudo), dan **Password / SSH Key**.
2. Folder proyek lokal Niskala CBT VPS (misalnya `/home/darkverst/Projects/niskala-cbt-vps`).
3. Tool `rsync` dan `ssh` terpasang di komputer lokal (Linux/macOS/WSL/Git Bash).

Uji koneksi SSH terlebih dahulu:
```bash
ssh -p 20100 root@IP_VPS_ANDA
```

---

## 2. Buat Direktori Tujuan di VPS (Jika Upload Pertama Kali)

Masuk ke VPS lewat SSH, lalu buat folder proyek (misal di `/www/wwwroot/NISKALACBT-VPS-main` untuk pengguna aaPanel, atau `/var/www/niskala-cbt`):

```bash
mkdir -p /www/wwwroot/NISKALACBT-VPS-main
exit
```

---

## 3. Upload / Sinkronisasi Script via `rsync` (Direkomendasikan)

Jalankan perintah berikut dari **komputer lokal** Anda. Opsi `--exclude` memastikan file database (`niskala_cbt_smp.db*`), file rahasia `.env`, folder `node_modules`, dan `dist` lama tidak tertimpa:

```bash
rsync -avz \
  --exclude='.git' \
  --exclude='node_modules' \
  --exclude='.env' \
  --exclude='niskala_cbt_smp.db*' \
  --exclude='dist' \
  --exclude='contoh_*' \
  -e "ssh -p 20100" \
  /path/ke/niskala-cbt-vps/ \
  root@IP_VPS_ANDA:/www/wwwroot/NISKALACBT-VPS-main/
```

> **Catatan:**
> - Ganti `20100` dengan port SSH VPS Anda (jika standar, pakai `-p 22` atau hapus `-p 20100`).
> - Tanda garis miring `/` di akhir path sumber dan tujuan **wajib ada** agar isi folder disalin tepat ke dalam folder tujuan.

### Alternatif: Upload File Arsip (`.zip`) via `scp`
Jika komputer lokal tidak memiliki `rsync` (misalnya Windows PowerShell biasa):
```bash
scp -P 20100 niskala-cbt-vps.zip root@IP_VPS_ANDA:/www/wwwroot/
```
Lalu di VPS, ekstrak (tanpa menimpa `.env` dan `.db`):
```bash
cd /www/wwwroot && unzip -o niskala-cbt-vps.zip -d NISKALACBT-VPS-main
```

---

## 4. Siapkan `.env` (Khusus Upload Pertama Kali)

Login ke VPS via SSH:
```bash
ssh -p 20100 root@IP_VPS_ANDA
cd /www/wwwroot/NISKALACBT-VPS-main
```

Jika belum ada file `.env`, salin dari `.env.example` lalu sesuaikan:
```bash
cp .env.example .env
nano .env
```
Minimal isi:
- `CBT_SESSION_SECRET` (acak minimal 32 karakter, mis. hasil `openssl rand -hex 32`)
- `APP_URL` (contoh: `https://cbt.domainsekolah.sch.id`)
- API Key AI (`GEMINI_API_KEY` atau provider lain jika digunakan)

---

## 5. Install Dependensi & Build Frontend di VPS

Masih di dalam folder proyek di VPS (`/www/wwwroot/NISKALACBT-VPS-main`):

```bash
npm install --no-audit --no-fund
npm run build
```

Pastikan `npm run build` selesai tanpa error dan menghasilkan folder `dist/`.

---

## 6. Jalankan / Restart Server CBT

### A. Jika Menggunakan PM2
```bash
# Jika pertama kali:
pm2 start "npm start" --name niskala-cbt
pm2 save

# Jika update kode (sudah pernah jalan):
pm2 restart niskala-cbt
```

### B. Jika Menggunakan aaPanel Node Project / Proses Langsung
Cari dan hentikan proses lama pada port `3000`, lalu jalankan ulang (atau klik **Restart** di aaPanel → *Website → Node project*):
```bash
OLD_PID=$(ss -tulpn | awk '/:3000 /{match($0, /pid=([0-9]+)/, a); print a[1]}')
if [ -n "$OLD_PID" ]; then
  kill -TERM "$OLD_PID"
  sleep 2
fi

NODE_BIN=$(command -v node || echo "/www/server/nodejs/v22.11.0/bin/node")
nohup "$NODE_BIN" /www/wwwroot/NISKALACBT-VPS-main/server.ts > /www/wwwlogs/nodejs/NISKALACBT_VPS_main.log 2>&1 &
```

---

## 7. Verifikasi Layanan Aktif

Jalankan perintah berikut di VPS untuk memastikan port `3000` aktif dan aplikasi merespons `HTTP 200 OK`:

```bash
ss -tulpn | grep ":3000"
curl -sI http://127.0.0.1:3000 | head -n 5
```

Lalu uji akses publik melalui browser atau `curl`:
```bash
curl -sI https://domainanda.com | head -n 5
```

---

## 8. Tips Keamanan SSH & Server
- Jangan pernah mengunggah file `.env` atau `niskala_cbt_smp.db` lokal menimpa data produksi di VPS.
- Gunakan **SSH Key** (`ssh-copy-id -p 20100 root@IP_VPS_ANDA`) agar lebih aman daripada login password.
- Jika password `root` pernah dibagikan atau digunakan sementara, segera ganti dengan perintah `passwd`.
