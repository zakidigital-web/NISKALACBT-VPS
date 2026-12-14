# Paket Terpadu Operasional Panitia CBT SMP: Susulan & Remedial, Leger Nilai (DKN), dan Backup & Audit

Pembaruan ini menambahkan tiga pilar operasional yang saling terhubung bagi Panitia Ujian dan Proktor Ruang: manajemen Ujian Susulan, Remedial Otomatis, dan Tambah Waktu real-time; Leger Nilai Gabungan (DKN) lintas mata pelajaran lengkap dengan kontrol pembahasan siswa; serta sistem Backup/Restore data sekolah terverifikasi dan Audit Log aktivitas panitia.

## User Review & Critical Decisions

> [!IMPORTANT]
> Pilihan prioritas Anda telah dikonfirmasi sebagai **Paket Terpadu** bagi **Panitia Ujian & Proktor Ruang** yang mencakup ketiga pilar utama secara saling terhubung. Sebelum eksekusi dimulai, mohon tinjau tiga pengaturan bawaan yang direkomendasikan di bawah ini.

- **Confirmed Decision 1 — Cakupan 3 Pilar Terpadu**: (1) Ujian Susulan, Remedial Otomatis & Tambah Waktu; (2) Leger Nilai Gabungan (DKN) & Pembahasan Siswa; (3) Backup/Restore Data & Audit Log Panitia — seluruh aksi operasional otomatis tercatat di Audit Log dan nilai hasil susulan/remedial otomatis mengalir ke Leger DKN.
- **Confirmed Decision 2 — Prioritas Pengguna**: Alur kerja dioptimalkan untuk kecepatan kerja Panitia Ujian & Proktor Ruang di hari-H ujian, dengan dukungan terukur bagi Guru (penilaian & DKN) dan Siswa (akses susulan/remedial serta review pembahasan).
- **Open Choice 1 — Kebijakan Nilai Akhir Remedial (Default Direkomendasikan: Nilai Maksimal KKM atau Nilai Terbaik)**: Panitia dapat memilih aturan per penugasan remedial di antara tiga opsi standar sekolah Indonesia: *Ambil Nilai Terbaik* (default), *Maksimal Sebesar KKM* (nilai remedial yang melampaui KKM dibatasi ke nilai KKM), atau *Nilai Terakhir*.
- **Open Choice 2 — Pembahasan Jawaban di Portal Siswa (Default Direkomendasikan: Tertutup Otomatis)**: Secara bawaan, kunci jawaban dan pembahasan disembunyikan saat ujian berlangsung. Panitia atau Guru harus mengaktifkan sakelar "Buka Pembahasan Siswa" per ujian setelah seluruh sesi selesai agar tidak terjadi kebocoran soal.
- **Open Choice 3 — Format Backup & Restore (Default Direkomendasikan: Arsip JSON Terstruktur dengan Verifikasi SHA-256)**: Mendukung ekspor satu klik untuk seluruh data akademik, bank soal, ujian, nilai, dan identitas sekolah, serta pratinjau validasi sebelum pemulihan atomik (dilengkapi backup pengaman otomatis sebelum restore dijalankan).

---

## 1. Overview & Core Concept

- **What It Does**: Melengkapi ekosistem CBT sekolah untuk menangani dinamika lapangan saat dan sesudah ujian:
  1. **Kendali Hari-H & Tindak Lanjut (Susulan, Remedial & Tambah Waktu)**: Proktor dapat menambah durasi waktu ujian secara instan per siswa maupun satu ruang ujian sekaligus saat terjadi gangguan teknis (listrik/jaringan), lalu setelah ujian berakhir sistem otomatis memisahkan daftar siswa yang belum hadir (*Susulan*) dan siswa di bawah KKM (*Remedial*) untuk diberikan akses ujian ulang dalam satu klik tanpa menghapus riwayat percobaan sebelumnya.
  2. **Rekap Lintas Mapel (Leger Nilai DKN) & Pembahasan Terkendali**: Panitia dan wali kelas mendapatkan matriks nilai gabungan seluruh mata pelajaran per kelas (rata-rata, total, status ketuntasan, peringkat kelas) yang langsung dapat diekspor ke Excel (siap olah e-Rapor) maupun PDF berkop resmi sekolah. Di sisi siswa, tombol pembahasan hanya muncul ketika panitia membuka izin review pascaujian.
  3. **Ketahanan Data & Akuntabilitas (Backup/Restore & Audit Log)**: Admin panitia dapat mengunduh cadangan penuh data sekolah secara berkala, memulihkan data dengan validasi keamanan berlapis, serta menelusuri jejak audit setiap tindakan krusial panitia/proktor (tambah waktu, buka blokir, buka remedial, ubah jadwal, hingga pemulihan data).
