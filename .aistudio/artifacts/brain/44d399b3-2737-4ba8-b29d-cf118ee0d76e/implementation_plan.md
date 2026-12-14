# Niskala CBT SMP — Sistem Ujian Berbasis Komputer Berkeamanan Tinggi

Aplikasi Computer-Based Test (CBT) modern untuk Sekolah Menengah Pertama (SMP) yang mengimprovisasi seluruh ekosistem fitur **CBTSchool** dengan pengawasan **AI Proctoring kamera real-time**, proteksi **anti-cheat 3 tahap**, **enkripsi end-to-end (E2EE)** untuk seluruh transmisi jawaban, **mode offline PWA dengan sinkronisasi otomatis**, dasbor pemantauan **cloud real-time**, analitik guru & ekspor **PDF/Excel**, notifikasi nilai otomatis siswa, serta gerbang **REST API & Webhook LMS**.

---

## Tinjauan Pengguna & Keputusan Kritis

> [!IMPORTANT]
> Seluruh keputusan utama berikut telah diselaraskan berdasarkan jawaban Anda dan siap menjadi acuan pembangunan sistem. Silakan tinjau rencana ini sebelum implementasi dimulai.

- **Tema & Identitas Visual (Terkonfirmasi)**: Nuansa **Bersih Akademik** dengan dominasi kanvas putih/abu sejuk, aksen **Biru SMP (Navy & Cobalt)**, dan struktur Slate yang tenang, responsif untuk perangkat desktop maupun mobile.
- **Autentikasi & Penyimpanan (Terkonfirmasi)**: **Server Terpadu Siap Pakai** berbasis server Node.js + database persisten lokal (SQLite) dan saluran real-time WebSocket, dilengkapi **akun demo siap pakai** untuk peran **Admin/Proktor**, **Guru Mata Pelajaran**, dan **Siswa (Kelas VII–IX)** serta login cepat via **Kode QR Kartu Peserta**.
- **Kebijakan Anti-Cheat & AI Proctoring (Terkonfirmasi)**: **Bertahap (3x Peringatan lalu Kunci Otomatis)**. Pelanggaran ke-1 dan ke-2 mencatat bukti ke dasbor proktor disertai peringatan tegas di layar siswa; pelanggaran ke-3 secara otomatis mengunci sesi ujian hingga Admin/Proktor melakukan **Buka Kunci / Reset Sesi** dari dasbor cloud.
- **Prioritas Improvisasi Fitur CBTSchool (Terkonfirmasi)**:
  1. Dukungan penuh **5 tipe soal** (Pilihan Ganda, Pilihan Ganda Kompleks, Benar/Salah, Menjodohkan, dan Esai/Uraian) dengan media gambar.
  2. **Impor Soal Massal (Excel/CSV)** dan **AI Generator Soal SMP** berbasis Kurikulum Merdeka.
  3. **Administrasi Ujian Cetak**: Kartu Peserta ber-QR Code, Daftar Hadir Digital, dan Berita Acara Pelaksanaan Ujian siap ekspor PDF.
  4. **Integrasi LMS (REST API & Webhook)** tetap disertakan secara penuh sesuai kebutuhan awal Anda agar nilai dapat disalurkan langsung ke Moodle, Google Classroom, atau SIAKAD sekolah.

---

## 1. Gambaran Umum & Konsep Inti

