import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Lock,
  MonitorCheck,
  RotateCcw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import type { UserRole } from '../types/cbt';

export type GuideNavTarget =
  | 'academic'
  | 'orchestrator'
  | 'monitor'
  | 'analytics'
  | 'bank'
  | 'documents'
  | 'ai_integration';

interface CbtStepByStepGuideProps {
  defaultRole?: UserRole | 'cross_grade';
  onNavigateSection?: (section: GuideNavTarget) => void;
  compact?: boolean;
}

interface GuideStep {
  id: string;
  title: string;
  detail: string;
  tip: string;
  actionLabel?: string;
  targetSection?: GuideNavTarget;
}

interface GuideTrack {
  id: 'cross_grade' | 'admin' | 'teacher' | 'student';
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  steps: GuideStep[];
}

const GUIDE_TRACKS: GuideTrack[] = [
  {
    id: 'cross_grade',
    label: 'Manajemen & Ujian Serentak',
    subtitle: 'Alur lengkap ujian satuan per kelas maupun ujian serentak PTS/PAS Kelas VII, VIII, dan IX dari impor peserta hingga arsip.',
    icon: Layers,
    steps: [
      {
        id: 'cg-1',
        title: 'Impor Data Siswa via Excel & Sesuaikan Rombel Otomatis',
        detail:
          'Buka menu Data Akun & Kelas -> unduh Template Excel Siswa -> unggah daftar peserta Kelas VII, VIII, dan IX. Sistem otomatis menormalisasi nama kelas (misal 7C menjadi VII-C) dan membuat rombel baru yang belum terdaftar.',
        tip: 'Centang opsi "Perbarui data & sesuaikan kelas otomatis" saat kenaikan kelas massal agar NISN lama otomatis pindah ke kelas baru tanpa duplikasi akun.',
        actionLabel: 'Buka Data Akun & Kelas',
        targetSection: 'academic',
      },
      {
        id: 'cg-2',
        title: 'Siapkan Paket Soal Dulu di Bank Soal (Word + Gambar/Equation, Excel, atau AI)',
        detail:
          'Buka menu 1. Bank Soal -> buat Paket Soal baru (nama, mapel, jenjang) lalu isi butir soal PG, PGK, BS, JD, dan ES via impor Microsoft Word (.docx) lengkap gambar & Equation, Excel, manual, atau AI Generator.',
        tip: 'Setelah paket soal siap, klik tombol "Jadwalkan Ujian" langsung dari Bank Soal agar tidak perlu memilih ulang. Paket soal yang sudah dipakai juga bisa diarsipkan.',
        actionLabel: 'Buka Bank Soal',
        targetSection: 'bank',
      },
      {
        id: 'cg-3',
        title: 'Jadwalkan Ujian dengan Memilih Paket Soal yang Sudah Jadi',
        detail:
          'Buka menu 2. Manajemen Ujian -> klik "+ Jadwalkan Ujian". Pilih Paket Soal yang sudah dibuat (baik untuk Ujian Satuan per kelas maupun Paket Serentak Kelas VII–IX) — seluruh butir soal otomatis terpasang tanpa perlu mengisi soal ulang.',
        tip: 'Satu Paket Soal dapat dipakai ulang untuk beberapa kelas/sesi berbeda sekaligus mengatur opsi Token (Wajib / Tanpa Token) dan Kamera (AI / Non-AI / Tanpa Kamera).',
        actionLabel: 'Buka Manajemen Ujian',
        targetSection: 'orchestrator',
      },
      {
        id: 'cg-4',
        title: 'Cetak Kartu Peserta QR per Ruang (Kapasitas) & Berita Acara',
        detail:
          'Buka menu Kartu QR, Hadir & Berita Acara, tentukan kapasitas maksimal per ruang (misal 20 atau 30 siswa), lalu unduh Kartu Peserta QR, Daftar Hadir, dan Berita Acara yang otomatis sinkron dengan pembagian ruang tersebut.',
        tip: 'Siswa cukup memasukkan kode QR pada kartu untuk login cepat di komputer lab maupun HP tanpa risiko salah ketik NISN.',
        actionLabel: 'Buka Administrasi Cetak',
        targetSection: 'documents',
      },
      {
        id: 'cg-5',
        title: 'Aktifkan Ujian, Pantau Cloud Live & Siarkan Pengumuman',
        detail:
          'Klik "Aktifkan" pada kartu ujian (atau "Aktifkan Serentak" pada tab Kendali Serentak) saat bel berbunyi. Pantau progres siswa, deteksi kamera, dan fitur Buka Kunci massal/otomatis di Pemantauan Cloud Live.',
        tip: 'Gunakan fitur "Siarkan Pengumuman" di tab Kendali Serentak untuk mengirim pengingat sisa waktu serentak ke seluruh layar peserta.',
        actionLabel: 'Buka Pemantauan Live',
        targetSection: 'monitor',
      },
      {
        id: 'cg-6',
        title: 'Tutup Serentak, Koreksi Esai & Ekspor Laporan / Google Sheets',
        detail:
          'Setelah waktu berakhir, tutup sesi gelombang. Guru mengoreksi soal esai (memicu notifikasi nilai otomatis ke siswa), lalu ekspor Berita Acara PDF, Rekap Excel/PDF, atau tarik data langsung ke Google Sheets via REST API v1.',
        tip: 'Hasil siswa yang sempat offline akan tetap otomatis tersinkronkan ke server melalui antrean terenkripsi E2EE saat koneksi kembali normal.',
        actionLabel: 'Buka Analitik & Nilai',
        targetSection: 'analytics',
      },
    ],
  },
  {
    id: 'admin',
    label: 'Alur Admin & Proktor',
    subtitle: 'Operasional impor siswa Excel, penjadwalan anti-bentrok, pengawasan AI Proctoring, hingga integrasi API Google & AI.',
    icon: MonitorCheck,
    steps: [
      {
        id: 'ad-1',
        title: 'Kelola Siswa, Guru, Admin & Rombel di Data Akun & Kelas',
        detail:
          'Di menu Data Akun & Kelas, unggah daftar siswa melalui "Impor Excel Siswa", tambahkan akun guru, atau ubah kata sandi seluruh akun. Setiap peserta baru langsung memperoleh Kode Kartu QR unik dan otomatis masuk ke rombel yang sesuai.',
        tip: 'Kolom kelas di Excel cukup ditulis seperti 7C, VII-C, 8B, atau IX-A — sistem otomatis menormalisasi format dan membuat kelas baru jika belum tersedia.',
        actionLabel: 'Kelola Akun & Kelas',
        targetSection: 'academic',
      },
      {
        id: 'ad-2',
        title: 'Kelola Semua Jadwal, Token Opsional, AI Proctoring & Arsip Ujian',
        detail:
          'Buka menu Manajemen Ujian untuk membuat ujian satuan atau paket serentak dengan deteksi bentrok otomatis. Ujian yang sudah selesai dapat dipindahkan ke tab Arsip agar tidak memenuhi daftar aktif.',
        tip: 'Gunakan tombol "Isi Soal" langsung dari kartu ujian untuk melompat ke Bank Soal paket tersebut tanpa mencari ulang.',
        actionLabel: 'Buka Manajemen Ujian',
        targetSection: 'orchestrator',
      },
      {
        id: 'ad-3',
        title: 'Konfigurasi Integrasi API Google Gemini, AI Lain & Google Sheets',
        detail:
          'Buka menu Integrasi API Google & AI untuk memilih provider AI (Google Gemini, OpenAI, Anthropic Claude, Groq, DeepSeek, OpenRouter, atau endpoint AI kustom) bagi AI Proctoring Vision, Generator Soal, dan Koreksi Esai, lalu klik "Uji Koneksi".',
        tip: 'Terbitkan X-API-Key pada panel Google Sheets / Apps Script untuk menarik jadwal dan hasil nilai E2EE secara otomatis ke spreadsheet sekolah.',
        actionLabel: 'Buka Integrasi Google & AI',
        targetSection: 'ai_integration',
      },
      {
        id: 'ad-4',
        title: 'Pantau Live Cloud & Tangani Sesi Terkunci (Pelanggaran 3/3)',
        detail:
          'Awasi seluruh peserta melalui Pemantauan Cloud Live. Pelanggaran 1–2 menampilkan peringatan di layar siswa, sedangkan pelanggaran ke-3 mengunci sesi otomatis. Klik "Buka Kunci" setelah verifikasi lapangan agar siswa dapat melanjutkan tanpa kehilangan jawaban.',
        tip: 'Klik ikon kamera pada baris peserta untuk memeriksa bukti snapshot AI Proctoring sebelum mengirim peringatan atau membuka kunci.',
        actionLabel: 'Buka Pemantauan Live',
        targetSection: 'monitor',
      },
      {
        id: 'ad-5',
        title: 'Terbitkan Kartu QR, Daftar Hadir & Berita Acara PDF',
        detail:
          'Unduh Kartu Peserta QR sebelum ujian dan terbitkan Daftar Hadir serta Berita Acara Pelaksanaan Ujian (PDF siap tanda tangan) segera setelah sesi selesai.',
        tip: 'Berita Acara otomatis merangkum jumlah peserta hadir, selesai, insiden pengawasan, dan verifikasi keamanan E2EE.',
        actionLabel: 'Buka Berkas Cetak',
        targetSection: 'documents',
      },
    ],
  },
  {
    id: 'teacher',
    label: 'Alur Guru Mata Pelajaran',
    subtitle: 'Penyusunan 5 tipe soal SMP ber-rumus via Word (.docx) Equation, Excel, AI Generator, hingga koreksi esai.',
    icon: BookOpenCheck,
    steps: [
      {
        id: 'tc-1',
        title: 'Pilih Paket Ujian & Unduh Template Word (.docx) + Equation',
        detail:
          'Masuk ke Bank Soal & AI Generator, pilih paket ujian mata pelajaran Anda, lalu buka tab "Impor / Ekspor Word & Excel". Unduh "Template Contoh Word (.docx)" yang sudah memuat contoh lengkap 5 tipe soal dan rumus Matematika/IPA.',
        tip: 'Anda dapat langsung mengetik rumus menggunakan fitur bawaan Insert -> Equation di Microsoft Word tanpa harus menghafal kode LaTeX.',
        actionLabel: 'Buka Bank Soal',
        targetSection: 'bank',
      },
      {
        id: 'tc-2',
        title: 'Impor Soal dari Word (.docx), Excel, Manual, atau AI Generator',
        detail:
          'Unggah berkas Word (.docx) untuk melihat pratinjau rumus matematika/kimia yang dirender seketika. Anda juga dapat menambahkan soal manual dengan tombol sisip rumus cepat, impor Excel, atau membuat draf otomatis melalui AI Generator.',
        tip: 'Gunakan tombol "Ekspor Word (.docx)" kapan saja untuk mencadangkan atau membagikan bank soal ke rekan MGMP lengkap dengan Word Equation asli.',
        actionLabel: 'Impor / Ekspor Soal',
        targetSection: 'bank',
      },
      {
        id: 'tc-3',
        title: 'Koreksi Jawaban Esai & Publikasikan Nilai Otomatis ke Siswa',
        detail:
          'Masuk ke Analitik & Koreksi Esai. Soal objektif dinilai otomatis oleh mesin CBT, sementara peserta berstatus "Perlu Koreksi" dapat dinilai melalui tombol Koreksi Esai (tersedia Rekomendasi Skor AI sesuai rubrik).',
        tip: 'Saat menekan "Simpan Nilai & Kirim Notifikasi Siswa", nilai akhir dihitung terhadap KKM dan notifikasi langsung tampil di beranda siswa.',
        actionLabel: 'Buka Koreksi Esai',
        targetSection: 'analytics',
      },
      {
        id: 'tc-4',
        title: 'Evaluasi Analisis Butir Soal & Ekspor Rekap Excel / PDF',
        detail:
          'Tinjau tab Analisis Butir Soal untuk memantau Tingkat Kesukaran (Indeks P), Daya Pembeda (D), dan kualitas tiap butir soal (Baik / Evaluasi / Revisi), lalu ekspor laporan lengkap ke Excel (.xlsx) atau PDF.',
        tip: 'File ekspor Excel otomatis berisi 2 lembar kerja terpisah: Rekap Nilai & Status KKM Siswa serta Analisis Butir Soal.',
        actionLabel: 'Lihat Analitik & Ekspor',
        targetSection: 'analytics',
      },
    ],
  },
  {
    id: 'student',
    label: 'Alur Siswa (HP & Desktop) + Offline',
    subtitle: 'Panduan peserta ujian SMP yang nyaman di layar smartphone maupun komputer lab serta tahan putus internet.',
    icon: GraduationCap,
    steps: [
      {
        id: 'st-1',
        title: 'Masuk Portal dengan NISN atau Kode Kartu QR',
        detail:
          'Pada halaman Login, masukkan NISN dan kata sandi Anda, atau pilih tab "Kartu Peserta QR" lalu masukkan kode QR pada kartu peserta ujian Anda.',
        tip: 'Pastikan nama, kelas, dan ruang ujian pada header beranda siswa sudah sesuai sebelum memulai sesi.',
      },
      {
        id: 'st-2',
        title: 'Pilih Ujian Sesuai Kelas & Masuk (Dengan atau Tanpa Token)',
        detail:
          'Daftar ujian otomatis hanya menampilkan jadwal milik kelas Anda. Klik "Masuk Ujian" pada jadwal yang aktif; masukkan 6 karakter token jika diwajibkan, atau langsung mulai bila admin mengaktifkan mode tanpa token sesuai jadwal.',
        tip: 'Paket soal (termasuk gambar dan rumus matematika/IPA) langsung diunduh ke memori lokal perangkat agar lancar meski sinyal melemah.',
      },
      {
        id: 'st-3',
        title: 'Gunakan Navigasi Responsif HP / Desktop & Patuhi AI Proctoring',
        detail:
          'Di HP, Anda dapat menggeser layar kiri/kanan atau memakai bilah tombol bawah untuk berpindah nomor, membuka daftar soal, dan mengecek status kamera. Izinkan kamera dan hindari berpindah tab/aplikasi.',
        tip: 'Gunakan tombol A+/A- di kanan atas soal untuk memperbesar tulisan dan rumus agar lebih nyaman dibaca di layar HP.',
      },
      {
        id: 'st-4',
        title: 'Tetap Tenang Saat Koneksi Putus — Mode Offline & Enkripsi E2EE',
        detail:
          'Setiap pilihan jawaban tersimpan otomatis di perangkat (IndexedDB). Bila koneksi putus, selesaikan ujian seperti biasa lalu klik Selesai — jawaban akan dienkripsi E2EE (RSA-2048 + AES-256-GCM) ke antrean offline.',
        tip: 'Begitu internet stabil kembali, sistem otomatis menyinkronkan jawaban terenkripsi ke server tanpa perlu mengulang ujian.',
      },
      {
        id: 'st-5',
        title: 'Simpan Bukti SHA-256 & Cek Notifikasi Hasil Penilaian',
        detail:
          'Setelah terkumpul, simpan nomor bukti integritas SHA-256. Nilai objektif tercatat seketika dan notifikasi otomatis akan muncul di beranda saat guru selesai mengoreksi soal esai.',
        tip: 'Pantau panel "Notifikasi Penilaian" dan tabel "Riwayat Nilai" untuk melihat nilai akhir, status Tuntas KKM, dan catatan guru.',
      },
    ],
  },
];