- **Target Audience / Persona**: Panitia Ujian Sekolah (Admin) dan Proktor Ruang sebagai operator utama, didukung tampilan analitik Leger bagi Guru/Wali Kelas serta portal tindak lanjut yang jelas bagi Siswa.
- **Key Value**: Menghilangkan pekerjaan manual panitia (mencatat siswa susulan di kertas, menggabungkan file Excel nilai per mapel satu per satu, hingga risiko kehilangan data ujian lokal) dengan alur satu pintu yang cepat, akurat, dan terdokumentasi untuk berita acara maupun audit sekolah.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Alur Tambah Waktu Real-Time (Proktor di Monitor Ujian)**
   - Di panel *Monitor Ujian*, Proktor memilih tombol **+ Waktu** pada baris peserta tertentu atau memakai tombol **+ Waktu per Ruang** di bilah aksi ruang.
   - Modal ringkas muncul dengan pilihan cepat (`+5 mnt`, `+10 mnt`, `+15 mnt`, `+30 mnt`, atau input bebas) dan kolom alasan singkat (mis. *"Pemadaman listrik Lab 02"*).
   - Begitu disimpan, server menambahkan `extra_minutes`, mencatat ke Audit Log, dan mengirim sinyal WebSocket instan: timer di layar ujian siswa langsung bertambah secara live disertai notifikasi singkat yang tidak mengganggu pengerjaan.