- **Apa yang Dilakukan Aplikasi Ini**: Niskala CBT SMP menyediakan satu platform terpadu bagi tiga peran sekolah—**Admin/Proktor**, **Guru**, dan **Siswa**—untuk merancang, melaksanakan, mengawasi, menilai, dan melaporkan ujian sekolah (PTS, PAS, Ujian Sekolah, Tryout ANBK) secara aman bahkan di daerah dengan koneksi internet yang tidak stabil.
- **Target Pengguna & Konteks Penggunaan**:
  - **Siswa SMP (Kelas VII, VIII, IX)**: Mengerjakan ujian dari laptop lab komputer, tablet, atau smartphone dengan antarmuka bebas distraksi, kamera proctoring AI aktif, dan cadangan penyimpanan offline otomatis.
  - **Guru Mata Pelajaran**: Mengelola bank soal 5 format, membuat soal cepat dengan AI atau impor Excel/CSV, mengoreksi soal esai, memantau analisis butir soal serta ketuntasan KKM, dan mengekspor laporan PDF/Excel.
  - **Admin & Proktor Ujian**: Mengatur jadwal, ruang, token ujian dinamis, mencetak kartu peserta QR, memantau seluruh peserta secara real-time di dasbor cloud (status pengerjaan, skor integritas, tangkapan anomali AI), membuka kunci perangkat siswa, dan mengelola integrasi API LMS.
- **Nilai Utama**: Menggabungkan kepraktisan operasional CBTSchool dengan ketahanan jaringan offline-first, integritas akademik berbasis visi AI, dan keamanan kriptografi end-to-end dalam satu aplikasi web progresif (PWA) yang responsif.

---

## 2. Pengalaman Pengguna & Desain Visual

### Alur Utama Pengguna

1. **Gerbang Masuk Terpadu (Desktop & Mobile)**:
   - Pengguna dapat masuk menggunakan **NISN / NIP & Kata Sandi**, memindai/memasukkan **Kode QR Kartu Peserta**, atau memilih **Akses Cepat Akun Demo** (Admin, Guru, Siswa Kelas IX) untuk pengujian instan.
   - Tersedia tombol **Pasang Aplikasi (PWA)** bagi perangkat yang mendukung agar dapat dipasang ke layar utama seperti aplikasi ujian khusus.
2. **Alur Siswa — Pra-Ujian, Pelaksanaan & Notifikasi Nilai**:
   - **Dasbor Siswa**: Menampilkan daftar jadwal ujian aktif, riwayat hasil & status KKM, serta **Kotak Notifikasi Otomatis** yang langsung menyala saat nilai ujian selesai diproses atau esai selesai dinilai guru.
   - **Verifikasi Pra-Ujian**: Input **Token Ujian 6 Karakter**, pemeriksaan izin **Kamera Real-Time**, pengunduhan paket soal terenkripsi ke penyimpanan lokal (IndexedDB) agar siap menghadapi putus koneksi, serta aktivasi mode layar penuh (*Fullscreen*).
   - **Ruang Ujian Dua-Zona**:
     - *Zona Kiri/Utama (65–70%)*: Tampilan soal bersih berfokus tinggi (mendukung PG, PG Kompleks, Benar/Salah, Menjodohkan interaktif, dan Esai), ukuran huruf yang dapat diatur, penanda **Ragu-ragu**, serta navigasi soal responsif.
     - *Zona Kanan/Samping (30–35%)*: Timer hitung mundur tabular, pratinjau kamera **AI Proctoring** ringkas dengan status integritas (teks + ikon eksplisit), kisi nomor soal interaktif, dan indikator koneksi/sinkronisasi lokal.
   - **Penanganan Offline & Sinkronisasi Otomatis**: Saat internet terputus di tengah atau akhir ujian, seluruh jawaban tersimpan aman di perangkat. Begitu koneksi pulih, sistem mengenkripsi paket hasil (E2EE) dan menyinkronkannya ke server secara otomatis dengan notifikasi konfirmasi.
3. **Alur Guru — Bank Soal, Penilaian & Analitik Komprehensif**:
   - **Manajemen Bank Soal & Pembuat Soal**: Membuat/mengedit 5 tipe soal secara manual, mengimpor massal dari file `.xlsx`/`.csv`, atau menggunakan **AI Generator Soal SMP** (pilih Mapel, Kelas VII–IX, Topik, Tingkat Kesukaran, dan Tipe Soal).
   - **Koreksi Esai & Rilis Nilai**: Soal objektif langsung dinilai otomatis oleh sistem; guru meninjau jawaban esai (dengan opsi bantuan rekomendasi rubrik AI), menyimpan nilai final, dan otomatis memicu **Notifikasi Hasil** ke akun siswa.
   - **Analitik Komprehensif & Ekspor**: Grafik distribusi nilai kelas, persentase ketuntasan KKM, tabel **Analisis Butir Soal** (Indeks Kesukaran, Persentase Benar, Daya Pembeda), serta ekspor instan ke **Excel (`.xlsx`)** dan **PDF**.