const TROUBLESHOOTING_ITEMS = [
  {
    icon: ShieldAlert,
    problem: 'Layar siswa terkunci otomatis (Pelanggaran 3/3)',
    solution:
      'Proktor membuka Pemantauan Cloud Live, memilih tab Terkunci, memeriksa log/snapshot, lalu klik "Buka Kunci". Jawaban siswa tetap utuh dan layar terbuka kembali otomatis.',
  },
  {
    icon: WifiOff,
    problem: 'Koneksi internet sekolah putus saat ujian berlangsung',
    solution:
      'Siswa tidak perlu refresh atau keluar. Jawaban tersimpan otomatis di IndexedDB; saat selesai, amplop terenkripsi E2EE masuk antrean dan otomatis tersinkron saat internet pulih.',
  },
  {
    icon: FileText,
    problem: 'Rumus dari file Word tidak terbaca saat impor bank soal',
    solution:
      'Pastikan file disimpan dalam format Word modern (.docx), bukan .doc lama, dan rumus dibuat menggunakan fitur Insert -> Equation bawaan Word atau notasi $...$ seperti pada template resmi.',
  },
  {
    icon: FileSpreadsheet,
    problem: 'Kelas pada file Excel siswa belum tersedia di sistem',
    solution:
      'Tidak perlu membuat kelas manual terlebih dahulu. Cukup tulis nama kelas (misal 7C, VII-C, 8B, IX-A) di kolom kelas Excel — sistem otomatis menormalisasi dan membuat rombel barunya saat impor.',
  },
  {
    icon: Camera,
    problem: 'Izin kamera browser ditolak atau kamera tidak muncul',
    solution:
      'Klik ikon gembok di bilah alamat browser -> izinkan Kamera -> buka panel Kamera (tombol bawah di HP atau panel kanan di desktop) lalu klik "Aktifkan Kamera".',
  },
  {
    icon: Lock,
    problem: 'Siswa mendapat pesan token tidak cocok',
    solution:
      'Pastikan siswa memilih jadwal sesuai jenjangnya (Kelas VII, VIII, atau IX) dan menggunakan token 6 karakter terbaru yang tampil pada jadwal ujian aktif.',
  },
];

