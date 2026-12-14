# Panduan Pengguna (User Guide) Aplikasi CBT SMP

Panduan operasional lengkap untuk **Admin / Panitia Ujian**, **Guru Mata Pelajaran & Proktor Ruang**, serta **Siswa / Peserta Ujian**.

---

## Ringkasan Alur Kerja Ideal Pelaksanaan Ujian

Agar pelaksanaan ujian berjalan cepat dan rapi tanpa duplikasi pekerjaan, ikuti urutan 4 langkah utama berikut:

1. **Persiapan Sekolah & Peserta** *(Admin)*: Atur Identitas Sekolah (*White Label*), daftar kelas, dan impor data siswa beserta **Ruang Ujian** masing-masing.
2. **1. Bank Soal** *(Guru / Admin)*: Susun atau impor paket soal terlebih dahulu sebelum membuat jadwal ujian.
3. **2. Manajemen Ujian** *(Admin / Guru)*: Jadwalkan ujian dengan memilih paket dari Bank Soal, atur durasi, KKM, kelas sasaran, dan opsi pengawasan, lalu cetak **Kartu QR & Berita Acara per Ruang**.
4. **3. Pemantauan Live $\rightarrow$ 4. Nilai & Koreksi** *(Proktor / Guru / Admin)*: Awasi peserta secara langsung (termasuk tambah waktu & susulan/remedial), koreksi esai, ekspor **Leger DKN**, buka pembahasan siswa bila diperlukan, dan unduh **Backup Data Sekolah**.

---

# Bagian 1: Panduan Admin & Panitia Ujian

## 1.1 Masuk sebagai Admin
- Buka alamat aplikasi CBT di browser.
- Masukkan username & kata sandi admin, atau klik tombol akun demo **Admin / Panitia** (bila opsi akun demo diaktifkan).

## 1.2 Pengaturan Identitas Sekolah & White Label
Menu: **Identitas & White Label**
1. Ubah **Nama Aplikasi**, **Nama Sekolah**, **Subjudul/Slogan**, **NPSN**, **Alamat Sekolah**, **Tahun Ajaran**, dan **Nama Kepala Sekolah**.
2. Unggah **Logo Sekolah** dan **Gambar Latar Halaman Login** (atau gunakan URL HTTPS yang valid) serta sesuaikan **Warna Utama** dan **Warna Aksen**.
3. Ubah judul/subjudul panel login dan matikan tombol **Tampilkan Akun Demo** saat ujian resmi berlangsung.
4. Pada bagian **Profil Akun Administrator**, Anda dapat mengganti nama lengkap, username, NIP, dan ruang admin yang aktif.
5. Klik **Simpan Pengaturan**. Perubahan langsung berlaku pada halaman login, header, Kartu Peserta QR, Berita Acara, dan kop PDF Leger DKN.

## 1.3 Mengelola Akun Siswa, Guru, Kelas & Ruang Ujian
Menu: **Akun, Siswa & Ruang**
- **Impor Massal Siswa + Ruang Ujian (Disarankan)**:
  1. Klik **Unduh Template Excel Siswa**.
  2. Isi kolom `nama_lengkap`, `nisn` (digunakan sebagai username login), `kelas` (misal `7A`, `VIII-C`, `9B`), dan `ruang_ujian` (misal `Ruang Ujian 01`, `Lab Komputer 2`).
     > **Catatan Penting**: Kolom `ruang_ujian` sengaja dipisahkan dari `kelas`. Satu ruang ujian dapat diisi campuran siswa dari kelas berbeda (misal sistem silang 7A + 9A), sehingga pencetakan Kartu Ujian dan Berita Acara mengikuti ruang fisik ujian.
  3. Unggah kembali file Excel tersebut. Kelas baru akan dibuat otomatis dan setiap siswa langsung memiliki ruang ujian serta QR Code login unik.
- **Edit / Reset Sandi**: Anda dapat mengedit ruang ujian siswa tertentu, menetapkan ruang secara massal, menambah akun Guru Mapel, atau mereset kata sandi peserta yang lupa sandi.

## 1.4 Membuat & Mengelola Bank Soal
Menu: **1. Bank Soal**
1. Klik **Buat Bank Soal Baru**, isi Judul Paket, Mata Pelajaran, dan Jenjang (`Kelas VII`, `Kelas VIII`, atau `Kelas IX`).
2. Tambahkan butir soal dengan 3 cara:
   - **Manual** mendukung **5 tipe soal**:
     - `PG` (Pilihan Ganda 1 jawaban benar)
     - `PGK` (Pilihan Ganda Kompleks / multi-jawaban)
     - `BS` (Benar / Salah beberapa pernyataan)
     - `JD` (Menjodohkan pasangan kiri-kanan)
     - `ES` (Esai / Uraian lengkap dengan rubrik penilaian)
     - *Tips Rumus*: Gunakan tanda `$...$` (inline) atau `$$...$$` (blok) untuk menuliskan rumus matematika/IPA (contoh: `$\frac{1}{2}mv^2$` atau `$x^2 - 5x + 6 = 0$`).
   - **Impor Excel / Word (`.xlsx` / `.docx`)**: Unduh template resmi yang tersedia, isi soal, lalu unggah untuk masuk otomatis ke bank soal.
   - **Generator Soal AI** *(opsional bila API AI aktif)*: Masukkan topik, tingkat kesukaran, dan jumlah soal.
