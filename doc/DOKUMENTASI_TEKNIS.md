# Dokumentasi Teknis Aplikasi CBT SMP

Dokumen ini menjelaskan struktur kode sumber, skema database SQLite, referensi REST API, protokol WebSocket, alur keamanan, dan konfigurasi lingkungan server.

---

## 1. Struktur Direktori Proyek

```text
/
├── server.ts                          # Entry point Express, REST API, WebSocket Hub, dan Vite dev middleware
├── server/
│   ├── database.ts                    # Inisialisasi SQLite (WAL), 17 tabel, migrasi aman, dan seeding data awal
│   ├── cryptoEngine.ts                # RSA-OAEP-256 + AES-256-GCM E2EE, Scrypt password hash, HMAC session token
│   ├── scoringEngine.ts               # Penilaian otomatis (PG, PGK, BS, JD), kalkulasi KKM, analitik butir soal
│   ├── committeeTools.ts              # Audit log, kebijakan skor remedial, backup/restore JSON + SHA-256
│   └── geminiService.ts               # Router Multi-AI (Gemini, OpenAI, Anthropic, Groq, DeepSeek, OpenRouter)
├── src/
│   ├── App.tsx                        # Layout utama, navigasi berbasis peran, state WebSocket & outbox sync
│   ├── types/cbt.ts                   # Definisi tipe TypeScript bersama (User, Exam, Session, Leger, Backup, Audit)
│   ├── hooks/usePWA.ts                # Hook deteksi status online/offline & prompt instalasi PWA
│   ├── lib/
│   │   ├── apiClient.ts               # Wrapper fetch dengan Bearer token & klien WebSocket auto-reconnect
│   │   ├── brandingDefaults.ts        # Nilai bawaan konfigurasi identitas sekolah (white-label)
│   │   ├── e2eeClient.ts              # Enkripsi lembar jawaban E2EE di browser via Web Crypto API
│   │   ├── offlineStore.ts            # Penyimpanan IndexedDB untuk antrean kirim offline & draft lokal
│   │   ├── exportReports.ts           # Generator Excel (SheetJS) dan PDF Kop Sekolah (jsPDF + AutoTable)
│   │   └── wordQuestionCodec.ts       # Parser & eksportir soal format Microsoft Word (.docx)
│   └── components/
│       ├── LoginPortal.tsx            # Halaman masuk white-label (Username/NISN, QR Token, Akun Demo)
│       ├── AdminAcademicSetup.tsx     # Manajemen Siswa (impor Excel + ruang ujian), Guru, Admin, & Kelas
│       ├── AdminBrandingSettings.tsx  # Pengaturan White-Label sekolah, gambar login, warna, & profil admin
│       ├── TeacherQuestionBank.tsx    # Bank Soal 5 tipe + LaTeX + Impor Excel/Word + Generator AI
│       ├── AdminCrossGradeOrchestrator.tsx # Manajemen Jadwal Ujian, Batch Lintas Jenjang, & tab Susulan/Remedial
│       ├── AdminFollowupManager.tsx   # Deteksi & penugasan Ujian Susulan serta Remedial Otomatis
│       ├── AdminCloudMonitor.tsx      # Pemantauan Live Proktor, Tambah Waktu (Individu/Ruang), Auto-Unlock
│       ├── TeacherAnalyticsAndGrading.tsx # Koreksi Esai AI, Analitik Butir, Kontrol Pembahasan, & tab Leger DKN
│       ├── LegerDknPanel.tsx          # Matriks Leger Nilai Gabungan (DKN) lintas mapel + ekspor Excel/PDF
│       ├── AdminDocumentsCenter.tsx   # Cetak Kartu Peserta QR per Ruang/Kelas, Daftar Hadir, & Berita Acara
│       ├── AdminBackupAuditCenter.tsx # Backup/Restore JSON (SHA-256) & Audit Log Panitia
│       ├── AdminAiIntegration.tsx     # Pengaturan Multi-AI Router & Integrasi API Google/LMS
│       ├── StudentPortal.tsx          # Portal Siswa: jadwal aktif, susulan/remedial, riwayat nilai, & pembahasan
│       ├── StudentExamRoom.tsx        # Ruang Ujian bebas distraksi, anti-cheat, kamera, timer + extra time live
│       ├── StudentReviewModal.tsx     # Modal tinjau hasil & pembahasan soal siswa terkontrol
│       ├── MathText.tsx               # Komponen renderer ekspresi LaTeX menggunakan KaTeX
│       ├── PWAInstallButton.tsx       # Kontrol status jaringan, sinkronisasi offline, dan tombol install PWA
│       └── CbtStepByStepGuide.tsx     # Panduan interaktif bawaan di dalam aplikasi
├── doc/                               # Dokumentasi lengkap proyek (folder ini)
├── .env.example                       # Template variabel lingkungan server
└── package.json                       # Daftar skrip npm dan dependensi
```