4. **Alur Admin & Proktor — Pemantauan Cloud Real-Time, Administrasi & API LMS**:
   - **Dasbor Pemantauan Cloud Live**: Peta status seluruh sesi ujian aktif secara real-time (progres soal, status Online/Offline/Terkunci, hitungan pelanggaran `0/3` hingga `3/3`, skor integritas, dan log bukti anomali kamera AI).
   - **Kontrol Proktor Seketika**: Tombol **Buka Kunci / Reset Perangkat**, **Kirim Peringatan ke Layar Siswa**, **Paksa Selesai**, serta **Rotasi Token Ujian**.
   - **Administrasi CBTSchool**: Pembuatan & cetak **Kartu Peserta QR Code**, **Daftar Hadir Digital**, dan **Berita Acara Pelaksanaan Ujian** (PDF).
   - **Integrasi LMS & API**: Membuat/mencabut API Key sekolah, menyalin endpoint REST API untuk sinkronisasi nilai/peserta, dan mengonfigurasi **Webhook LMS** (Moodle, Google Classroom, SIAKAD) dengan tombol uji pengiriman.

### Identitas Visual & Tema

- **Arah Estetika**: **Bersih Akademik** — terstruktur, tenang, dan berwibawa layaknya lembaga pendidikan modern. Bebas dari elemen dekoratif berlebihan, tanpa sudut kapsul (*pill*) berlebih pada metadata, tanpa titik berkedip dekoratif, dan menggunakan kedalaman permukaan tunggal (*single-elevation*) dengan garis batas halus `1px`.
- **Palet Warna (Proporsi 60-30-10)**:
  - **60% Kanvas Dominan**: `--background: #F8FAFC` (abu-putih sejuk) dan `--surface: #FFFFFF` (putih bersih untuk lembar soal dan tabel).
  - **30% Permukaan Struktural**: `--surface-muted: #F1F5F9`, `--border: #E2E8F0`, teks utama `--ink: #0F172A`, teks sekunder `--ink-muted: #475569`.
  - **10% Aksen Utama SMP**: `--primary: #1D4ED8` (Biru Akademik SMP), `--primary-deep: #0F294D` (Navy header/sidebar aktif), `--primary-soft: #EFF6FF`.
  - **Status Semantik (Selalu Berpasangan Ikon + Label Teks)**: Nominal/Tuntas `#15803D`, Peringatan/Ragu-ragu `#B45309`, Pelanggaran/Terkunci `#B91C1C`.
- **Tipografi & Hierarki**:
  - **Display & Judul**: `Plus Jakarta Sans` (SemiBold 600 / Bold 700, `text-wrap: balance` agar judul tidak terpotong janggal).
  - **Teks Soal & Antarmuka**: `Public Sans` (Regular 400 / Medium 500, ukuran nyaman 15–16px, tinggi baris 1.6 pada naskah soal).
  - **Angka, Timer, Token & Data Tabel**: `JetBrains Mono` dengan `tabular-nums` untuk menjamin keselarasan vertikal pada nilai, timer ujian, dan analisis butir soal.
- **Tata Letak & Responsivitas**:
  - **Desktop (1440px)**: Sidebar navigasi tetap (`256px`) untuk Admin/Guru + bilah atas satu baris ber-breadcrumb dan maksimal 1–2 tombol aksi utama; ruang ujian siswa memakai tata letak fokus dua kolom penuh.
  - **Mobile & Tablet**: Sidebar bertransformasi menjadi laci navigasi (*drawer*) dan kontrol sentuh minimal `44px × 44px`, dengan tinggi elemen sticky di bawah batas 15% tinggi layar mobile agar lembar soal tetap lega.

