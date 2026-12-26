# Niskala Exam Browser (Prebuilt Template — Opsi 1)

Folder ini berisi template ringan untuk membangun aplikasi **Niskala Exam Browser** sekali saja (di laptop/komputer pengembang), lalu mendistribusikannya ke seluruh perangkat peserta tanpa membebani VPS.

## 1. Desktop (Windows / Linux / macOS)
```bash
cd exam-browser/desktop
npm install
npm run build
```
Salin file `niskala-exambrowser.niskala-cbt.json` yang diunduh dari **Dashboard Admin → Exam Browser & Kiosk** ke sebelah executable aplikasi agar otomatis terhubung ke server sekolah Anda.

## 2. Android (APK)
1. Buat project **Empty Views Activity (Kotlin)** baru di Android Studio.
2. Salin `exam-browser/android/MainActivity.kt` ke project Anda dan tambahkan `INTERNET` permission + `<intent-filter>` untuk scheme `niskalacbt://connect` di `AndroidManifest.xml`.
3. Build Release APK sekali, unggah ke penyimpanan/Google Drive/hosting sekolah, lalu tempel tautannya di **Dashboard Admin → Exam Browser & Kiosk**.