---

## 2. Skema Database SQLite (`server/database.ts`)

Database berjalan dalam **WAL Mode** (`PRAGMA journal_mode = WAL`) dengan `PRAGMA foreign_keys = ON`. Total terdapat **17 tabel**:

| No | Nama Tabel | Deskripsi & Kolom Kunci |
| :--- | :--- | :--- |
| 1 | `system_config` | Penyimpanan key-value konfigurasi sistem (`school_branding_json`, `rsa_private_key`, `auto_unlock_minutes`, `ai_routing_config`, `last_backup_at`, `last_restore_at`, `pre_restore_safety_backup`). |
| 2 | `users` | Akun pengguna (`admin`, `teacher`, `student`), `username`, `password_hash` (scrypt), `class_name`, `room` (ruang ujian independen), `nisn_or_nip`, `qr_code_token`, `subject`. |
| 3 | `classes` | Master rombel/kelas SMP (`name`, `grade_level`, `homeroom_teacher`, `default_room`, `capacity`). |
| 4 | `question_banks` | Koleksi bank soal per mata pelajaran & jenjang (`title`, `subject`, `grade_level`, `archived`, `created_by`). |
| 5 | `bank_questions` | Butir soal master di dalam bank soal (`type`, `prompt`, `image_url`, `topic`, `difficulty`, `points`, `options_json`, `statements_json`, `matching_pairs_json`, `correct_answer_json`, `rubric`). |
| 6 | `exam_batches` | Kelompok jadwal ujian serentak lintas jenjang (`name`, `academic_year`, `session_slot`, `start_time`, `end_time`, `status`, `unified_token_mode`). |
| 7 | `exams` | Jadwal ujian aktif (`title`, `subject`, `grade_level`, `duration_minutes`, `kkm`, `token`, `status`, `max_violations`, `shuffle_questions`, `proctoring_enabled`, `ai_proctoring_enabled`, `require_token`, `target_classes`, `source_bank_id`, `allow_student_review`, `show_correct_answers`). |
| 8 | `questions` | Salinan butir soal yang terikat pada jadwal ujian tertentu agar perubahan di bank soal tidak merusak ujian yang sedang berjalan. |
| 9 | `exam_sessions` | Sesi pengerjaan siswa (`exam_id`, `student_id`, `status`, `answered_count`, `violations_count`, `integrity_score`, `started_at`, `submitted_at`, `locked_at`, `extra_minutes`, `attempt_type`, `attempt_number`, `remedial_policy`, `previous_best_score`, `followup_note`). |
| 10 | `submissions` | Hasil akhir ujian siswa (`session_id`, `answers_json`, `item_scores_json`, `objective_score`, `essay_score`, `total_score`, `max_score`, `percentage`, `passed_kkm`, `e2ee_verified`, `e2ee_digest`, `essay_graded`, `attempt_type`, `attempt_number`, `raw_percentage`, `remedial_policy`). |
| 11 | `submission_attempts` | Arsip historis seluruh percobaan reguler, susulan, maupun remedial sebelum nilai utama diperbarui. |
| 12 | `proctoring_logs` | Log kejadian pengawasan browser anti-cheat, analisis kamera AI, dan aksi proktor. |
| 13 | `notifications` | Notifikasi siswa/guru (nilai rilis, penugasan susulan/remedial, sinkronisasi offline). |
| 14 | `audit_logs` | Catatan jejak audit panitia & proktor yang tidak dapat dimodifikasi dari klien (`actor_id`, `actor_name`, `actor_role`, `category`, `action`, `target_label`, `details_json`, `created_at`). |
| 15 | `lms_api_keys` | API key eksternal ber-hash untuk integrasi data nilai dengan Google Workspace / LMS sekolah. |
| 16 | `lms_webhooks` | Konfigurasi endpoint webhook keluar saat hasil ujian selesai. |
| 17 | `webhook_deliveries` | Riwayat pengiriman webhook dan status responsnya. |