3. Setelah paket soal siap, klik tombol **Jadwalkan Ujian** langsung dari kartu bank soal tersebut.

## 1.5 Menjadwalkan Ujian & Mengelola Batch
Menu: **2. Manajemen Ujian**
- **Tab Jadwal Ujian**:
  1. Pilih paket dari **Bank Soal** (soal otomatis disalin tanpa perlu input ulang).
  2. Tentukan **Durasi (menit)**, **KKM**, **Target Kelas**, dan **Pengaturan Keamanan**:
     - *Wajib Token*: Aktifkan jika siswa harus mengetik token 6 karakter sebelum masuk; matikan bila siswa cukup login NISN/QR langsung mengerjakan.
     - *Acak Urutan Soal*: Mengacak urutan soal tiap siswa.
     - *Kamera Pengawas & AI Proctoring*: Dapat dinyalakan atau dimatikan sesuai ketersediaan webcam perangkat sekolah.
  3. Ubah status ujian ke **Aktif (Berlangsung)** saat sesi dimulai, dan **Selesai (Ditutup)** setelah sesi berakhir.
- **Tab Susulan & Remedial** *(Fitur Panitia)*:
  1. Pilih ujian yang ingin ditindaklanjuti.
  2. Sistem otomatis mengelompokkan peserta menjadi dua daftar:
     - **Kandidat Ujian Susulan**: Siswa sesuai kelas sasaran yang belum mengikuti ujian.
     - **Kandidat Remedial**: Siswa yang sudah mengumpulkan namun nilainya masih di bawah KKM.
  3. Centang siswa yang dipilih, tentukan **Kebijakan Nilai Remedial**:
     - *Ambil Nilai Terbaik*: Mempertahankan nilai tertinggi antara percobaan sebelumnya dan remedial.
     - *Maksimal Sebesar KKM*: Nilai remedial yang melampaui KKM dibatasi maksimal sama dengan KKM.
     - *Gunakan Nilai Terakhir*: Mengganti nilai akhir dengan hasil remedial terbaru.
  4. Tambahkan catatan (opsional) dan klik **Tetapkan Susulan / Remedial**. Nilai percobaan lama tetap diarsipkan otomatis dan siswa langsung melihat jadwal susulan/remedial di portalnya meskipun ujian reguler sudah ditutup.

## 1.6 Mencetak Kartu Peserta QR & Berita Acara
Menu: **Kartu QR & Berita Acara**
1. Pilih filter berdasarkan **Ruang Ujian** *(disarankan untuk panitia ruang)* atau berdasarkan **Kelas**.
2. Pilih dokumen yang ingin dicetak/diunduh:
   - **Kartu Peserta Ujian (PDF)**: Menampilkan kop sekolah white-label, nama, NISN, kelas, **Ruang Ujian**, kata sandi/akses, dan **QR Code login cepat**.
   - **Daftar Hadir Peserta per Ruang (PDF)**
   - **Berita Acara Pelaksanaan Ujian (PDF)**

## 1.7 Pemantauan Live & Tambah Waktu (Extra Time)
Menu: **3. Pemantauan Live**
- **Pantau Peserta Real-Time**: Lihat status tiap siswa (*Sedang Mengerjakan*, *Terkunci*, *Selesai*, *Offline*), progres soal terjawab, jumlah pelanggaran, dan badge **Susulan** / **Remedial** / **+X mnt**.
- **Tambah Waktu Individual**: Klik tombol **+Waktu** pada baris siswa yang mengalami kendala perangkat/jaringan, pilih tambahan durasi (`+5`, `+10`, `+15`, `+30` menit atau angka kustom 1–120 menit) dan isi alasan. Timer di layar siswa langsung bertambah tanpa perlu muat ulang halaman.
- **Tambah Waktu Massal per Ruang Ujian**: Klik tombol **Tambah Waktu per Ruang**, pilih ujian dan ruang ujian (misal *Ruang Ujian 02* yang sempat mati lampu/Wi-Fi putus), lalu masukkan tambahan menit. Seluruh sesi aktif di ruang tersebut langsung menerima perpanjangan waktu serentak.
- **Buka Kunci & Auto-Unlock**: Buka kunci siswa satu per satu, gunakan **Buka Kunci Massal**, atau aktifkan **Auto-Unlock** (5/10/15 menit) bila diperlukan.