2. **Alur Deteksi & Penugasan Susulan / Remedial Otomatis**
   - Di menu *Manajemen Ujian* (atau tab khusus *Susulan & Remedial*), panitia memilih ujian yang sudah/sedang selesai.
   - Sistem langsung menampilkan dua daftar tersegmentasi otomatis: **Belum Mengikuti / Susulan** (siswa pada jenjang/kelas target tanpa pengumpulan) dan **Di Bawah KKM / Remedial** (siswa dengan nilai akhir `< KKM`).
   - Panitia memilih peserta (satuan atau massal), menentukan kebijakan skor remedial (*Nilai Terbaik* / *Batas KKM* / *Nilai Terakhir*) serta opsi durasi/token, lalu klik **Buka Akses Ujian Ulang**.
   - Sesi siswa dibuka kembali secara aman (riwayat nilai sebelumnya diarsipkan sebagai percobaan #1), siswa menerima notifikasi otomatis, dan kartu ujian muncul kembali di *Portal Siswa* dengan penanda jelas (*Susulan* atau *Remedial*).

3. **Alur Leger Nilai Gabungan (DKN) & Kontrol Pembahasan Siswa**
   - Di menu *Analitik & Nilai*, tab tersegmentasi baru **Leger Nilai (DKN)** menampilkan filter Jenjang/Kelas dan pemilih mata pelajaran/ujian yang ingin digabung.
   - Matriks nilai menampilkan baris seluruh siswa di kelas tersebut lengkap dengan kolom setiap ujian, status remedial teks-eksplisit (bukan warna saja), rata-rata, persentase ketuntasan, dan peringkat otomatis.
   - Tombol **Ekspor Excel (DKN)** dan **Ekspor PDF (Kop Sekolah)** menghasilkan dokumen siap arsip/e-Rapor dengan identitas white-label sekolah.
   - Sakelar **Izin Pembahasan Siswa** (tersedia di ringkasan ujian & analitik) memungkinkan panitia membuka mode review. Di *Portal Siswa*, kartu riwayat ujian yang telah dibuka menampilkan tombol **Lihat Pembahasan** untuk meninjau soal, jawaban siswa, kunci jawaban, bobot poin per butir, dan umpan balik guru.

4. **Alur Backup, Restore & Audit Log Panitia**
   - Menu sidebar admin baru **Backup & Audit** terbagi menjadi dua tab operasional:
     - **Backup & Restore Data**: Menampilkan ringkasan volume data aktif saat ini (jumlah siswa, bank soal, ujian, hasil nilai), tombol **Unduh Cadangan (.json)** dengan tanda tangan integritas SHA-256, serta area unggah file cadangan untuk **Restore Terverifikasi** yang menampilkan pratinjau isi arsip dan meminta konfirmasi frase keamanan sebelum menimpa data.
     - **Audit Log Panitia**: Tabel kronologis padat dengan pencarian teks, filter kategori aksi (*Proctoring*, *Susulan/Remedial*, *Ujian*, *Pengguna*, *Backup/Branding*), dan tombol **Ekspor Log Excel**.

### Visual Identity & Theme

- **Aesthetic Direction**: Utilitarian Institutional SaaS — bersih, tenang, berfokus pada keterbacaan tabel kepadatan tinggi khas ruang kendali panitia ujian sekolah, konsisten penuh dengan identitas visual yang sudah ada.
- **Color Palette & Mood (60-30-10)**:
  - *60% Dominant Neutral Canvas*: `#F8FAFC` (`--color-academic-bg`) dengan permukaan kerja `#FFFFFF` (`--color-academic-surface`).
  - *30% Structural Surfaces*: Border hairline 1px `#E2E8F0` (`--color-academic-border`), latar tabel header `#F1F5F9`, teks utama `#0F172A`, dan teks sekunder `#475569`.
  - *10% Accent & Semantic State*: Navy institusional `#0F294D` & biru aksi `#1D4ED8` (atau warna kustom white-label sekolah untuk header), serta warna semantik terbatas pada status data (`#15803D` tuntas/valid, `#D97706` susulan/perhatian, `#B91C1C` di bawah KKM/peringatan) yang **selalu disertai label teks eksplisit**, tidak pernah warna saja.
- **Typography & Hierarchy**:
  - Mempertahankan pasangan tipografi aktif aplikasi: `Plus Jakarta Sans` (heading & judul panel dengan `text-wrap: balance`), `Public Sans` (tubuh antarmuka dan sel tabel), dan `JetBrains Mono` dengan `tabular-nums` wajib pada seluruh nilai DKN, peringkat, durasi waktu, stempel waktu audit, serta kode checksum SHA-256.
- **Component Styling & Layout**:
  - Mengikuti aturan *Single-Elevation Depth* (permukaan datar dengan border tipis 1px, tanpa menumpuk kartu di dalam kartu dan tanpa garis aksen tebal di sisi kiri).
  - Mengikuti *Zero-Pill Metadata Discipline*: metadata seperti jenjang, jumlah soal, stempel waktu, dan kode percobaan ditampilkan sebagai teks bersih dipisahkan tanda `·`, sedangkan kontrol filter menggunakan tombol tersegmentasi (`segmented tabs`) yang fungsional.
  - Seluruh kontrol dan tombol menggunakan satu baris (`whitespace-nowrap shrink-0`) dengan tinggi target sentuh memadai ($\ge 40\text{px}$).

### Interactive Feedback & Motion

- Transisi mikro ($\le 200\text{ms}$ pada properti `opacity`/`transform`) untuk pembukaan modal tambah waktu, dialog konfirmasi restore, dan panel pratinjau pembahasan siswa.
- Setiap tampilan data menyediakan empat kondisi lengkap: *Loading skeleton* yang seukuran baris tabel, *Empty state* informatif disertai tombol tindakan langsung, *Error banner* dengan opsi muat ulang, serta *Toast konfirmasi* setelah aksi berhasil.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Pemisahan Riwayat Percobaan pada Susulan & Remedial**
  - *Chosen Approach*: Menambahkan tabel riwayat percobaan (`submission_attempts`) serta kolom pelacakan pada sesi (`extra_minutes`, `attempt_type`: `reguler` | `susulan` | `remedial`, `attempt_number`, `remedial_policy`, `previous_best_score`). Saat remedial dibuka, nilai lama diarsipkan lebih dahulu sebelum sesi dibuka ulang, lalu saat siswa mengumpulkan hasil baru, sistem menghitung skor final sesuai kebijakan panitia (*Terbaik*, *Maksimal KKM*, atau *Terakhir*).
  - *Why*: Menjaga integritas data akademik (nilai murni awal tetap terdokumentasi untuk bukti remedial) sekaligus memastikan Leger Nilai (DKN) otomatis menampilkan nilai akhir yang sah tanpa duplikasi baris siswa.
  - *Alternatives Considered*: Menghapus baris nilai lama secara permanen (ditolak karena menghilangkan bukti historis nilai awal siswa).

- **Decision 2 — Penyimpanan Tambah Waktu (Extra Time) Berbasis Server + Push WebSocket**
  - *Chosen Approach*: Menambahkan kolom `extra_minutes` pada sesi ujian di server dan menyiarkan perintah `extra_time` via WebSocket ke klien siswa, sekaligus menyinkronkan sisa waktu ketika siswa memuat ulang halaman atau menyambung kembali dari mode offline.
  - *Why*: Menghindari kecurangan modifikasi waktu dari sisi browser dan memastikan tambahan waktu tetap bertahan meskipun perangkat siswa sempat restart atau terputus jaringan.
  - *Alternatives Considered*: Penambahan timer hanya di memori klien (ditolak karena akan hilang saat refresh browser).

- **Decision 3 — Arsip Backup JSON Terstruktur & Terverifikasi SHA-256 daripada Unggah Biner SQLite Mentah**
  - *Chosen Approach*: Ekspor/impor arsip JSON berversi (`schemaVersion`) yang mencakup seluruh tabel inti sekolah (pengguna, kelas, branding, bank soal, ujian, sesi, nilai, riwayat remedial, konfigurasi) dengan validasi struktur, pengecekan integritas SHA-256, dan eksekusi pemulihan dalam satu transaksi SQLite atomik (`db.transaction`) disertai pembuatan cadangan pengaman otomatis sebelum menimpa data.
  - *Why*: Jauh lebih aman dan stabil dibandingkan menimpa file biner `.db` saat koneksi SQLite WAL sedang terbuka, memungkinkan pratinjau jumlah data sebelum restore, dan mencegah kerusakan database akibat file rusak atau tidak valid.
  - *Alternatives Considered*: Unduh/unggah file `.db` mentah langsung ke disk (ditolak karena berisiko merusak koneksi WAL aktif dan sulit divalidasi lintas versi skema).

- **Decision 4 — Penempatan Leger DKN dan Susulan/Remedial di Struktur Navigasi yang Ramping**
  - *Chosen Approach*: Mengintegrasikan *Tambah Waktu* langsung di **Monitor Ujian**, *Susulan & Remedial* sebagai tab terpadu di **Manajemen Ujian** (serta pintasan dari Monitor), *Leger Nilai (DKN)* sebagai tab berdampingan di **Analitik & Nilai**, dan menambahkan hanya satu menu sidebar admin baru yaitu **Backup & Audit**.
  - *Why*: Meminimalkan kepadatan sidebar dan menjaga mental model panitia agar setiap alat berada tepat di konteks kerjanya.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                         ANTARMUKA PENGGUNA (React SPA)                     │
├───────────────────────────────┬───────────────────────┬────────────────────┤
│   Panel Panitia & Proktor     │  Panel Guru & Analitik│    Portal Siswa    │
│  ┌─────────────────────────┐  │ ┌───────────────────┐ │ ┌────────────────┐ │
│  │ Monitor Ujian           │  │ │ Analitik & Nilai  │ │ │ Jadwal & Status│ │
│  │ • +Waktu Per Siswa      │  │ │ • Tab Per Ujian   │ │ │ • Susulan /    │ │
│  │ • +Waktu Per Ruang      │  │ │ • Tab Leger (DKN) │ │ │   Remedial     │ │
│  └───────────┬─────────────┘  │ │ • Toggle Review   │ │ │ • Modal Review │ │
│  ┌───────────▼─────────────┐  │ │ • Ekspor DKN      │ │ │   Pembahasan   │ │
│  │ Manajemen Ujian         │  │ └─────────┬─────────┘ │ └───────┬────────┘ │
│  │ • Tab Susulan & Remedial│  │           │           │ ┌───────▼────────┐ │
│  └───────────┬─────────────┘  │           │           │ │ Ruang Ujian    │ │
│  ┌───────────▼─────────────┐  │           │           │ │ • Live Timer   │ │
│  │ Backup & Audit (Admin)  │  │           │           │ │   (+Extra Time)│ │
│  │ • Backup/Restore JSON   │  │           │           │ └───────┬────────┘ │
│  │ • Audit Log Panitia     │  │           │           │         │          │
└──────────────┼────────────────┴───────────┼───────────┴─────────┼──────────┘
               │ HTTPS REST API (Bearer)    │                     │ WebSocket
               ▼                            ▼                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   SERVER EXPRESS & REALTIME ENGINE (Node)                  │
│  ┌──────────────────────┐  ┌─────────────────────┐  ┌───────────────────┐  │
│  │ Extra Time & Retake  │  │ DKN Aggregator &    │  │ Backup/Restore &  │  │
│  │ Controller           │  │ Review Disclosure   │  │ Audit Middleware  │  │
│  │ • Per-session & room │  │ • Multi-exam matrix │  │ • SHA-256 verify  │  │
│  │ • Attempt archiver   │  │ • Class ranking     │  │ • Atomic restore  │  │
│  │ • WS live time push  │  │ • Gated answer key  │  │ • Auto audit log  │  │
│  └──────────┬───────────┘  └──────────┬──────────┘  └─────────┬─────────┘  │
└─────────────┼─────────────────────────┼───────────────────────┼────────────┘
              │                         │                       │
              ▼                         ▼                       ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                      DATABASE SQLITE LOKAL (WAL Mode)                      │
│  • exams (+allow_student_review, +show_correct_answers)                    │
│  • exam_sessions (+extra_minutes, +attempt_type, +attempt_number,          │
│                   +remedial_policy, +previous_best_score)                  │
│  • submission_attempts (arsip riwayat percobaan & nilai murni)             │
│  • audit_logs (catatan kronologis tindakan panitia & proktor)              │
└────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **Perluasan Entitas Ujian**: Menambahkan sakelar `allow_student_review` (default `0`) dan `show_correct_answers` (default `1` ketika review dibuka) agar panitia memiliki kendali penuh atas kapan siswa boleh melihat pembahasan.
- **Perluasan Entitas Sesi Ujian**: Menambahkan `extra_minutes` (menit tambahan proktor), `attempt_type` (`reguler` / `susulan` / `remedial`), `attempt_number` (nomor percobaan), `remedial_policy` (`best_score` / `kkm_cap` / `latest_score`), dan `previous_best_score` (skor tertinggi percobaan sebelumnya).
- **Entitas Baru `submission_attempts`**: Menyimpan salinan ringkas setiap percobaan ujian (skor objektif, esai, persentase, waktu kumpul, jenis percobaan, dan kebijakan skor akhir) sehingga riwayat nilai awal dan hasil remedial selalu transparan.
- **Entitas Baru `audit_logs`**: Menyimpan `id`, `actor_id`, `actor_name`, `actor_role`, `category`, `action`, `target_label`, `details_json`, dan `created_at` untuk seluruh tindakan penting panitia dan proktor.

### Interactive Component & State Mapping

- **Kontrol Tambah Waktu (Monitor & Ruang Ujian Siswa)**:
  - Proktor mengirim permintaan `POST /api/sessions/:id/extra-time` (individu) atau `POST /api/exams/:examId/rooms/extra-time` (massal per ruang ujian) dengan jumlah menit (`1–120`) dan alasan.
  - Server memperbarui kolom `extra_minutes`, mencatat ke `audit_logs`, dan memancarkan event WebSocket `proctor:command` dengan tipe `extra_time` dan payload `addedMinutes`.
  - Komponen Ruang Ujian Siswa menangkap sinyal tersebut, langsung menambah `remainingSeconds`, menyimpan draft waktu terbaru ke IndexedDB offline, dan menampilkan banner info singkat kepada siswa.
- **Panel Susulan & Remedial**:
  - Memuat kandidat otomatis melalui `GET /api/exams/:examId/followup-candidates` yang membandingkan daftar siswa pada kelas/jenjang target terhadap status sesi & nilai KKM.
  - Aksi **Buka Susulan / Remedial** memanggil `POST /api/exams/:examId/assign-followup` (mengarsipkan hasil lama ke `submission_attempts` bila remedial, mereset sesi aktif dengan metadata `attempt_type` dan `remedial_policy`, mengirim notifikasi ke siswa, dan mencatat ke `audit_logs`).
  - Saat siswa mengumpulkan hasil ujian remedial, kalkulator penilaian server otomatis menerapkan aturan `remedial_policy` terhadap `previous_best_score` dan `exam.kkm` sebelum menyimpan skor final.
- **Matriks Leger Nilai (DKN) & Review Siswa**:
  - Memuat agregasi lintas ujian via `GET /api/analytics/leger?className=...&examIds=...` yang mengembalikan daftar ujian terpilih, baris siswa (nilai per mapel, status `Tuntas`/`Remedial`/`Belum`, rata-rata, total, peringkat), serta ringkasan statistik kelas.
  - Ekspor klien menghasilkan berkas Excel multi-kolom siap e-Rapor dan laporan PDF lanskap berkop white-label sekolah.
  - Sakelar review memanggil `PATCH /api/exams/:examId/review-policy`; sisi siswa memanggil `GET /api/submissions/:submissionId/review` yang hanya diizinkan oleh server jika ujian tersebut milik siswa yang sedang login dan `allow_student_review` aktif.
- **Konsol Backup, Restore & Audit Log**:
  - `GET /api/admin/backup/export` merakit snapshot JSON terstruktur lengkap dengan metadata versi, ringkasan jumlah baris, dan checksum SHA-256.
  - `POST /api/admin/backup/validate` memverifikasi format, checksum, dan menampilkan pratinjau isi sebelum eksekusi.
  - `POST /api/admin/backup/restore` membuat cadangan pengaman otomatis (`last_pre_restore_snapshot`), lalu menjalankan pemulihan penuh di dalam transaksi SQLite atomik dan mencatat peristiwa pemulihan ke `audit_logs`.
  - `GET /api/admin/audit-logs` mendukung filter kategori, peran, kata kunci, dan batas baris untuk tampilan tabel serta ekspor Excel.

### Perlindungan Keamanan & Integritas Data

- **Otorisasi Ketat Berbasis Peran di Server**: Seluruh rute backup/restore, audit log, dan pembukaan susulan/remedial hanya dapat diakses oleh akun terverifikasi dengan peran yang berwenang (`admin` untuk backup/restore/audit, `admin`/`teacher` untuk DKN & tindak lanjut); siswa tidak dapat mengakses kunci jawaban atau pembahasan milik orang lain maupun sebelum izin review dibuka oleh panitia.
- **Validasi Input & Kueri Terparameterisasi**: Seluruh parameter tambahan waktu, daftar peserta susulan, filter Leger, dan payload arsip restore divalidasi ketat tipe dan batas nilainya serta dieksekusi sepenuhnya menggunakan prepared statements SQLite.
- **Pemulihan Data Atomik & Anti-Kerusakan**: Berkas restore wajib lulus pemeriksaan struktur skema, batas ukuran payload, dan verifikasi integritas SHA-256 sebelum diproses dalam satu transaksi database—jika terjadi satu kesalahan saja, seluruh perubahan dibatalkan otomatis sehingga data sekolah tetap utuh.