### Umpan Balik Interaktif & Gerakan

- Transisi mikro cepat (`<= 200ms`) pada pemilihan jawaban, perpindahan nomor soal, dan filter tabel menggunakan properti compositor (`transform`, `opacity`).
- Seluruh tampilan data dilengkapi keadaan lengkap: *Populated State*, *Loading Skeleton*, *Empty State* dengan tombol aksi jelas, serta toast konfirmasi sinkronisasi offline, pembaruan nilai, dan ekspor file.

---

## 3. Keputusan Produk Utama & Pertimbangan

- **Keputusan 1: Sistem AI Proctoring Berbasis Gemini Vision Server-Side**
  - *Pendekatan Terpilih*: Kamera siswa menangkap frame berkala (serta saat pemicu anomali seperti perpindahan tab), lalu mengirimnya ke endpoint server untuk dianalisis oleh model multimodal **`gemini-4-hydrogen`** dengan keluaran JSON terstruktur (mendeteksi jumlah wajah, arah pandangan, kehadiran gawai/catatan, dan skor risiko).
  - *Mengapa*: Jauh lebih akurat dan kontekstual dibanding deteksi gerakan piksel sederhana, mampu mengenali keberadaan ponsel atau orang kedua secara nyata, serta menjaga kunci API tetap aman di server.
  - *Alternatif yang Dipertimbangkan*: Pustaka deteksi wajah lokal di browser saja—ditolak karena berat di perangkat HP SMP spesifikasi rendah dan tidak mampu mengenali objek kecurangan seperti HP atau buku catatan.
- **Keputusan 2: Enkripsi End-to-End (E2EE) Kriptografi Asli Web Crypto + Node Crypto**
  - *Pendekatan Terpilih*: Menggunakan skema **Hybrid Encryption (RSA-OAEP 2048-bit + AES-256-GCM)** ditambah sidik integritas **SHA-256**. Jawaban siswa dienkripsi di perangkat menggunakan kunci publik server sebelum dikirim, lalu didekripsi dan diverifikasi keasliannya di sisi server.
  - *Mengapa*: Memberikan enkripsi sejati sesuai standar industri (bukan sekadar encoding Base64), melindungi privasi jawaban siswa bahkan saat tersimpan dalam antrean offline lokal sebelum terkirim.
  - *Alternatif yang Dipertimbangkan*: Hanya mengandalkan HTTPS transport saja—ditolak karena permintaan secara eksplisit mensyaratkan enkripsi end-to-end pada payload transmisi data hasil ujian.
- **Keputusan 3: Mode Offline PWA + IndexedDB dengan Sinkronisasi Idempoten**
  - *Pendekatan Terpilih*: Menggunakan Service Worker (`vite-plugin-pwa`) untuk caching aplikasi serta **IndexedDB** untuk menyimpan paket soal terenkripsi, draft jawaban real-time, dan antrean pengiriman (*Outbox Queue*) yang tersinkronisasi otomatis ketika event koneksi `online` kembali aktif.
  - *Mengapa*: Siswa di wilayah jaringan tidak stabil tetap dapat menyelesaikan ujian dari awal hingga akhir tanpa kehilangan jawaban maupun mengalami duplikasi pengiriman saat sinyal timbul-tenggelam.
- **Keputusan 4: Server Terpadu Express + SQLite + WebSocket Real-Time**
  - *Pendekatan Terpilih*: Satu server backend terpadu di port 3000 yang menangani REST API, database persisten SQLite (terisi data awal realistis SMP Kelas VII–IX), saluran **WebSocket** untuk pemantauan cloud real-time & notifikasi siswa, serta middleware Vite.
  - *Mengapa*: Memberikan pengalaman siap uji coba 100% langsung di preview tanpa memerlukan konfigurasi layanan eksternal tambahan, dengan status *server-authoritative* yang nyata antar sesi Admin, Guru, dan Siswa.