---

## 3. Referensi REST API

Seluruh endpoint terlindungi (kecuali `/api/branding`, `/api/crypto/public-key`, dan `/api/auth/login`) memerlukan header:
```http
Authorization: Bearer <session_token>
```

### A. Autentikasi, Kriptografi & White-Label
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/branding` | Publik | Mengambil konfigurasi white-label sekolah. |
| `PUT` | `/api/branding` | `admin` | Memperbarui atau mereset konfigurasi identitas sekolah & tampilan login. |
| `GET` | `/api/crypto/public-key` | Publik | Mengambil kunci publik RSA-OAEP-256 server untuk enkripsi E2EE. |
| `POST` | `/api/auth/login` | Publik | Login via username+password, `qrCodeToken`, atau `demoRole`. |
| `GET` | `/api/auth/me` | Semua | Memeriksa profil pengguna dari token sesi aktif. |

### B. Manajemen Pengguna, Siswa, Guru, Admin & Kelas
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users/students` | `admin`, `teacher` | Daftar seluruh siswa beserta kelas dan ruang ujiannya. |
| `POST/PATCH/DELETE` | `/api/users/students[/:id]` | `admin` | CRUD akun siswa individual. |
| `POST` | `/api/users/students/import` | `admin` | Impor massal siswa dari Excel (otomatis membuat kelas & menetapkan ruang ujian per siswa). |
| `POST` | `/api/users/students/assign-rooms` | `admin` | Penetapan massal ruang ujian siswa. |
| `GET` | `/api/users/accounts` | `admin` | Mengambil daftar akun guru & admin. |
| `POST/PATCH/DELETE` | `/api/users/teachers[/:id]` | `admin` | CRUD akun guru mata pelajaran. |
| `PATCH` | `/api/users/admins/:id` | `admin` | Mengubah nama, username, NIP, dan ruang akun administrator. |
| `PATCH` | `/api/users/:id/password` | `admin` | Reset kata sandi pengguna. |
| `GET/POST/PATCH/DELETE` | `/api/classes[/:id]` | `admin` (GET juga `teacher`) | Manajemen master kelas SMP. |