export const CbtStepByStepGuide: React.FC<CbtStepByStepGuideProps> = ({
  defaultRole = 'cross_grade',
  onNavigateSection,
  compact = false,
}) => {
  const initialTrack: GuideTrack['id'] =
    defaultRole === 'student'
      ? 'student'
      : defaultRole === 'teacher'
        ? 'teacher'
        : defaultRole === 'admin'
          ? 'cross_grade'
          : 'cross_grade';

  const [activeTrackId, setActiveTrackId] = useState<GuideTrack['id']>(initialTrack);
  const [completedStepIds, setCompletedStepIds] = useState<string[]>([]);
  const [expandedStepIds, setExpandedStepIds] = useState<string[]>(() => {
    const firstTrack = GUIDE_TRACKS.find((t) => t.id === initialTrack) || GUIDE_TRACKS[0];
    return firstTrack.steps[0] ? [firstTrack.steps[0].id] : [];
  });

  const activeTrack = GUIDE_TRACKS.find((t) => t.id === activeTrackId) || GUIDE_TRACKS[0];
  const doneInTrack = activeTrack.steps.filter((s) => completedStepIds.includes(s.id)).length;

  const toggleExpandStep = (stepId: string) => {
    setExpandedStepIds((prev) =>
      prev.includes(stepId) ? prev.filter((id) => id !== stepId) : [...prev, stepId]
    );
  };

  const handleSelectTrack = (trackId: GuideTrack['id']) => {
    setActiveTrackId(trackId);
    const track = GUIDE_TRACKS.find((t) => t.id === trackId);
    setExpandedStepIds(track?.steps[0] ? [track.steps[0].id] : []);
  };

  const toggleStep = (stepId: string) => {
    setCompletedStepIds((prev) =>
      prev.includes(stepId) ? prev.filter((id) => id !== stepId) : [...prev, stepId]
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#1D4ED8]">
              Panduan Operasional Resmi · Sistem CBT SMP Terpadu
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Panduan Step-by-Step Pelaksanaan CBT & Ujian Serentak
            </h1>
            <p className="mt-1 text-xs text-slate-500 max-w-2xl leading-relaxed">
              Tahapan terstruktur mulai dari impor data siswa Excel (penyesuaian kelas otomatis), impor soal Word (.docx) + Equation, penjadwalan anti-bentrok, integrasi API Google & AI, hingga pengerjaan responsif di HP/desktop.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-right">
              <p className="text-[11px] text-slate-500">Progres Ceklis Alur Ini</p>
              <p className="font-mono text-sm font-bold text-[#0F294D] tabular-nums">
                {doneInTrack} / {activeTrack.steps.length} Langkah
              </p>
            </div>
            {completedStepIds.length > 0 && (
              <button
                type="button"
                onClick={() => setCompletedStepIds([])}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="Reset ceklis panduan"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Role & Workflow Selector Tabs */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {GUIDE_TRACKS.map((track) => {
            const Icon = track.icon;
            const active = track.id === activeTrackId;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => handleSelectTrack(track.id)}
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0F294D] bg-[#0F294D] text-white'
                    : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:bg-white hover:border-slate-300'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-200' : 'text-[#1D4ED8]'}`} />
                <span className="text-xs font-semibold leading-snug">{track.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Track Subtitle & Ordered Steps */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">{activeTrack.label}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{activeTrack.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <button
              type="button"
              onClick={() => setExpandedStepIds(activeTrack.steps.map((s) => s.id))}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Buka Semua
            </button>
            <button
              type="button"
              onClick={() => setExpandedStepIds([])}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer"
            >
              Tutup Semua
            </button>
          </div>
        </div>

        <ol className="space-y-2.5">
          {activeTrack.steps.map((step, index) => {
            const checked = completedStepIds.includes(step.id);
            const isExpanded = expandedStepIds.includes(step.id);
            return (
              <li
                key={step.id}
                className={`rounded-xl border transition-colors ${
                  checked
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleStep(step.id)}
                      aria-label={`Tandai langkah ${index + 1} selesai`}
                      className="shrink-0 cursor-pointer text-slate-400 hover:text-[#1D4ED8]"
                    >
                      {checked ? (
                        <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpandStep(step.id)}
                      aria-expanded={isExpanded}
                      className="flex flex-1 items-center justify-between gap-2 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-bold text-[#1D4ED8] tabular-nums shrink-0">
                          LANGKAH {String(index + 1).padStart(2, '0')}
                        </span>
                        <h3
                          className={`text-sm font-bold ${
                            checked ? 'text-[#15803D] line-through' : 'text-slate-900'
                          }`}
                        >
                          {step.title}
                        </h3>
                      </div>
                      <span className="text-slate-400 shrink-0">
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-100 px-4 pb-4 pt-3 pl-12 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                        {step.detail}
                      </p>
                      <p className="text-xs text-slate-500">
                        <strong className="text-[#0F294D]">Tips Lapangan:</strong> {step.tip}
                      </p>
                    </div>

                    {onNavigateSection && step.targetSection && step.actionLabel && (
                      <button
                        type="button"
                        onClick={() => onNavigateSection(step.targetSection!)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D] hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer self-start"
                      >
                        {step.actionLabel}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* Field Troubleshooting Quick Reference */}
      {!compact && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-base font-bold text-slate-900">
            Penanganan Cepat Kendala Lapangan (Troubleshooting CBT)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Rujukan cepat bagi admin, guru, proktor, dan siswa jika menemui kendala teknis selama persiapan maupun pelaksanaan ujian.
          </p>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            {TROUBLESHOOTING_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.problem}
                  className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-1.5"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F294D]">
                    <Icon className="h-4 w-4 text-[#1D4ED8] shrink-0" />
                    <span>{item.problem}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.solution}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