---

## 4. Arsitektur Teknis & Strategi Data *(Referensi Teknis)*

### Diagram Arsitektur & Alur Sistem

```
┌────────────────────────────────────────────────────────────────────────────┐
│                   KLIEN WEB RESPONSIF & PWA (Desktop / Mobile)             │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌──────────────────┐  │
│  │   Portal Siswa CBT   │  │   Workspace Guru     │  │ Dasbor Cloud     │  │
│  │ • 5 Tipe Soal        │  │ • Bank Soal & Impor  │  │ Admin / Proktor  │  │
│  │ • Kamera Proctoring  │  │ • AI Generator Soal  │  │ • Monitor Live   │  │
│  │ • Anti-Cheat 3-Tahap │  │ • Koreksi Esai       │  │ • Reset / Kunci  │  │
│  │ • Notifikasi Nilai   │  │ • Analitik & PDF/XLS │  │ • QR/Hadir/BA    │  │
│  └──────────┬───────────┘  └──────────┬───────────┘  │ • API & Webhook  │  │
│             │                         │              └────────┬─────────┘  │
│  ┌──────────▼─────────────────────────▼───────────────────────▼─────────┐  │
│  │  Lapisan Keamanan & Offline Klien                                    │  │
│  │  • Web Crypto E2EE (RSA-OAEP + AES-256-GCM)                          │  │
│  │  • IndexedDB Offline Store & Auto-Sync Outbox + Service Worker PWA   │  │
│  └──────────────────────────┬─────────────────────────────┬─────────────┘  │
└─────────────────────────────┼─────────────────────────────┼────────────────┘
                              │ HTTPS REST (E2EE Payload)   │ WebSocket Live
┌─────────────────────────────▼─────────────────────────────▼────────────────┐
│                SERVER TERPADU (Express + WebSocket, Port 3000)             │
│  ┌──────────────────┐  ┌──────────────────────┐  ┌──────────────────────┐  │
│  │ Auth, RBAC &     │  │ Mesin E2EE, Penilai  │  │ Hub Real-Time WS     │  │
│  │ Gerbang API LMS  │  │ & Integrasi Webhook  │  │ • Live Monitoring    │  │
│  │ (Bearer + Key)   │  │ (Dekripsi & KKM)     │  │ • Push Notif Siswa   │  │
│  └────────┬─────────┘  └──────────┬───────────┘  └──────────┬───────────┘  │
│           └───────────────────────┼─────────────────────────┘              │
│  ┌────────────────────────────────▼─────────────────────────────────────┐  │
│  │   Database Persisten SQLite (Users, Exams, Questions, Sessions,      │  │
│  │   Submissions, ProctoringLogs, Notifications, LmsApiKeys, Webhooks)  │  │
│  └────────────────────────────────┬─────────────────────────────────────┘  │
└───────────────────────────────────┼────────────────────────────────────────┘
                                    │ Server-Side SDK (@google/genai)
                       ┌────────────▼────────────┐
                       │  Gemini API             │
                       │  (gemini-4-hydrogen)    │
                       │  • Vision AI Proctoring │
                       │  • AI Generator Soal    │
                       │  • Rubrik & Analitik AI │
                       └─────────────────────────┘
```

### Model Data & Entitas Utama