## 1.8 Leger Nilai Gabungan (DKN) & Pembahasan Siswa
Menu: **4. Nilai & Koreksi**
- **Tab Analitik & Koreksi per Ujian**:
  - Koreksi jawaban esai secara manual atau dengan tombol **Rekomendasi Skor AI**.
  - Unduh rekap nilai & analisis butir soal (Excel/PDF).
  - Gunakan panel **Kontrol Pembahasan Siswa**:
    - Aktifkan **Izinkan Siswa Melihat Pembahasan** setelah seluruh sesi selesai.
    - Aktifkan **Tampilkan Kunci Jawaban Benar** hanya jika guru/panitia ingin siswa melihat kunci resmi.
- **Tab Leger Nilai Gabungan (DKN)**:
  - Filter berdasarkan **Jenjang** (`Kelas VII/VIII/IX`) dan **Kelas**, lalu pilih mata pelajaran/ujian yang ingin digabungkan.
  - Lihat matriks nilai lintas mapel, jumlah nilai, rata-rata, status tuntas/remedial, serta **Peringkat Otomatis**.
  - Klik **Ekspor Excel (Siap e-Rapor)** atau **Ekspor PDF Kop Sekolah (Landscape A4)**.

## 1.9 Backup/Restore Data Sekolah & Audit Log Panitia
Menu: **Backup & Audit Log** *(Khusus Admin)*
- **Tab Backup & Restore**:
  - Klik **Unduh Backup Sekolah (.json)** secara berkala (sebelum dan sesudah pekan ujian). File ini memuat seluruh data sekolah disertai segel integritas **SHA-256** (kunci kriptografi privat server tidak disertakan).
  - Untuk memulihkan data: klik **Pilih File Backup (.json)** $\rightarrow$ periksa pratinjau validasi checksum & jumlah data $\rightarrow$ ketik tepat `PULIHKAN DATA` $\rightarrow$ klik **Pulihkan Data Sekolah Sekarang**.
  - Sebelum menimpa database, sistem otomatis membuat **Snapshot Keamanan Pra-Restore**. Jika terjadi kekeliruan file backup, klik **Kembalikan Snapshot Pra-Restore** untuk membatalkan pemulihan.
- **Tab Audit Log Panitia**:
  - Pantau seluruh catatan tindakan sensitif (tambah waktu, buka/kunci sesi, penetapan susulan/remedial, buka/tutup pembahasan, ubah white-label, backup/restore).
  - Saring berdasarkan kategori, peran pelaku, atau kata kunci, lalu klik **Ekspor Log Excel** untuk dokumentasi laporan panitia.

## 1.10 Integrasi API Google & Multi-AI *(Opsional)*
Menu: **API Google & AI** *(Khusus Admin)*
- Atur perutean model AI (Gemini, OpenAI, Anthropic, Groq, DeepSeek, OpenRouter) untuk tugas pembuatan soal, saran koreksi esai, dan AI Proctoring.
- Buat API Key baca-saja untuk menarik data jadwal dan nilai ke Google Sheets atau LMS sekolah.

---

# Bagian 2: Panduan Guru Mata Pelajaran & Proktor Ruang

1. **Menyusun Soal**: Buka menu **1. Bank Soal**, buat bank soal mata pelajaran Anda, ketik soal atau impor dari Excel/Word, lalu koordinasikan dengan Admin atau jadwalkan langsung di **2. Manajemen Ujian**.
2. **Mengawasi Ruang Ujian**:
   - Buka **3. Pemantauan Live**, saring sesuai ujian/kelas/ruang yang Anda awasi.
   - Jika siswa melapor layar terkunci karena tidak sengaja keluar tab, verifikasi kondisi fisiknya lalu klik **Buka Kunci**.
   - Jika satu ruang mengalami gangguan teknis, gunakan **Tambah Waktu per Ruang** agar semua peserta mendapat kompensasi waktu adil yang tercatat di Audit Log.
3. **Koreksi & Rekap Nilai**:
   - Buka **4. Nilai & Koreksi**, selesaikan koreksi soal esai (notifikasi nilai otomatis terkirim ke siswa).
   - Gunakan tab **Leger Nilai Gabungan (DKN)** untuk melihat peringkat dan ketuntasan kelas.
   - Aktifkan **Pembahasan Siswa** pada ujian Anda setelah semua kelas selesai ujian agar siswa dapat mengevaluasi kesalahan jawabannya.

---

# Bagian 3: Panduan Siswa / Peserta Ujian