### C. Bank Soal & Jadwal Ujian
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET/POST/PATCH/DELETE` | `/api/question-banks[/:id]` | `admin`, `teacher` | Manajemen koleksi bank soal. |
| `GET/POST` | `/api/question-banks/:id/questions` | `admin`, `teacher` | Mengambil atau menambah/impor butir soal ke bank soal. |
| `PATCH/DELETE` | `/api/bank-questions/:id[/archive]` | `admin`, `teacher` | Arsipkan atau hapus butir soal di bank. |
| `GET/POST/PATCH/DELETE` | `/api/exams[/:id]` | Semua (GET); `admin`/`teacher` (POST/PATCH); `admin` (DELETE) | Manajemen jadwal ujian (otomatis menyalin soal dari `sourceBankId`). |
| `PATCH` | `/api/exams/:id/archive` | `admin`, `teacher` | Mengarsipkan/memulihkan jadwal ujian. |
| `GET/POST` | `/api/batches` | `admin` (GET juga `teacher`) | Manajemen batch jadwal ujian serentak lintas jenjang. |
| `POST` | `/api/batches/:id/bulk-action` | `admin` | Aksi massal batch (aktifkan semua, tutup semua, rotasi token). |
| `POST` | `/api/ai/generate-questions` | `admin`, `teacher` | Membuat draf soal otomatis menggunakan AI. |

### D. Pelaksanaan Ujian Siswa & Pemantauan Proktor
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/sessions/start` | `student` | Memulai/melanjutkan sesi ujian (validasi token opsional, kelas, dan izin susulan/remedial). |
| `POST` | `/api/sessions/:id/heartbeat` | `student` | Mengirim progres jawaban & menyinkronkan `extraMinutes` terbaru dari server. |
| `POST` | `/api/sessions/:id/violation` | `student` | Mencatat pelanggaran anti-cheat dan mengunci sesi saat batas tercapai. |
| `POST` | `/api/sessions/:id/proctor-frame` | `student` | Mengirim snapshot kamera pengawas (dan analisis AI bila diaktifkan). |
| `POST` | `/api/sessions/:id/submit-encrypted` | `student` | Mengirim lembar jawaban terenkripsi E2EE, mendekripsi, menilai, menerapkan kebijakan remedial, dan mengarsipkan riwayat percobaan. |
| `GET` | `/api/sessions/monitor` | `admin`, `teacher` | Mengambil seluruh sesi aktif, statistik status, dan log pengawasan live. |
| `POST` | `/api/sessions/:id/proctor-action` | `admin`, `teacher` | Aksi proktor (`unlock`, `lock`, `warn`, `force_submit`) + pencatatan audit log. |
| `POST` | `/api/sessions/bulk-unlock` | `admin`, `teacher` | Membuka kunci banyak sesi terkunci sekaligus. |
| `GET/PATCH` | `/api/proctoring/auto-unlock` | `admin`, `teacher` | Mengatur timer buka-kunci otomatis (0 / 5 / 10 / 15 menit). |
| `POST` | `/api/sessions/:id/extra-time` | `admin`, `teacher` | Menambah durasi ujian (1–120 menit) pada satu sesi siswa secara real-time. |
| `POST` | `/api/exams/:examId/rooms/extra-time` | `admin`, `teacher` | Menambah durasi ujian massal bagi seluruh sesi aktif/terkunci di ruang ujian tertentu. |

