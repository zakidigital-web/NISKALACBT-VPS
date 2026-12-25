import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  KeyRound,
  Lock,
  Play,
  Printer,
  QrCode,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  BookOpenCheck,
  RotateCcw,
  Trophy,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { tryGetBrowserGeolocation } from '../lib/geoHelper';
import {
  getPendingOutboxItems,
  removeOutboxItem,
  type QueuedSubmissionItem,
} from '../lib/offlineStore';
import { exportParticipantCardsPdf, type PdfPaperSize } from '../lib/exportReports';
import { useOnlineStatus } from '../hooks/usePWA';
import { StudentReviewModal } from './StudentReviewModal';
import type {
  Exam,
  LeaderboardEntry,
  NotificationItem,
  Question,
  StudentFollowupNotice,
  SubmissionRecord,
  UserProfile,
} from '../types/cbt';

interface StudentPortalProps {
  user: UserProfile;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onStartExamSession: (bundle: {
    sessionId: string;
    exam: Exam;
    questions: Question[];
    publicKeyPem: string;
    initialViolations: number;
    initialLocked: boolean;
    initialExtraMinutes?: number;
  }) => void;
  onSyncTriggerCountChange?: (count: number) => void;
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  user,
  notifications,
  onMarkAllRead,
  onStartExamSession,
  onSyncTriggerCountChange,
}) => {
  const isOnline = useOnlineStatus();
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [followups, setFollowups] = useState<StudentFollowupNotice[]>([]);
  const [pendingOutbox, setPendingOutbox] = useState<QueuedSubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);
  const [showQrCardModal, setShowQrCardModal] = useState(false);
  const [studentQrDataUrl, setStudentQrDataUrl] = useState<string>('');
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);
    if (newPassword.trim().length < 6) {
      setPasswordError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword.trim() !== confirmNewPassword.trim()) {
      setPasswordError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setChangingPassword(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword: newPassword.trim(),
        }),
      });
      setPasswordSuccess('Kata sandi Anda berhasil diubah.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      window.setTimeout(() => {
        setShowChangePasswordModal(false);
        setPasswordSuccess(null);
      }, 1200);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Gagal mengubah kata sandi.');
    } finally {
      setChangingPassword(false);
    }
  };

  useEffect(() => {
    if (user.qrCodeToken) {
      void QRCode.toDataURL(user.qrCodeToken, { width: 220, margin: 1 }).then(setStudentQrDataUrl);
    }
  }, [user.qrCodeToken]);

  // Token Modal state
  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Leaderboard modal state
  const [leaderboardExam, setLeaderboardExam] = useState<{
    id: string;
    title: string;
    subject: string;
  } | null>(null);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const handleOpenLeaderboard = async (examId: string, title: string, subject: string) => {
    setLeaderboardExam({ id: examId, title, subject });
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const res = await apiFetch<{ entries: LeaderboardEntry[] }>(
        `/api/exams/${examId}/leaderboard`
      );
      setLeaderboardEntries(res.entries || []);
    } catch (err) {
      setLeaderboardError(
        err instanceof Error ? err.message : 'Leaderboard belum dibuka oleh panitia.'
      );
      setLeaderboardEntries([]);
    } finally {
      setLeaderboardLoading(false);
    }
  };

  const upperClass = (user.className || '').trim().toUpperCase();
  const studentGradeLevel =
    upperClass.startsWith('SD') ||
    upperClass.includes('TRYOUT') ||
    upperClass.startsWith('VI-') ||
    upperClass === 'VI' ||
    upperClass.startsWith('6')
      ? 'Tryout SD'
      : upperClass.startsWith('VII-') || upperClass === 'VII'
        ? 'Kelas VII'
        : upperClass.startsWith('VIII-') || upperClass === 'VIII'
          ? 'Kelas VIII'
          : 'Kelas IX';

  const loadData = async () => {
    try {
      const [examsRes, subsRes, followupRes, outbox] = await Promise.all([
        isOnline ? apiFetch<{ exams: Exam[] }>('/api/exams') : Promise.resolve({ exams }),
        isOnline
          ? apiFetch<{ submissions: SubmissionRecord[] }>('/api/submissions')
          : Promise.resolve({ submissions }),
        isOnline
          ? apiFetch<{ followups: StudentFollowupNotice[] }>('/api/student/followups')
          : Promise.resolve({ followups }),
        getPendingOutboxItems(),
      ]);
      setExams(examsRes.exams);
      setSubmissions(subsRes.submissions);
      setFollowups(followupRes.followups || []);
      setPendingOutbox(outbox);
      onSyncTriggerCountChange?.(outbox.length);
    } catch {
      const outbox = await getPendingOutboxItems();
      setPendingOutbox(outbox);
      onSyncTriggerCountChange?.(outbox.length);
    } finally {
      setLoading(false);
    }
  };

  const syncPendingOutbox = async () => {
    if (!isOnline) return;
    const items = await getPendingOutboxItems();
    if (items.length === 0) return;

    setSyncing(true);
    let syncedCount = 0;
    for (const item of items) {
      try {
        await apiFetch(`/api/sessions/${item.sessionId}/submit-encrypted`, {
          method: 'POST',
          body: JSON.stringify({
            envelope: item.envelope,
            syncedFromOffline: true,
          }),
        });
        await removeOutboxItem(item.sessionId);
        syncedCount++;
      } catch {
        // Keep in outbox for next retry
      }
    }
    setSyncing(false);
    if (syncedCount > 0) {
      setSyncBanner(
        `${syncedCount} paket hasil ujian terenkripsi E2EE berhasil disinkronkan otomatis ke server.`
      );
      await loadData();
    }
  };

  useEffect(() => {
    void loadData();
  }, [isOnline]);

  // Auto-sync when connectivity comes back online!
  useEffect(() => {
    if (isOnline && pendingOutbox.length > 0 && !syncing) {
      void syncPendingOutbox();
    }
  }, [isOnline, pendingOutbox.length]);

  const submittedExamIds = new Set(submissions.map((s) => s.examId));
  const queuedExamTitles = new Set(pendingOutbox.map((p) => p.examTitle));
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleOpenExamModal = (exam: Exam) => {
    setSelectedExam(exam);
    setTokenInput('');
    setStartError(null);
  };

  const handleConfirmStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam) return;
    // Trigger fullscreen immediately within user gesture before async fetch
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
    setStarting(true);
    setStartError(null);
    try {
      const ua = navigator.userAgent || '';
      const os = /iPhone/i.test(ua)
        ? 'iPhone (iOS)'
        : /iPad/i.test(ua)
          ? 'iPad (iPadOS)'
          : /Android/i.test(ua)
            ? 'Android'
            : /Windows/i.test(ua)
              ? 'Windows'
              : /Mac OS X|Macintosh/i.test(ua)
                ? 'macOS'
                : /CrOS/i.test(ua)
                  ? 'Chromebook'
                  : /Linux/i.test(ua)
                    ? 'Linux'
                    : navigator.platform || 'Perangkat Web';

      const navWithBrave = navigator as Navigator & {
        brave?: { isBrave?: () => Promise<boolean> };
      };
      const isBrave = navWithBrave.brave?.isBrave
        ? await navWithBrave.brave.isBrave().catch(() => false)
        : false;

      const browserMatch = (re: RegExp) => {
        const m = ua.match(re);
        return m?.[1] ? ` ${m[1].split('.')[0]}` : '';
      };

      let browser = 'Browser Web';
      if (isBrave) browser = `Brave${browserMatch(/Chrome\/([\d.]+)/)}`;
      else if (/EdgA?|EdgiOS/i.test(ua)) browser = `Edge${browserMatch(/Edg(?:A|iOS)?\/([\d.]+)/)}`;
      else if (/OPR|Opera/i.test(ua)) browser = `Opera${browserMatch(/(?:OPR|Opera)\/([\d.]+)/)}`;
      else if (/SamsungBrowser/i.test(ua))
        browser = `Samsung Internet${browserMatch(/SamsungBrowser\/([\d.]+)/)}`;
      else if (/MiuiBrowser/i.test(ua))
        browser = `MiuiBrowser${browserMatch(/MiuiBrowser\/([\d.]+)/)}`;
      else if (/Firefox|FxiOS/i.test(ua))
        browser = `Firefox${browserMatch(/(?:Firefox|FxiOS)\/([\d.]+)/)}`;
      else if (/CriOS/i.test(ua)) browser = `Chrome${browserMatch(/CriOS\/([\d.]+)/)}`;
      else if (/Chrome\//i.test(ua) && !/Edg/i.test(ua))
        browser = `Chrome${browserMatch(/Chrome\/([\d.]+)/)}`;
      else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua))
        browser = `Safari${browserMatch(/Version\/([\d.]+)/)}`;

      const deviceInfo = `${os} · ${browser}`;
      const location = await tryGetBrowserGeolocation(5000);
      const tokenRequired = selectedExam.requireToken !== false;
      const res = await apiFetch<{
        session: {
          id: string;
          violationsCount: number;
          status: string;
          extraMinutes?: number;
        };
        exam: Exam;
        questions: Question[];
        publicKeyPem: string;
      }>('/api/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          examId: selectedExam.id,
          token: tokenRequired ? tokenInput.trim().toUpperCase() : '',
          deviceInfo,
          location,
        }),
      });
      onStartExamSession({
        sessionId: res.session.id,
        exam: res.exam,
        questions: res.questions,
        publicKeyPem: res.publicKeyPem,
        initialViolations: res.session.violationsCount,
        initialLocked: res.session.status === 'locked',
        initialExtraMinutes: Number(res.session.extraMinutes || 0),
      });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Gagal memulai sesi ujian.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Student Profile Summary Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Peserta Ujian SMP · Kelas {user.className} · {user.room}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              Selamat Datang, {user.name}
            </h1>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              NISN: {user.nisnOrNip} · Kode Kartu QR: {user.qrCodeToken}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQrCardModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
              >
                <QrCode className="h-3.5 w-3.5" />
                Cetak / Simpan Kartu QR Permanen
              </button>
              <button
                type="button"
                onClick={() => {
                  setPasswordError(null);
                  setPasswordSuccess(null);
                  setShowChangePasswordModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Ubah Kata Sandi
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-6 border-t border-slate-100 pt-4 md:border-t-0 md:pt-0 text-sm">
            <div>
              <p className="text-xs text-slate-500">Ujian Tersedia</p>
              <p className="font-mono text-xl font-bold text-[#0F294D] tabular-nums">
                {exams.filter((e) => e.status === 'active').length}
              </p>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <p className="text-xs text-slate-500">Selesai Dinilai</p>
              <p className="font-mono text-xl font-bold text-[#15803D] tabular-nums">
                {submissions.length}
              </p>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <p className="text-xs text-slate-500">Notifikasi Baru</p>
              <p className="font-mono text-xl font-bold text-[#1D4ED8] tabular-nums">
                {unreadCount}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Sync Feedback or Pending Outbox */}
      {syncBanner && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm text-[#15803D]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0" />
            <span>{syncBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncBanner(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {pendingOutbox.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#B45309] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {pendingOutbox.length} Hasil Ujian Tersimpan Offline (Terenkripsi E2EE)
              </p>
              <p className="mt-0.5 text-xs text-slate-700">
                Paket jawaban aman di perangkat Anda dan akan diunggah otomatis begitu koneksi internet stabil kembali.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={syncPendingOutbox}
            disabled={!isOnline || syncing}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </button>
        </div>
      )}

      {/* Main 2-Column Content: Active Exams + Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Exam Schedule & History */}
        <div className="lg:col-span-8 space-y-8">
          <section>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Jadwal Ujian Kelas {user.className}
                </h2>
                <p className="text-xs text-slate-500">
                  Menampilkan khusus ujian yang dijadwalkan untuk kelas {user.className} ({studentGradeLevel}) · Ujian kelas dan jenjang lain tidak ditampilkan.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-[#0F294D] tabular-nums shrink-0">
                {exams.length} jadwal kelas Anda
              </span>
            </div>

            {loading ? (
              <div className="mt-4 space-y-3">
                {[1, 2].map((n) => (
                  <div key={n} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
                ))}
              </div>
            ) : exams.length === 0 ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Belum ada jadwal ujian yang ditugaskan khusus untuk kelas{' '}
                <strong className="text-slate-700">{user.className}</strong> saat ini.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {exams.map((exam) => {
                  const assignedFollowup = followups.find((f) => f.examId === exam.id);
                  const alreadyDone = submittedExamIds.has(exam.id) && !assignedFollowup;
                  const isQueuedOffline = queuedExamTitles.has(exam.title);
                  const isClosedOrDraft = exam.status !== 'active' && !assignedFollowup;
                  return (
                    <div
                      key={exam.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="text-xs text-slate-500">
                          <span className="font-semibold text-[#0F294D]">{exam.gradeLevel}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{exam.subject}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{exam.sessionSlot || 'Sesi 1'}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">{exam.questionCount || 0} soal</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">
                            {exam.durationMinutes + (assignedFollowup?.extraMinutes || 0)} menit
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">KKM {exam.kkm}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {exam.isSimulation && (
                            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#1D4ED8]">
                              Simulasi / Uji Perangkat
                            </span>
                          )}
                          <h3 className="text-base font-semibold text-slate-900">{exam.title}</h3>
                        </div>
                        {assignedFollowup && (
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#B45309]">
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {assignedFollowup.attemptType === 'remedial'
                                ? `Kesempatan Remedial #${assignedFollowup.attemptNumber}`
                                : 'Akses Ujian Susulan Dibuka'}
                              {assignedFollowup.followupNote ? ` · ${assignedFollowup.followupNote}` : ''}
                            </span>
                          </div>
                        )}
                        <p className="text-xs text-slate-500">
                          <span className="font-mono tabular-nums">
                            {new Date(exam.scheduledAt).toLocaleString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            WIB
                          </span>
                          {exam.roomAssignment && ` · ${exam.roomAssignment}`}
                          {exam.targetClasses && ` · Kelas ${exam.targetClasses}`}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5 text-[#1D4ED8]" />
                            {exam.proctoringEnabled === false
                              ? `Anti-Cheat Browser (${exam.maxViolations}x)`
                              : exam.aiProctoringEnabled === false
                                ? `Kamera Pengawas Non-AI (${exam.maxViolations}x)`
                                : `Kamera + AI Proctoring (${exam.maxViolations}x)`}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <KeyRound className="h-3.5 w-3.5 text-[#0F294D]" />
                            {exam.requireToken === false ? (
                              <span className="font-semibold text-[#15803D]">
                                Masuk Langsung (Tanpa Token)
                              </span>
                            ) : (
                              'Wajib Token Ujian'
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Lock className="h-3.5 w-3.5 text-[#0F294D]" />
                            Enkripsi E2EE
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-start sm:items-end gap-2">
                        {exam.showLeaderboard && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleOpenLeaderboard(exam.id, exam.title, exam.subject)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                          >
                            <Trophy className="h-3.5 w-3.5 text-amber-600" />
                            Leaderboard
                          </button>
                        )}
                        {alreadyDone ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D]">
                            <CheckCircle2 className="h-4 w-4" />
                            Selesai Dikumpulkan
                          </div>
                        ) : isQueuedOffline ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                            <Clock className="h-4 w-4" />
                            Menunggu Sinkronisasi
                          </div>
                        ) : isClosedOrDraft ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                            <Clock className="h-4 w-4" />
                            {exam.status === 'draft' ? 'Belum Dibuka' : 'Sesi Ditutup'}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenExamModal(exam)}
                            className="inline-flex items-center justify-center gap-2 rounded-xl sm:rounded-lg bg-[#1D4ED8] px-4 min-h-[44px] text-xs font-semibold text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer w-full sm:w-auto"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {assignedFollowup
                              ? assignedFollowup.attemptType === 'remedial'
                                ? 'Mulai Remedial'
                                : 'Mulai Susulan'
                              : 'Masuk Ujian'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Student Grade History (Mobile Stacked Cards + Desktop Table) */}
          <section>
            <h2 className="text-lg font-bold text-slate-900">Riwayat Nilai & Verifikasi E2EE</h2>
            {submissions.length === 0 ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Belum ada hasil penilaian yang diunggah. Setelah Anda menyelesaikan ujian, nilai dan status KKM akan tampil di sini.
              </div>
            ) : (
              <>
                {/* Mobile Card List (No cramped horizontal scroll) */}
                <div className="mt-4 md:hidden space-y-3">
                  {submissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-slate-900">{sub.examSubject}</p>
                          <p className="text-xs text-slate-500 line-clamp-1">{sub.examTitle}</p>
                        </div>
                        <div className="text-right shrink-0">
                          {sub.showScoreToStudent === false ? (
                            <p className="text-xs font-semibold text-slate-500">
                              Nilai Disembunyikan
                            </p>
                          ) : (
                            <>
                              <p className="font-mono text-xl font-bold text-[#0F294D] tabular-nums">
                                {sub.percentage}
                              </p>
                              <p className="text-[11px] font-semibold">
                                {!sub.essayGraded ? (
                                  <span className="text-[#B45309]">Menunggu Esai</span>
                                ) : sub.passedKkm ? (
                                  <span className="text-[#15803D]">Tuntas KKM</span>
                                ) : (
                                  <span className="text-[#B91C1C]">Remedial</span>
                                )}
                              </p>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 border-t border-slate-100 pt-2">
                        <span className="font-mono tabular-nums">
                          {sub.showScoreToStudent === false
                            ? 'Skor disembunyikan panitia'
                            : `Obj: ${sub.objectiveScore} · Esai: ${sub.essayGraded ? sub.essayScore : '-'}`}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                          <FileCheck2 className="h-3.5 w-3.5" />
                          E2EE Verified
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                        <span
                          className={`rounded px-2 py-0.5 font-semibold ${
                            (sub.violationsCount || 0) === 0
                              ? 'bg-emerald-50 text-[#15803D]'
                              : 'bg-amber-50 text-[#B45309]'
                          }`}
                        >
                          Pelanggaran: {sub.violationsCount ?? 0}/{sub.maxViolations ?? 3}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          Reset: {sub.lockCount ?? 0}x
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                          Integritas: {sub.integrityScore ?? 100}/100
                        </span>
                      </div>
                      {sub.teacherFeedback && (
                        <p className="text-xs text-slate-700 bg-[#F8FAFC] rounded-lg p-2.5">
                          Catatan Guru: &ldquo;{sub.teacherFeedback}&rdquo;
                        </p>
                      )}
                      {sub.allowStudentReview && (
                        <button
                          type="button"
                          onClick={() => setReviewSubmissionId(sub.id)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                        >
                          <BookOpenCheck className="h-3.5 w-3.5" />
                          Lihat Pembahasan Soal
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="mt-4 hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Ujian & Mata Pelajaran</th>
                        <th className="px-4 py-3 text-right">Objektif</th>
                        <th className="px-4 py-3 text-right">Esai</th>
                        <th className="px-4 py-3 text-right">Nilai Akhir</th>
                        <th className="px-4 py-3">Status KKM</th>
                        <th className="px-4 py-3">Integritas E2EE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {submissions.map((sub) => (
                        <tr key={sub.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-slate-900">{sub.examSubject}</p>
                            <p className="text-xs text-slate-500">{sub.examTitle}</p>
                            {sub.teacherFeedback && (
                              <p className="mt-1 text-xs text-slate-700">
                                Catatan Guru: &ldquo;{sub.teacherFeedback}&rdquo;
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                            {sub.showScoreToStudent === false ? '—' : sub.objectiveScore}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                            {sub.showScoreToStudent === false
                              ? '—'
                              : sub.essayGraded
                                ? sub.essayScore
                                : 'Menunggu'}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-base font-bold text-[#0F294D] tabular-nums">
                            {sub.showScoreToStudent === false ? '—' : sub.percentage}
                          </td>
                          <td className="px-4 py-3.5">
                            {sub.showScoreToStudent === false ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                                Disembunyikan Panitia
                              </span>
                            ) : !sub.essayGraded ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                                <Clock className="h-3.5 w-3.5" />
                                Menunggu Esai
                              </span>
                            ) : sub.passedKkm ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Tuntas (KKM {sub.examKkm})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C]">
                                <AlertCircle className="h-3.5 w-3.5" />
                                Remedial (KKM {sub.examKkm})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600">
                            <div className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                              <FileCheck2 className="h-3.5 w-3.5" />
                              Terverifikasi
                            </div>
                            <p className="font-mono text-[11px] text-slate-400">
                              SHA256: {sub.e2eeDigest.slice(0, 12)}…
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  (sub.violationsCount || 0) === 0
                                    ? 'bg-emerald-50 text-[#15803D]'
                                    : 'bg-amber-50 text-[#B45309]'
                                }`}
                              >
                                Pelanggaran {sub.violationsCount ?? 0}/{sub.maxViolations ?? 3}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                                Reset {sub.lockCount ?? 0}x
                              </span>
                            </div>
                            {sub.allowStudentReview && (
                              <button
                                type="button"
                                onClick={() => setReviewSubmissionId(sub.id)}
                                className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-[#1D4ED8] bg-[#EFF6FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                              >
                                <BookOpenCheck className="h-3 w-3" />
                                Lihat Pembahasan
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>

        {/* Right: Automatic Student Notification Center */}
        <aside className="lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="text-base font-bold text-slate-900">Notifikasi Penilaian</h2>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Tandai dibaca
                </button>
              )}
            </div>

            <div className="mt-3 divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Belum ada notifikasi. Anda akan otomatis menerima pemberitahuan begitu hasil ujian selesai diunggah.
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`py-3.5 ${!n.isRead ? 'bg-[#EFF6FF]/60 -mx-5 px-5' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{n.title}</span>
                      {!n.isRead && (
                        <span className="font-semibold text-[#1D4ED8] shrink-0">Baru</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">{n.message}</p>
                    <p className="mt-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      {new Date(n.createdAt).toLocaleString('id-ID')}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Pre-Exam Verification Modal (Token Required OR Optional Direct Entry) */}
      {selectedExam && (() => {
        const tokenRequired = selectedExam.requireToken !== false;
        const proctoringRule =
          selectedExam.proctoringEnabled === false
            ? 'Pengawasan kamera tidak diaktifkan, namun sistem Anti-Cheat browser tetap memantau perpindahan tab dan upaya menyalin soal.'
            : selectedExam.aiProctoringEnabled === false
              ? 'Kamera pengawas aktif untuk pemantauan langsung oleh proktor (tanpa analisis AI). Jangan berpindah tab atau menyalin soal.'
              : 'Kamera AI Proctoring akan memantau secara berkala. Jangan berpindah tab, membuka aplikasi lain, atau menyalin soal.';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-medium text-[#1D4ED8]">
                Verifikasi Pra-Ujian · {selectedExam.subject}
              </p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">{selectedExam.title}</h3>

              <div className="mt-4 space-y-2 rounded-lg bg-[#F8FAFC] p-3.5 text-xs text-slate-600 border border-slate-200">
                <p>
                  <strong>Aturan Keamanan:</strong> {proctoringRule} Pelanggaran ke-
                  {selectedExam.maxViolations} akan mengunci sesi otomatis.
                </p>
                {tokenRequired ? (
                  <p>
                    <strong>Token Demo Ujian Ini:</strong>{' '}
                    <span className="font-mono font-bold text-[#0F294D]">{selectedExam.token}</span>
                  </p>
                ) : (
                  <p className="text-[#15803D] font-medium">
                    <strong>Masuk Tanpa Token (Opsional):</strong> Terverifikasi atas nama{' '}
                    <span className="font-semibold text-[#0F294D]">{user.name}</span> (NISN{' '}
                    <span className="font-mono">{user.nisnOrNip}</span> · Kelas{' '}
                    <span className="font-semibold">{user.className}</span>) sesuai jadwal aktif.
                  </p>
                )}
              </div>

              <form onSubmit={handleConfirmStart} className="mt-4 space-y-4">
                {tokenRequired && (
                  <div>
                    <label htmlFor="exam-token" className="block text-xs font-semibold text-slate-700">
                      Masukkan Token Ujian (6 Karakter)
                    </label>
                    <div className="relative mt-1.5">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="exam-token"
                        type="text"
                        value={tokenInput}
                        onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                        placeholder={selectedExam.token}
                        className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-3.5 font-mono text-sm uppercase tracking-widest text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                        required
                      />
                    </div>
                  </div>
                )}

                {startError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#B91C1C]">
                    {startError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedExam(null)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={starting}
                    className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                  >
                    {starting
                      ? 'Mengunduh Paket Terenkripsi...'
                      : tokenRequired
                        ? 'Verifikasi & Mulai Ujian'
                        : 'Mulai Ujian Sekarang'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {reviewSubmissionId && (
        <StudentReviewModal
          submissionId={reviewSubmissionId}
          onClose={() => setReviewSubmissionId(null)}
        />
      )}

      {showQrCardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F294D]">
                Kartu Peserta QR Permanen
              </h3>
              <button
                type="button"
                onClick={() => setShowQrCardModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 text-center space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#0F294D]">
                Kartu Login Peserta CBT
              </p>
              {studentQrDataUrl && (
                <img
                  src={studentQrDataUrl}
                  alt={`QR ${user.name}`}
                  className="mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-2"
                />
              )}
              <p className="text-sm font-bold text-slate-900">{user.name}</p>
              <p className="font-mono text-xs text-slate-600">
                User / Sandi Awal: {user.nisnOrNip || user.username} · Kelas {user.className} · {user.room}
              </p>
              <p className="font-mono text-xs font-bold text-[#1D4ED8]">{user.qrCodeToken}</p>
              <p className="text-[11px] text-slate-500">
                Berlaku untuk seluruh ujian & simulasi (tidak perlu cetak ulang per ujian).
              </p>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={studentQrDataUrl}
                download={`kartu-qr-${user.nisnOrNip || user.username}.png`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh PNG
              </a>
              <button
                type="button"
                onClick={() => {
                  const permanentCardExam: Exam = {
                    id: 'permanent-qr-card',
                    title: 'KARTU PESERTA CBT PERMANEN',
                    subject: 'Semua Mata Pelajaran & Simulasi',
                    gradeLevel: user.className || 'SMP',
                    durationMinutes: 60,
                    kkm: 75,
                    token: '-',
                    status: 'active',
                    maxViolations: 3,
                    shuffleQuestions: false,
                    proctoringEnabled: false,
                    requireToken: false,
                    scheduledAt: new Date().toISOString(),
                    createdBy: user.id,
                  };
                  void exportParticipantCardsPdf([user], permanentCardExam, undefined, undefined, 'A4' as PdfPaperSize);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Kartu (PDF)
              </button>
            </div>
          </div>
        </div>
      )}
      {showChangePasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleChangeOwnPassword}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F294D]">
                Ubah Kata Sandi Akun
              </h3>
              <button
                type="button"
                onClick={() => setShowChangePasswordModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {passwordError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#B91C1C]">
                {passwordError}
              </div>
            )}
            {passwordSuccess && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-[#15803D]">
                {passwordSuccess}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kata Sandi Saat Ini
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Masukkan kata sandi saat ini (awal: NISN)"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kata Sandi Baru (Minimal 6 karakter)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan kata sandi baru..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Konfirmasi Kata Sandi Baru
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Ketik ulang kata sandi baru..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowChangePasswordModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={changingPassword}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                {changingPassword ? 'Menyimpan...' : 'Simpan Sandi Baru'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Leaderboard Tryout Modal */}
      {leaderboardExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-gradient-to-r from-amber-50 to-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <Trophy className="h-5 w-5 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#0F294D] truncate">
                    Leaderboard · {leaderboardExam.title}
                  </h3>
                  <p className="text-xs text-slate-500">{leaderboardExam.subject}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLeaderboardExam(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {leaderboardLoading ? (
                <p className="py-8 text-center text-sm text-slate-500">Memuat peringkat...</p>
              ) : leaderboardError ? (
                <p className="py-8 text-center text-sm text-[#B91C1C]">{leaderboardError}</p>
              ) : leaderboardEntries.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Belum ada peserta yang selesai mengerjakan tryout ini.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 w-14 text-center">Rank</th>
                        <th className="px-3 py-2.5">Nama Peserta</th>
                        <th className="px-3 py-2.5">Kelas</th>
                        <th className="px-3 py-2.5 text-right">Nilai</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboardEntries.map((entry) => (
                        <tr
                          key={entry.studentId}
                          className={entry.isMe ? 'bg-blue-50/70 font-semibold' : 'hover:bg-slate-50/70'}
                        >
                          <td className="px-3 py-2.5 text-center font-mono font-bold">
                            #{entry.rank}
                          </td>
                          <td className="px-3 py-2.5 text-slate-900">
                            {entry.studentName}{' '}
                            {entry.isMe && (
                              <span className="ml-1 rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Anda
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">{entry.studentClass}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-[#0F294D]">
                            {entry.finalScore}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