## 3.1 Cara Masuk (Login)
- **Login NISN**: Ketik **NISN** pada kolom Username dan masukkan **Kata Sandi** yang tertera pada Kartu Peserta Ujian.
- **Login QR Kartu**: Klik tab **Scan / Token QR**, lalu pindai atau masukkan kode QR dari Kartu Peserta.

## 3.2 Memulai Ujian
1. Di halaman beranda siswa, periksa daftar **Jadwal Ujian Aktif**.
2. Jika Anda mendapat jadwal **Ujian Susulan** atau **Remedial**, panel khusus akan muncul di bagian atas beserta catatan dari panitia.
3. Klik **Mulai Ujian**. Jika ujian mewajibkan token, ketik **Token 6 Karakter** yang diberikan proktor ruang. Jika tanpa token, klik **Mulai Ujian Sekarang**.

## 3.3 Aturan Selama di Ruang Ujian
- **Tetap di Halaman Ujian**: Jangan berpindah tab browser, membuka aplikasi lain, atau menyalin teks soal. Pelanggaran dicatat otomatis dan dapat mengunci sesi jika melewati batas pelanggaran.
- **Navigasi Soal**: Gunakan daftar nomor soal di sisi layar untuk berpindah antar soal dan tandai **Ragu-Ragu** pada soal yang ingin diperiksa ulang.
- **Tambahan Waktu Otomatis**: Jika proktor memberikan tambahan waktu, banner informasi akan muncul di bagian atas dan sisa waktu Anda bertambah otomatis tanpa mengganggu jawaban.
- **Koneksi Internet Putus (Mode Offline-First)**: Jangan tutup browser atau panik bila Wi-Fi terputus. Jawaban tetap tersimpan di perangkat. Saat selesai, lembar jawaban dienkripsi (E2EE) dan masuk ke antrean sinkronisasi otomatis—begitu internet menyala kembali, hasil akan terkirim sendiri ke server.

## 3.4 Melihat Nilai & Pembahasan Soal
1. Buka bagian **Riwayat Nilai & Hasil Ujian** di Portal Siswa.
2. Setelah nilai keluar dan panitia/guru mengaktifkan izin pembahasan, tombol **Lihat Pembahasan** akan muncul pada ujian tersebut.
3. Klik **Lihat Pembahasan** untuk meninjau soal, jawaban Anda, poin per butir, dan kunci jawaban (bila diizinkan guru).

---

# Bagian 4: Pemecahan Masalah (Troubleshooting)

| Kendala | Penyebab Umum | Solusi Cepat |
| :--- | :--- | :--- |
| **Layar siswa terkunci (Locked)** | Siswa berpindah tab/aplikasi atau keluar dari mode layar penuh melebihi batas pelanggaran. | Proktor membuka menu **3. Pemantauan Live**, cari nama siswa, lalu klik **Buka Kunci** (atau tunggu Auto-Unlock bila diaktifkan). |
| **Siswa selesai ujian saat Wi-Fi mati** | Jaringan lokal/internet terputus sementara saat tombol Kumpulkan ditekan. | Biarkan halaman tetap terbuka atau buka kembali di perangkat yang sama saat internet pulih. Klik **Sinkronkan Sekarang** pada bilah status jaringan di bagian atas jika tidak tersinkron otomatis dalam beberapa detik. |
| **Siswa tidak melihat jadwal ujiannya** | Kelas siswa tidak sesuai dengan **Target Kelas** ujian, atau status ujian masih *Draft/Ditutup*. | Cek kelas siswa di **Akun, Siswa & Ruang** dan pastikan cocok dengan jenjang/kelas sasaran pada **2. Manajemen Ujian** (atau tetapkan lewat tab **Susulan & Remedial** jika ujian reguler sudah ditutup). |
| **Tombol "Lihat Pembahasan" belum muncul di akun siswa** | Panitia/guru belum membuka izin pembahasan untuk ujian tersebut (default terkunci demi keamanan soal). | Admin/Guru membuka menu **4. Nilai & Koreksi**, pilih ujian, lalu aktifkan sakelar **Izinkan Siswa Melihat Pembahasan**. |
| **Restore file backup ditolak sistem** | File `.json` terpotong saat diunduh, diubah manual isinya (checksum SHA-256 tidak cocok), atau tidak memiliki akun admin. | Gunakan file backup asli yang diunduh langsung dari menu **Backup & Audit Log** tanpa mengedit isinya secara manual. |
| **Perangkat siswa tidak memiliki kamera** | PC lab atau gawai siswa tidak dilengkapi webcam. | Admin/Guru dapat mematikan opsi **Kamera Pengawas** pada pengaturan jadwal ujian di menu **2. Manajemen Ujian**; proteksi Anti-Cheat browser tetap aktif menjaga ketertiban ujian. |