### E. Susulan, Remedial, Nilai, Leger DKN & Pembahasan
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/exams/:examId/followup-candidates` | `admin`, `teacher` | Deteksi otomatis daftar kandidat **Susulan** (belum ikut) dan **Remedial** (nilai < KKM). |
| `POST` | `/api/exams/:examId/assign-followup` | `admin`, `teacher` | Menetapkan peserta susulan/remedial beserta kebijakan skor (`best_score` / `kkm_cap` / `latest_score`). |
| `GET` | `/api/student/followups` | `student` | Daftar ujian susulan/remedial aktif milik siswa yang sedang login. |
| `GET` | `/api/submissions` | Semua | Riwayat hasil ujian (siswa hanya melihat miliknya sendiri). |
| `POST` | `/api/submissions/:id/grade-essay` | `admin`, `teacher` | Menyimpan skor koreksi esai, menghitung ulang skor akhir/remedial, dan mengirim notifikasi siswa. |
| `POST` | `/api/ai/suggest-essay-grade` | `admin`, `teacher` | Rekomendasi skor esai berbantuan AI sesuai rubrik. |
| `GET` | `/api/analytics/exam/:examId` | `admin`, `teacher` | Analitik statistik nilai & daya pembeda per butir soal. |
| `GET` | `/api/analytics/leger` | `admin`, `teacher` | Agregasi **Leger Nilai Gabungan (DKN)** lintas mata pelajaran dengan peringkat otomatis. |
| `PATCH` | `/api/exams/:examId/review-policy` | `admin`, `teacher` | Mengaktifkan/menonaktifkan akses pembahasan siswa dan tampilan kunci jawaban. |
| `GET` | `/api/submissions/:id/review` | Semua (terbatas pemilik & kebijakan) | Mengambil detail pembahasan per soal (memblokir siswa dengan `403` jika pembahasan belum dibuka). |

### F. Backup/Restore, Audit Log & Integrasi AI/LMS
| Method | Endpoint | Peran | Fungsi |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/backup/overview` | `admin` | Ringkasan jumlah baris per tabel, waktu backup/restore terakhir, dan status snapshot pengaman. |
| `GET` | `/api/admin/backup/export` | `admin` | Mengekspor seluruh data sekolah ke JSON lengkap dengan checksum SHA-256 (mengecualikan kunci privat RSA). |
| `POST` | `/api/admin/backup/validate` | `admin` | Memvalidasi struktur, keberadaan akun admin, dan checksum SHA-256 sebelum restore. |
| `POST` | `/api/admin/backup/restore` | `admin` | Menjalankan pemulihan atomik dalam transaksi SQLite (wajib frasa `PULIHKAN DATA`) + membuat snapshot pengaman pra-restore. |
| `POST` | `/api/admin/backup/rollback-safety` | `admin` | Mengembalikan database ke snapshot keamanan sebelum restore terakhir. |
| `GET` | `/api/admin/audit-logs` | `admin` | Mengambil catatan audit panitia dengan filter `category`, `role`, `search`, dan `limit`. |
| `GET/PATCH/POST` | `/api/ai/integrations[/test]` | `admin` | Konfigurasi & uji koneksi Multi-AI Provider. |
| `POST/DELETE` | `/api/integrations/keys[/:id]` | `admin` | Manajemen API key eksternal LMS/Google Workspace. |
| `GET` | `/api/v1/google/exams` & `/results` | `X-API-Key` | Endpoint integrasi baca jadwal dan hasil nilai untuk Google Sheets / LMS eksternal. |

---

## 4. Event WebSocket Real-Time (`/ws`)

Setelah klien terhubung ke `/ws`, klien mengirim pesan autentikasi:
```json
{ "type": "auth", "token": "<session_token>" }
```

Event yang dikirim server ke klien yang berwenang:
- `session:updated` $\rightarrow$ Pembaruan progres, status, atau `extraMinutes` sesi ke dasbor `admin`/`teacher`.
- `proctoring:log` $\rightarrow$ Log kejadian pengawasan terbaru ke dasbor `admin`/`teacher`.
- `proctor:command` $\rightarrow$ Perintah langsung ke browser siswa tertentu (`unlock`, `lock`, `warn`, `force_submit`, dan `extra_time` dengan `addedMinutes` & `totalExtraMinutes`).
- `exam:token_rotated` / `batch:updated` $\rightarrow$ Memicu pembaruan jadwal ujian di klien.
- `branding:updated` $\rightarrow$ Menyinkronkan perubahan identitas sekolah (*white-label*) secara langsung ke seluruh sesi aktif.
- `notification:new` $\rightarrow$ Menampilkan notifikasi toast nilai rilis atau penugasan susulan/remedial.

---

## 5. Variabel Lingkungan (`.env`)

Salin `.env.example` menjadi `.env` pada server produksi/lokal:

| Variabel | Wajib? | Keterangan |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Opsional (wajib jika memakai AI Gemini) | Kunci API Google Gemini (hanya dibaca di server, tidak pernah dikirim ke browser). |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `CUSTOM_AI_BASE_URL`, `CUSTOM_AI_API_KEY` | Opsional | Kunci provider AI tambahan untuk Multi-AI Router. |
| `CBT_SESSION_SECRET` | Disarankan di produksi | Rahasia HMAC-SHA256 penandatangan token sesi agar sesi tetap valid saat server restart. |
| `CBT_ADMIN_PASSCODE` | Opsional | Override kata sandi bawaan akun administrator demo. |
| `PORT` | Opsional (default `3000`) | Port HTTP/WebSocket server. |
| `NODE_ENV` | Opsional (`production`) | Menentukan mode penyajian file statis `dist/` vs middleware Vite dev. |