- **Pengguna (`users`)**: Identitas Admin, Guru, dan Siswa (NISN/NIP, nama, kelas VII/VIII/IX, ruang ujian, kode QR unik, hash kata sandi).
- **Ujian & Jadwal (`exams`)**: Judul ujian, mata pelajaran SMP, kelas sasaran, durasi, KKM, token 6-karakter dinamis, status aktif, kebijakan pengacakan soal, dan batas pelanggaran (default `3`).
- **Bank Soal (`questions`)**: 5 tipe soal (`single_choice`, `complex_choice`, `true_false`, `matching`, `essay`), bobot skor, opsi/pasangan/kunci jawaban, media gambar opsional, serta metadata topik & tingkat kesukaran.
- **Sesi Ujian & Proctoring (`exam_sessions`, `proctoring_logs`)**: Status sesi (`ready`, `in_progress`, `locked`, `submitted`, `graded`), progres soal terjawab, jumlah pelanggaran, skor integritas (0–100), log bukti pelanggaran browser/AI Vision beserta stempel waktu, dan status sinkronisasi offline.
- **Hasil & Nilai (`submissions`)**: Jawaban mentah terdekripsi, jejak verifikasi E2EE (sidik SHA-256 & status dekripsi), skor per butir soal, nilai objektif, nilai esai, nilai akhir, dan status ketuntasan KKM.
- **Notifikasi (`notifications`)**: Pesan otomatis bagi siswa ketika hasil penilaian telah diunggah atau guru memperbarui nilai esai, disertai status terbaca.
- **Integrasi LMS (`lms_api_keys`, `lms_webhooks`, `webhook_deliveries`)**: Kunci API eksternal ter-hash, konfigurasi URL webhook LMS, rahasia penandatanganan HMAC, dan riwayat log pengiriman.

### Pemetaan Interaksi & State Komponen

- **Masuk & Pemilihan Peran**: Form login memvalidasi kredensial (atau kode QR) ke server, menyimpan token sesi Bearer secara aman di memori aplikasi (bukan di `localStorage`), lalu mengarahkan pengguna ke ruang kerja sesuai perannya.
- **Ruang Ujian Siswa**: Setiap perubahan jawaban memperbarui state lokal dan langsung menulis cadangan ke IndexedDB. Saat online, heartbeat progres dikirim via WebSocket; saat offline, perubahan antre di *Outbox*. Detektor anti-cheat (`visibilitychange`, `blur`, `fullscreenchange`, `copy/paste/contextmenu`) dan pemindai kamera AI berkala menambah hitungan pelanggaran secara atomik; pada pelanggaran ke-3, layar otomatis terkunci dan menunggu event WebSocket `session:unlocked` dari Admin.
- **Dasbor Pemantauan Cloud Admin**: Menerima siaran WebSocket idempoten setiap ada siswa login, menjawab soal, memicu pelanggaran AI/anti-cheat, atau menyelesaikan sinkronisasi offline. Aksi proktor (*Buka Kunci*, *Peringatkan*, *Paksa Selesai*, *Rotasi Token*) langsung memperbarui database server dan memicu perubahan layar siswa secara seketika.
- **Workspace Guru & Ekspor**: Editor soal mendukung pembuatan/penyuntingan langsung ke 5 skema soal, impor parser `.xlsx`/`.csv` dengan pratinjau validasi, serta pemanggilan AI Generator Soal SMP. Halaman Analitik menghitung statistik kelas & butir soal secara akurat dan mengunduh file `.xlsx` serta `.pdf` terformat rapi langsung dari browser.

### Jaminan Keamanan Terintegrasi

- **Isolasi Kunci & Kriptografi**: Kunci API Gemini dan kunci privat RSA-2048 dekripsi hasil ujian disimpan eksklusif di sisi server—tidak pernah terekspos ke browser klien. Seluruh jawaban ujian terenkripsi end-to-end (RSA-OAEP + AES-256-GCM) sebelum dikirim.
- **Autentikasi, Otorisasi & Parameterisasi**: Setiap endpoint backend memverifikasi token Bearer dan hak akses peran (Admin/Guru/Siswa) serta kepemilikan sumber daya; seluruh kueri SQLite menggunakan *prepared statements* berparameter dan kata sandi pengguna di-hash menggunakan `scrypt`.
- **Proteksi API & Webhook LMS**: Endpoint eksternal LMS memvalidasi header API Key ter-hash, sedangkan pengiriman Webhook LMS memvalidasi skema URL (`https:`/`http:`) dan memblokir alamat internal/loopback untuk mencegah permintaan server yang tidak sah.
