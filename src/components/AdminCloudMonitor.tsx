import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CheckSquare,
  Clock,
  KeyRound,
  Laptop,
  LockOpen,
  MapPin,
  MessageSquareWarning,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  StopCircle,
  Timer,
  X,
  Plus,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { AutoUnlockConfig, AutoUnlockMode, Exam, ExamSession, ProctoringLog } from '../types/cbt';

interface AdminCloudMonitorProps {
  exams: Exam[];
  selectedExamId: string;
  onSelectExam: (id: string) => void;
  initialGradeFilter?: string;
  onExamsChanged: () => void;
  wsConnected: boolean;
  liveEventCounter: number;
  latestWsSession?: ExamSession | null;
  latestWsLog?: ProctoringLog | null;
}

const EVENT_TYPE_BADGES: Record<string, { label: string; cls: string }> = {
  tab_switch: { label: 'Keluar Tab', cls: 'bg-amber-100 text-amber-800' },
  window_blur: { label: 'Pindah App', cls: 'bg-amber-100 text-amber-800' },
  split_screen_resize: { label: 'Split-Screen', cls: 'bg-orange-100 text-orange-800' },
  fullscreen_exit: { label: 'Keluar Fullscreen', cls: 'bg-orange-100 text-orange-800' },
  screenshot_shortcut: { label: 'Screenshot', cls: 'bg-red-100 text-red-800' },
  multi_tab_attempt: { label: 'Multi-Tab', cls: 'bg-red-100 text-red-800' },
  copy_paste_attempt: { label: 'Copy/Paste', cls: 'bg-amber-100 text-amber-800' },
  forbidden_shortcut: { label: 'Shortcut', cls: 'bg-amber-100 text-amber-800' },
  reset_session: { label: 'Reset Awal', cls: 'bg-blue-100 text-blue-800' },
  unlock: { label: 'Buka Kunci', cls: 'bg-emerald-100 text-emerald-800' },
  force_submit: { label: 'Hentikan', cls: 'bg-red-100 text-red-800' },
};

function formatCountdownMs(remainingMs: number): string {
  if (remainingMs <= 0) return 'Segera dibuka...';
  const totalSec = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AdminCloudMonitor: React.FC<AdminCloudMonitorProps> = ({
  exams,
  selectedExamId,
  onSelectExam,
  initialGradeFilter = 'all',
  onExamsChanged,
  wsConnected,
  liveEventCounter,
  latestWsSession,
  latestWsLog,
}) => {
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [logs, setLogs] = useState<ProctoringLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<string>(initialGradeFilter);
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'locked' | 'done'>('all');
  const [cameraGridView, setCameraGridView] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Bulk Unlock & Auto-Unlock state
  const [selectedLockedIds, setSelectedLockedIds] = useState<string[]>([]);
  const [bulkUnlocking, setBulkUnlocking] = useState(false);
  const [autoUnlockMode, setAutoUnlockMode] = useState<AutoUnlockMode>('manual');
  const [autoUnlockMinutes, setAutoUnlockMinutes] = useState<number>(0);
  const [customAutoUnlockInput, setCustomAutoUnlockInput] = useState<string>('5');
  const [logFilter, setLogFilter] = useState<'all' | 'anticheat' | 'critical'>('all');
  const [showMonitorSettings, setShowMonitorSettings] = useState(false);
  const [showIncidentPanel, setShowIncidentPanel] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [savingAutoUnlock, setSavingAutoUnlock] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [snapshotPreview, setSnapshotPreview] = useState<{
    studentName: string;
    summary: string;
    img: string;
  } | null>(null);
  const [warnTarget, setWarnTarget] = useState<ExamSession | null>(null);
  const [warnText, setWarnText] = useState(
    'Mohon tetap menghadap ke layar ujian dan hindari membuka tab atau aplikasi lain.'
  );

  // Extra Time modal state (individual session or bulk per exam room)
  const [extraTimeModal, setExtraTimeModal] = useState<
    { mode: 'session'; session: ExamSession } | { mode: 'room' } | null
  >(null);
  const [extraTimeRoom, setExtraTimeRoom] = useState<string>('ALL');
  const [extraTimeMinutes, setExtraTimeMinutes] = useState<number>(15);
  const [extraTimeReason, setExtraTimeReason] = useState<string>(
    'Penyesuaian teknis jaringan / listrik ruang ujian'
  );
  const [savingExtraTime, setSavingExtraTime] = useState(false);

  // Edit Live Session Progress Modal
  const [editSessionTarget, setEditSessionTarget] = useState<ExamSession | null>(null);
  const [editSessionForm, setEditSessionForm] = useState({
    status: 'in_progress',
    answeredCount: 0,
    violationsCount: 0,
    integrityScore: 100,
    extraMinutes: 0,
  });
  const [savingSessionEdit, setSavingSessionEdit] = useState(false);

  const openEditSessionModal = (ses: ExamSession) => {
    setEditSessionTarget(ses);
    setEditSessionForm({
      status: ses.status,
      answeredCount: ses.answeredCount,
      violationsCount: ses.violationsCount,
      integrityScore: ses.integrityScore,
      extraMinutes: ses.extraMinutes || 0,
    });
  };

  const handleSaveSessionEdit = async () => {
    if (!editSessionTarget) return;
    setSavingSessionEdit(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ session: ExamSession }>(
        `/api/admin/sessions/${editSessionTarget.id}/progress`,
        {
          method: 'PATCH',
          body: JSON.stringify(editSessionForm),
        }
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === editSessionTarget.id ? res.session : s))
      );
      setActionMsg(`Progress sesi ${editSessionTarget.studentName} berhasil diperbarui.`);
      setEditSessionTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui progress sesi.');
    } finally {
      setSavingSessionEdit(false);
    }
  };

  const activeSessionRooms = useMemo(() => {
    const rooms = new Set<string>();
    sessions.forEach((s) => {
      if ((s.status === 'in_progress' || s.status === 'locked' || s.status === 'ready') && s.studentRoom) {
        rooms.add(s.studentRoom);
      }
    });
    return Array.from(rooms).sort();
  }, [sessions]);

  useEffect(() => {
    setGradeFilter(initialGradeFilter);
  }, [initialGradeFilter]);

  // 1-second ticker for live auto-unlock countdowns when enabled
  useEffect(() => {
    if (autoUnlockMinutes <= 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [autoUnlockMinutes]);

  const activeExams = useMemo(() => exams.filter((e) => !e.archived), [exams]);
  const isAllExams = selectedExamId === 'all';
  const selectedExam = isAllExams
    ? undefined
    : activeExams.find((e) => e.id === selectedExamId) || exams.find((e) => e.id === selectedExamId);
  const [updatingPolicy, setUpdatingPolicy] = useState(false);

  const loadMonitor = async () => {
    try {
      setErrorMsg(null);
      const params = new URLSearchParams();
      params.set('examId', isAllExams ? 'all' : selectedExam?.id || 'all');
      if (gradeFilter !== 'all') {
        params.set('gradeLevel', gradeFilter);
      }
      const [monitorRes, autoCfg] = await Promise.all([
        apiFetch<{ sessions: ExamSession[]; logs: ProctoringLog[] }>(
          `/api/sessions/monitor?${params.toString()}`
        ),
        apiFetch<AutoUnlockConfig>('/api/proctoring/auto-unlock'),
      ]);
      setSessions(monitorRes.sessions);
      setLogs(monitorRes.logs);
      setAutoUnlockMode(autoCfg.mode || (autoCfg.intervalMinutes > 0 ? 'custom' : 'manual'));
      setAutoUnlockMinutes(autoCfg.intervalMinutes);
      if (autoCfg.intervalMinutes > 0) {
        setCustomAutoUnlockInput(String(autoCfg.intervalMinutes));
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat data pemantauan cloud real-time.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMonitor();
  }, [selectedExamId, gradeFilter, liveEventCounter]);

  // Idempotent real-time merge when WebSocket pushes a session update
  useEffect(() => {
    if (!latestWsSession) return;
    if (!isAllExams && selectedExam && latestWsSession.examId !== selectedExam.id) return;
    if (gradeFilter !== 'all' && latestWsSession.examGradeLevel !== gradeFilter) return;
    setSessions((prev) => {
      const exists = prev.some((s) => s.id === latestWsSession.id);
      if (exists) {
        return prev.map((s) => (s.id === latestWsSession.id ? latestWsSession : s));
      }
      return [latestWsSession, ...prev];
    });
  }, [latestWsSession, isAllExams, selectedExam, gradeFilter]);

  // Idempotent real-time merge for proctoring log feed
  useEffect(() => {
    if (!latestWsLog) return;
    setLogs((prev) => {
      if (prev.some((l) => l.id === latestWsLog.id)) return prev;
      return [latestWsLog, ...prev].slice(0, 40);
    });
  }, [latestWsLog]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (s.studentName || '').toLowerCase().includes(q) ||
        (s.studentNisn || '').toLowerCase().includes(q) ||
        (s.studentClass || '').toLowerCase().includes(q) ||
        (s.studentRoom || '').toLowerCase().includes(q) ||
        (s.examSubject || '').toLowerCase().includes(q) ||
        (s.deviceInfo || '').toLowerCase().includes(q) ||
        (s.clientIp || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (statusFilter === 'in_progress') return s.status === 'in_progress' || s.status === 'ready';
      if (statusFilter === 'locked') return s.status === 'locked';
      if (statusFilter === 'done') return s.status === 'submitted' || s.status === 'graded';
      return true;
    });
  }, [sessions, search, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, gradeFilter, selectedExamId, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedSessions = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSessions.slice(start, start + pageSize);
  }, [filteredSessions, safePage, pageSize]);

  const visibleLockedIds = useMemo(
    () => filteredSessions.filter((s) => s.status === 'locked').map((s) => s.id),
    [filteredSessions]
  );

  // Prune selections that are no longer locked
  useEffect(() => {
    const lockedSet = new Set(sessions.filter((s) => s.status === 'locked').map((s) => s.id));
    setSelectedLockedIds((prev) => prev.filter((id) => lockedSet.has(id)));
  }, [sessions]);

  const allVisibleLockedSelected =
    visibleLockedIds.length > 0 && visibleLockedIds.every((id) => selectedLockedIds.includes(id));

  const toggleSelectLocked = (sessionId: string) => {
    setSelectedLockedIds((prev) =>
      prev.includes(sessionId) ? prev.filter((id) => id !== sessionId) : [...prev, sessionId]
    );
  };

  const toggleSelectAllLocked = () => {
    if (allVisibleLockedSelected) {
      setSelectedLockedIds((prev) => prev.filter((id) => !visibleLockedIds.includes(id)));
    } else {
      setSelectedLockedIds((prev) => Array.from(new Set([...prev, ...visibleLockedIds])));
    }
  };

  const handleProctorAction = async (
    sessionId: string,
    action: 'unlock' | 'warn' | 'force_submit' | 'reset_session',
    message?: string,
    studentName?: string
  ) => {
    if (
      action === 'reset_session' &&
      !window.confirm(
        `Reset pengerjaan ujian ${studentName || 'peserta ini'} kembali ke awal? Seluruh jawaban dan progres sesi saat ini akan dihapus agar siswa mengulang dari awal.`
      )
    ) {
      return;
    }
    try {
      setErrorMsg(null);
      const res = await apiFetch<{ session?: ExamSession; reset?: boolean }>(
        `/api/sessions/${sessionId}/proctor-action`,
        {
          method: 'POST',
          body: JSON.stringify({ action, message }),
        }
      );
      if (action === 'reset_session' || res.reset) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
        setActionMsg(
          `Pengerjaan ${studentName || 'peserta'} berhasil direset kembali ke awal. Siswa dapat memulai ulang ujian.`
        );
        setWarnTarget(null);
        return;
      }
      if (res.session) {
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? res.session! : s)));
        setActionMsg(
          action === 'unlock'
            ? `Sesi ${res.session.studentName} berhasil dibuka kembali (Reset Perangkat & Pelanggaran 0/${res.session.maxViolations}).`
            : action === 'warn'
              ? `Peringatan langsung terkirim ke layar ${res.session.studentName}.`
              : `Sesi ${res.session.studentName} berhasil dihentikan oleh pengawas.`
        );
      }
      setWarnTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan aksi pengawas.');
    }
  };

  const handleGrantExtraTime = async () => {
    if (!extraTimeModal) return;
    const mins = Math.max(1, Math.min(120, Math.floor(Number(extraTimeMinutes) || 0)));
    setSavingExtraTime(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      if (extraTimeModal.mode === 'session') {
        const res = await apiFetch<{ session: ExamSession; addedMinutes: number; totalExtraMinutes: number }>(
          `/api/sessions/${extraTimeModal.session.id}/extra-time`,
          {
            method: 'POST',
            body: JSON.stringify({
              minutes: mins,
              reason: extraTimeReason.trim() || undefined,
            }),
          }
        );
        setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
        setActionMsg(
          `Tambahan waktu +${res.addedMinutes} menit dikirim real-time ke ${res.session.studentName} (Total tambahan: +${res.totalExtraMinutes} mnt).`
        );
      } else {
        const targetExam = isAllExams ? 'all' : selectedExam?.id || 'all';
        const res = await apiFetch<{ updatedCount: number; sessions: ExamSession[] }>(
          `/api/exams/${targetExam}/rooms/extra-time`,
          {
            method: 'POST',
            body: JSON.stringify({
              roomName: extraTimeRoom,
              minutes: mins,
              reason: extraTimeReason.trim() || undefined,
            }),
          }
        );
        const map = new Map(res.sessions.map((s) => [s.id, s]));
        setSessions((prev) => prev.map((s) => map.get(s.id) || s));
        setActionMsg(
          `Tambahan waktu +${mins} menit berhasil dikirim serentak ke ${res.updatedCount} peserta (${extraTimeRoom === 'ALL' ? 'Semua Ruang Aktif' : extraTimeRoom}).`
        );
      }
      setExtraTimeModal(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memberikan tambahan waktu.');
    } finally {
      setSavingExtraTime(false);
    }
  };

  const handleBulkUnlock = async (mode: 'selected' | 'all') => {
    setBulkUnlocking(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const payload =
        mode === 'all'
          ? {
              unlockAllLocked: true,
              examId: isAllExams ? 'all' : selectedExam?.id || 'all',
              gradeLevel: gradeFilter,
            }
          : { sessionIds: selectedLockedIds };

      const res = await apiFetch<{ unlockedCount: number; sessions: ExamSession[] }>(
        '/api/sessions/bulk-unlock',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );

      if (res.sessions.length > 0) {
        const map = new Map(res.sessions.map((s) => [s.id, s]));
        setSessions((prev) => prev.map((s) => map.get(s.id) || s));
      }
      setSelectedLockedIds([]);
      setActionMsg(
        res.unlockedCount > 0
          ? `${res.unlockedCount} peserta terkunci berhasil dibuka serentak dan pelanggaran direset ke 0.`
          : 'Tidak ada peserta terkunci yang perlu dibuka.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka kunci peserta secara massal.');
    } finally {
      setBulkUnlocking(false);
    }
  };

  const handleSetAutoUnlock = async (nextMode: AutoUnlockMode, intervalMinutes: number) => {
    const safeMin =
      nextMode === 'manual' ? 0 : Math.max(1, Math.min(120, Math.floor(Number(intervalMinutes) || 5)));
    setSavingAutoUnlock(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await apiFetch<AutoUnlockConfig & { autoUnlockedNow?: number }>(
        '/api/proctoring/auto-unlock',
        {
          method: 'PATCH',
          body: JSON.stringify({ mode: nextMode, intervalMinutes: safeMin }),
        }
      );
      setAutoUnlockMode(res.mode);
      setAutoUnlockMinutes(res.intervalMinutes);
      if (res.intervalMinutes > 0) {
        setCustomAutoUnlockInput(String(res.intervalMinutes));
      }
      setNowMs(Date.now());
      if (res.mode === 'manual') {
        setActionMsg('Mode buka kunci diubah ke Manual (hanya dibuka oleh proktor).');
      } else if (res.mode === 'progressive') {
        setActionMsg(
          `Buka kunci Otomatis Bertahap aktif (kelipatan ${res.intervalMinutes} menit: pelanggaran kunci ke-1 = ${res.intervalMinutes} mnt, ke-2 = ${res.intervalMinutes * 2} mnt, ke-3 = ${res.intervalMinutes * 3} mnt).${
            res.autoUnlockedNow && res.autoUnlockedNow > 0
              ? ` ${res.autoUnlockedNow} peserta langsung dibuka.`
              : ''
          }`
        );
      } else {
        setActionMsg(
          `Buka kunci Otomatis Custom diatur tetap ${res.intervalMinutes} menit.${
            res.autoUnlockedNow && res.autoUnlockedNow > 0
              ? ` ${res.autoUnlockedNow} peserta yang telah melewati batas waktu langsung dibuka otomatis.`
              : ''
          }`
        );
      }
      if (res.autoUnlockedNow && res.autoUnlockedNow > 0) {
        await loadMonitor();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal buka kunci otomatis.');
    } finally {
      setSavingAutoUnlock(false);
    }
  };

  const handleRotateToken = async () => {
    if (!selectedExam) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ exam: Exam }>(`/api/exams/${selectedExam.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ rotateToken: true }),
      });
      onExamsChanged();
      setActionMsg(`Token ujian diperbarui menjadi ${res.exam.token}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merotasi token ujian.');
    }
  };

  const handleUpdateExamPolicy = async (patch: {
    proctoringEnabled?: boolean;
    aiProctoringEnabled?: boolean;
    requireToken?: boolean;
  }) => {
    if (!selectedExam) return;
    setUpdatingPolicy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/exams/${selectedExam.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onExamsChanged();
      if (typeof patch.requireToken === 'boolean') {
        setActionMsg(
          patch.requireToken
            ? `Token masuk untuk "${selectedExam.subject}" diaktifkan (Wajib Token).`
            : `Token masuk untuk "${selectedExam.subject}" dijadikan Opsional — siswa masuk langsung sesuai jadwal kelas.`
        );
      } else if (patch.proctoringEnabled === false) {
        setActionMsg(`Kamera pengawas dimatikan untuk "${selectedExam.subject}" (Anti-Cheat browser tetap aktif).`);
      } else if (patch.aiProctoringEnabled === false) {
        setActionMsg(`Mode pengawasan "${selectedExam.subject}" diubah ke Kamera Pengawas Non-AI.`);
      } else {
        setActionMsg(`Mode pengawasan "${selectedExam.subject}" diubah ke Kamera + AI Proctoring.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui kebijakan ujian.');
    } finally {
      setUpdatingPolicy(false);
    }
  };

  const getAutoUnlockCountdown = (ses: ExamSession): string | null => {
    if (ses.status !== 'locked' || autoUnlockMode === 'manual' || autoUnlockMinutes <= 0) {
      return null;
    }
    const refTs = Date.parse(ses.lockedAt || ses.lastHeartbeatAt || '');
    if (Number.isNaN(refTs)) return null;
    const waitMins =
      autoUnlockMode === 'progressive'
        ? Math.max(1, ses.lockCount || 1) * autoUnlockMinutes
        : autoUnlockMinutes;
    const targetMs = refTs + waitMins * 60_000;
    return formatCountdownMs(targetMs - nowMs);
  };

  const activeCount = sessions.filter((s) => s.status === 'in_progress').length;
  const lockedCount = sessions.filter((s) => s.status === 'locked').length;
  const completedCount = sessions.filter((s) => s.status === 'submitted' || s.status === 'graded').length;
  const avgIntegrity =
    sessions.length > 0
      ? Math.round(sessions.reduce((acc, s) => acc + s.integrityScore, 0) / sessions.length)
      : 100;

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Exam Selector, Cross-Grade Filter & Dynamic Token Control */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4 min-w-0 flex-1">
            <div className="min-w-0 flex-1 lg:max-w-md">
              <label htmlFor="mon-exam" className="block text-xs font-semibold text-slate-500">
                Sesi Pemantauan Cloud Real-Time (Lintas Jenjang)
              </label>
              <select
                id="mon-exam"
                value={isAllExams ? 'all' : selectedExam?.id || 'all'}
                onChange={(e) => onSelectExam(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs sm:text-sm font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none truncate"
              >
                <option value="all">Semua Ujian Aktif Serentak (Kelas VII · VIII · IX)</option>
                {activeExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.gradeLevel} — {ex.subject} {ex.targetClasses ? `(${ex.targetClasses})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedExam && (
              <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3 rounded-lg bg-[#F8FAFC] sm:bg-transparent p-3 sm:p-0 sm:border-l sm:border-slate-200 sm:pl-4 shrink-0">
                <div>
                  <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1">
                    <KeyRound className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    {selectedExam.requireToken === false ? 'Token (Opsional / Nonaktif)' : 'Token Ujian Aktif'}
                  </p>
                  <p className="font-mono text-base sm:text-lg font-bold tracking-widest text-[#0F294D] tabular-nums">
                    {selectedExam.requireToken === false ? 'TANPA TOKEN' : selectedExam.token}
                  </p>
                </div>
                {selectedExam.requireToken !== false && (
                  <button
                    type="button"
                    onClick={() => void handleRotateToken()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[40px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Rotasi Token
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 text-xs shrink-0 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold mr-1 ${
                wsConnected ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{wsConnected ? 'Cloud Live' : 'Menyambungkan...'}</span>
            </span>
            <button
              type="button"
              onClick={() => setCameraGridView((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 min-h-[38px] text-xs font-semibold whitespace-nowrap cursor-pointer ${
                cameraGridView
                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                  : 'border-slate-200 bg-white text-[#0F294D] hover:bg-slate-50'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              {cameraGridView ? 'Tutup Kamera' : 'Galeri Kamera'}
            </button>
            <button
              type="button"
              onClick={() => setShowIncidentPanel((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 min-h-[38px] text-xs font-semibold whitespace-nowrap cursor-pointer ${
                showIncidentPanel
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-[#0F294D] hover:bg-slate-50'
              }`}
              title="Tampilkan / sembunyikan panel log pelanggaran agar tabel lebih lebar"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Log ({logs.length})
            </button>
            <button
              type="button"
              onClick={() => setShowMonitorSettings((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 min-h-[38px] text-xs font-semibold whitespace-nowrap cursor-pointer ${
                showMonitorSettings
                  ? 'border-[#0F294D] bg-[#0F294D] text-white'
                  : 'border-slate-200 bg-white text-[#0F294D] hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Pengaturan
            </button>
            <button
              type="button"
              onClick={() => void loadMonitor()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              title="Muat ulang data sesi"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Muat Ulang</span>
            </button>
          </div>
        </div>

        {/* Collapsible Proctoring Policy, Auto-Unlock & Room Extra Time Settings */}
        {showMonitorSettings && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:p-4">
            {selectedExam && (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F294D] whitespace-nowrap">
                    <Camera className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    Pengawasan Kamera:
                  </span>
                  <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-0.5">
                    {[
                      {
                        label: 'Kamera + AI',
                        active: selectedExam.proctoringEnabled && selectedExam.aiProctoringEnabled !== false,
                        onClick: () =>
                          void handleUpdateExamPolicy({ proctoringEnabled: true, aiProctoringEnabled: true }),
                      },
                      {
                        label: 'Kamera (Non-AI)',
                        active: selectedExam.proctoringEnabled && selectedExam.aiProctoringEnabled === false,
                        onClick: () =>
                          void handleUpdateExamPolicy({ proctoringEnabled: true, aiProctoringEnabled: false }),
                      },
                      {
                        label: 'Tanpa Kamera',
                        active: !selectedExam.proctoringEnabled,
                        onClick: () =>
                          void handleUpdateExamPolicy({ proctoringEnabled: false, aiProctoringEnabled: false }),
                      },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={updatingPolicy}
                        onClick={opt.onClick}
                        className={`rounded-md px-2.5 min-h-[34px] text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                          opt.active
                            ? 'bg-[#0F294D] text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F294D] whitespace-nowrap">
                    <KeyRound className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    Token Masuk:
                  </span>
                  <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-0.5">
                    <button
                      type="button"
                      disabled={updatingPolicy}
                      onClick={() => void handleUpdateExamPolicy({ requireToken: true })}
                      className={`rounded-md px-2.5 min-h-[34px] text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                        selectedExam.requireToken !== false
                          ? 'bg-[#1D4ED8] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Wajib Token
                    </button>
                    <button
                      type="button"
                      disabled={updatingPolicy}
                      onClick={() => void handleUpdateExamPolicy({ requireToken: false })}
                      className={`rounded-md px-2.5 min-h-[34px] text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                        selectedExam.requireToken === false
                          ? 'bg-[#15803D] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Opsional (Tanpa Token)
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F294D]">
                  <Timer className="h-4 w-4 text-[#1D4ED8] shrink-0" />
                  Buka Kunci Otomatis &amp; Tambah Waktu Ruang
                </div>
                <p className="text-[11px] text-slate-500">
                  {autoUnlockMode === 'manual'
                    ? 'Mode Manual: Peserta terkunci dibuka oleh proktor.'
                    : autoUnlockMode === 'progressive'
                      ? `Bertahap (basis ${autoUnlockMinutes} mnt): ke-1 ${autoUnlockMinutes} mnt, ke-2 ${autoUnlockMinutes * 2} mnt.`
                      : `Otomatis Custom: Terbuka otomatis setelah ${autoUnlockMinutes} menit.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 p-0.5">
                  {[
                    { id: 'manual' as AutoUnlockMode, label: 'Manual' },
                    { id: 'custom' as AutoUnlockMode, label: 'Auto Custom' },
                    { id: 'progressive' as AutoUnlockMode, label: 'Auto Bertahap' },
                  ].map((opt) => {
                    const active = autoUnlockMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={savingAutoUnlock}
                        onClick={() => {
                          if (opt.id === 'manual') {
                            void handleSetAutoUnlock('manual', 0);
                          } else {
                            const mins = Math.max(
                              1,
                              Math.min(120, Number(customAutoUnlockInput) || autoUnlockMinutes || 5)
                            );
                            void handleSetAutoUnlock(opt.id, mins);
                          }
                        }}
                        className={`rounded-md px-2.5 min-h-[32px] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 ${
                          active
                            ? 'bg-[#0F294D] text-white shadow-xs'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {autoUnlockMode !== 'manual' && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-0.5">
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={customAutoUnlockInput}
                      onChange={(e) => setCustomAutoUnlockInput(e.target.value)}
                      aria-label="Menit buka kunci otomatis"
                      className="w-14 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs font-bold text-[#0F294D] text-center focus:border-[#1D4ED8] focus:outline-none"
                    />
                    <span className="text-[11px] font-medium text-slate-500">mnt</span>
                    <button
                      type="button"
                      disabled={savingAutoUnlock}
                      onClick={() =>
                        void handleSetAutoUnlock(
                          autoUnlockMode,
                          Math.max(1, Math.min(120, Number(customAutoUnlockInput) || 5))
                        )
                      }
                      className="rounded-md bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-50"
                    >
                      Terapkan
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={activeSessionRooms.length === 0}
                  onClick={() => {
                    setExtraTimeRoom(activeSessionRooms[0] || 'ALL');
                    setExtraTimeMinutes(15);
                    setExtraTimeModal({ mode: 'room' });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[34px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  + Waktu Ruang
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Single Interactive 5-Card Live KPI Strip (Click to Filter Status) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            statusFilter === 'all'
              ? 'border-[#1D4ED8] bg-[#EFF6FF]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Total Sesi</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F294D] tabular-nums">
            {sessions.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('in_progress')}
          className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            statusFilter === 'in_progress'
              ? 'border-[#1D4ED8] bg-[#EFF6FF]'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Sedang Ujian</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1D4ED8] tabular-nums">
            {activeCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('locked')}
          className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            statusFilter === 'locked'
              ? 'border-red-300 bg-red-50'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Terkunci</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#B91C1C] tabular-nums">
            {lockedCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('done')}
          className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
            statusFilter === 'done'
              ? 'border-emerald-300 bg-emerald-50'
              : 'border-slate-200 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-500">Selesai &amp; E2EE</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#15803D] tabular-nums">
            {completedCount}
          </p>
        </button>
        <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Integritas · Pelanggaran</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F294D] tabular-nums">
            {avgIntegrity}%
            <span className="ml-1.5 text-xs font-semibold text-amber-700">
              ({sessions.reduce((acc, s) => acc + Number(s.violationsCount || 0), 0)}x)
            </span>
          </p>
        </div>
      </div>

      {/* Contextual Bulk Unlock Bar (Only Shown When Locked Sessions Exist) */}
      {lockedCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-red-200 bg-red-50/70 px-4 py-2.5">
          <button
            type="button"
            onClick={toggleSelectAllLocked}
            disabled={visibleLockedIds.length === 0}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F294D] hover:text-[#1D4ED8] disabled:opacity-45 cursor-pointer self-start"
          >
            {allVisibleLockedSelected && visibleLockedIds.length > 0 ? (
              <CheckSquare className="h-4 w-4 text-[#1D4ED8] shrink-0" />
            ) : (
              <Square className="h-4 w-4 text-slate-400 shrink-0" />
            )}
            <span>
              Pilih Terkunci ({visibleLockedIds.length})
              {selectedLockedIds.length > 0 && ` · ${selectedLockedIds.length} dipilih`}
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {selectedLockedIds.length > 0 && (
              <button
                type="button"
                disabled={bulkUnlocking}
                onClick={() => void handleBulkUnlock('selected')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                <LockOpen className="h-3.5 w-3.5" />
                {bulkUnlocking ? 'Membuka...' : `Buka Terpilih (${selectedLockedIds.length})`}
              </button>
            )}
            <button
              type="button"
              disabled={bulkUnlocking}
              onClick={() => void handleBulkUnlock('all')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <LockOpen className="h-3.5 w-3.5" />
              Buka Semua Terkunci ({lockedCount})
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {actionMsg && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-blue-200 bg-[#EFF6FF] px-4 py-3 text-xs font-medium text-[#0F294D]">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* Main Split: Live Student Grid + AI Proctoring Incident Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6">
        <div className={`${showIncidentPanel ? 'xl:col-span-9' : 'xl:col-span-12'} space-y-4 min-w-0`}>
          {/* Search & Cross-Grade Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari siswa, NISN, kelas, mapel, ruang..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full sm:w-fit">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'Kelas VII', label: 'VII' },
                { id: 'Kelas VIII', label: 'VIII' },
                { id: 'Kelas IX', label: 'IX' },
              ].map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGradeFilter(g.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    gradeFilter === g.id
                      ? 'bg-white text-[#0F294D] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
              ))}
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Tidak ada sesi peserta yang cocok dengan filter saat ini.
            </div>
          ) : cameraGridView ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-[#0F294D]">
                <span>
                  <strong>Mode Galeri Kamera Ringan:</strong> Menampilkan foto snapshot kamera peserta aktif (otomatis diperbarui tiap ~20 detik via WebSocket tanpa beban video stream).
                </span>
                <span className="font-mono font-semibold text-[#1D4ED8]">
                  {filteredSessions.filter((s) => s.lastSnapshot).length} foto tersedia
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredSessions.map((ses) => {
                  const isLocked = ses.status === 'locked';
                  return (
                    <div
                      key={ses.id}
                      className={`overflow-hidden rounded-xl border bg-white flex flex-col ${
                        isLocked ? 'border-red-300' : 'border-slate-200'
                      }`}
                    >
                      <div className="relative aspect-[4/3] w-full bg-slate-900 flex items-center justify-center overflow-hidden">
                        {ses.lastSnapshot ? (
                          <img
                            src={ses.lastSnapshot}
                            alt={`Kamera ${ses.studentName}`}
                            onClick={() =>
                              setSnapshotPreview({
                                studentName: ses.studentName || 'Siswa',
                                summary: ses.lastAiSummary || '',
                                img: ses.lastSnapshot!,
                              })
                            }
                            className="h-full w-full object-cover cursor-pointer hover:opacity-95"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1.5 text-slate-400 text-xs px-4 text-center">
                            <Camera className="h-6 w-6 opacity-60" />
                            <span>Menunggu foto kamera...</span>
                          </div>
                        )}
                        <span
                          className={`absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isLocked
                              ? 'bg-red-600 text-white'
                              : ses.status === 'in_progress'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-700 text-white'
                          }`}
                        >
                          {isLocked ? 'Terkunci' : ses.status === 'in_progress' ? 'LIVE' : ses.status}
                        </span>
                        <span className="absolute top-2 right-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          {new Date(ses.lastHeartbeatAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="font-bold text-xs text-slate-900 truncate">
                            {ses.studentName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {ses.studentClass} · {ses.studentRoom} · Pelanggaran {ses.violationsCount}/
                            {ses.maxViolations}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate inline-flex items-center gap-1 max-w-full">
                            <Laptop className="h-3 w-3 shrink-0" />
                            <span className="truncate">{ses.deviceInfo || 'Perangkat Web'}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => void handleProctorAction(ses.id, 'unlock')}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1D4ED8] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                            >
                              <LockOpen className="h-3 w-3" />
                              Buka
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setWarnTarget(ses)}
                            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-semibold text-[#B45309] hover:bg-amber-50 cursor-pointer"
                          >
                            <MessageSquareWarning className="h-3 w-3" />
                            Tegur
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleProctorAction(ses.id, 'reset_session', undefined, ses.studentName)
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            title="Reset Pengerjaan ke Awal"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* MOBILE & TABLET RESPONSIVE CARD VIEW (< lg) */}
              <div className="lg:hidden space-y-3">
                {paginatedSessions.map((ses) => {
                  const isLocked = ses.status === 'locked';
                  const checked = selectedLockedIds.includes(ses.id);
                  const countdown = getAutoUnlockCountdown(ses);
                  return (
                    <div
                      key={ses.id}
                      className={`rounded-xl border bg-white p-4 space-y-3 ${
                        isLocked ? 'border-red-200' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => toggleSelectLocked(ses.id)}
                              aria-label={`Pilih ${ses.studentName} untuk buka kunci massal`}
                              className="mt-0.5 text-[#1D4ED8] cursor-pointer shrink-0"
                            >
                              {checked ? (
                                <CheckSquare className="h-5 w-5" />
                              ) : (
                                <Square className="h-5 w-5 text-slate-400" />
                              )}
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="font-bold text-sm text-slate-900 truncate">
                              {ses.studentName}
                            </p>
                            <p className="text-xs text-slate-500">
                              <span className="font-mono tabular-nums">{ses.studentNisn}</span> ·{' '}
                              <span className="font-semibold text-[#0F294D]">{ses.studentClass}</span> ·{' '}
                              {ses.studentRoom}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-[#1D4ED8] truncate">
                              {ses.examGradeLevel ? `${ses.examGradeLevel} · ` : ''}
                              {ses.examSubject}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Laptop className="h-3 w-3 text-slate-400 shrink-0" />
                                <span className="truncate">{ses.deviceInfo || 'Perangkat Web'}</span>
                              </span>
                              {ses.clientIp && (
                                <span className="font-mono text-[10px] text-slate-400">
                                  ({ses.clientIp})
                                </span>
                              )}
                            </div>
                            {typeof ses.locationLat === 'number' && typeof ses.locationLng === 'number' ? (
                              <a
                                href={`https://maps.google.com/?q=${ses.locationLat},${ses.locationLng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] hover:underline"
                              >
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span className="font-mono">
                                  {ses.locationLat.toFixed(4)}, {ses.locationLng.toFixed(4)}
                                </span>
                                {typeof ses.locationDistanceM === 'number' && (
                                  <span>({ses.locationDistanceM} m)</span>
                                )}
                                <span>· Maps ↗</span>
                              </a>
                            ) : (
                              <p className="mt-0.5 text-[10px] text-slate-400 inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3" />
                                Koordinat GPS tidak tersedia
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0 text-xs font-semibold">
                          {isLocked ? (
                            <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                              <ShieldAlert className="h-3.5 w-3.5" />
                              Terkunci
                            </span>
                          ) : ses.status === 'in_progress' ? (
                            <span className="inline-flex items-center gap-1 text-[#1D4ED8]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Aktif
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#15803D]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {ses.status === 'graded' ? 'Dinilai' : 'Kumpul'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Compact 3-Column Metrics Strip */}
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-center border border-slate-100">
                        <div>
                          <p className="text-[11px] text-slate-500">Progres</p>
                          <p className="font-mono text-xs font-bold text-slate-800 tabular-nums">
                            {ses.answeredCount}/{ses.totalQuestions}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Pelanggaran</p>
                          <p
                            className={`font-mono text-xs font-bold tabular-nums ${
                              ses.violationsCount === 0
                                ? 'text-[#15803D]'
                                : ses.violationsCount < ses.maxViolations
                                  ? 'text-[#B45309]'
                                  : 'text-[#B91C1C]'
                            }`}
                          >
                            {ses.violationsCount}/{ses.maxViolations}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Integritas</p>
                          <p className="font-mono text-xs font-bold text-[#0F294D] tabular-nums">
                            {ses.integrityScore}/100
                          </p>
                        </div>
                      </div>

                      {ses.lastAiSummary && (
                        <p className="text-xs text-slate-600 leading-relaxed">
                          <strong className="text-slate-700">AI:</strong> {ses.lastAiSummary}
                        </p>
                      )}

                      {countdown && (
                        <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                          <Clock className="h-3.5 w-3.5" />
                          Buka otomatis dlm {countdown}
                        </p>
                      )}

                      {/* Responsive Action Buttons */}
                      {(isLocked ||
                        ses.status === 'in_progress' ||
                        ses.status === 'ready' ||
                        ses.status === 'submitted' ||
                        ses.lastSnapshot) && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => void handleProctorAction(ses.id, 'unlock')}
                              className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 min-h-[42px] text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                            >
                              <LockOpen className="h-3.5 w-3.5" />
                              Buka Kunci
                            </button>
                          )}
                          {(ses.status === 'in_progress' || isLocked || ses.status === 'ready') && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setExtraTimeMinutes(10);
                                  setExtraTimeModal({ mode: 'session', session: ses });
                                }}
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-3 min-h-[42px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer"
                              >
                                <Clock className="h-3.5 w-3.5 text-[#1D4ED8]" />
                                + Waktu
                              </button>
                              <button
                                type="button"
                                onClick={() => setWarnTarget(ses)}
                                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 min-h-[42px] text-xs font-semibold text-[#B45309] hover:bg-amber-50 cursor-pointer"
                              >
                                <MessageSquareWarning className="h-3.5 w-3.5" />
                                Peringatkan
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleProctorAction(ses.id, 'force_submit')}
                                className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 px-3 min-h-[42px] text-xs font-semibold text-[#B91C1C] hover:bg-red-50 cursor-pointer"
                                title="Paksa Selesai Sesi"
                              >
                                <StopCircle className="h-3.5 w-3.5" />
                                Hentikan
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleProctorAction(ses.id, 'reset_session', undefined, ses.studentName)
                            }
                            className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 min-h-[42px] text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                            title="Reset Pengerjaan Siswa ke Awal"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset Awal
                          </button>
                          {ses.lastSnapshot && (
                            <button
                              type="button"
                              onClick={() =>
                                setSnapshotPreview({
                                  studentName: ses.studentName || 'Siswa',
                                  summary: ses.lastAiSummary || '',
                                  img: ses.lastSnapshot!,
                                })
                              }
                              className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-3 min-h-[42px] text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              Foto AI
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP DATA TABLE VIEW (lg+) */}
              <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={toggleSelectAllLocked}
                          disabled={visibleLockedIds.length === 0}
                          title="Centang Semua Terkunci"
                          className="inline-flex items-center justify-center text-[#1D4ED8] disabled:opacity-30 cursor-pointer"
                        >
                          {allVisibleLockedSelected && visibleLockedIds.length > 0 ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </button>
                      </th>
                      <th className="px-3 py-3">Peserta & Ruang</th>
                      <th className="px-3 py-3">Perangkat, Browser & Lokasi</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3 text-right">Progres</th>
                      <th className="px-3 py-3 text-right">Pelanggaran</th>
                      <th className="px-3 py-3 text-right">Integritas</th>
                      <th className="px-4 py-3 text-right">Kontrol Proktor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedSessions.map((ses) => {
                      const isLocked = ses.status === 'locked';
                      const checked = selectedLockedIds.includes(ses.id);
                      const countdown = getAutoUnlockCountdown(ses);
                      return (
                        <tr
                          key={ses.id}
                          className={`hover:bg-slate-50/70 ${checked ? 'bg-[#EFF6FF]/60' : ''}`}
                        >
                          <td className="px-3 py-3.5 text-center align-top">
                            {isLocked ? (
                              <button
                                type="button"
                                onClick={() => toggleSelectLocked(ses.id)}
                                aria-label={`Pilih ${ses.studentName}`}
                                className="mt-0.5 text-[#1D4ED8] cursor-pointer"
                              >
                                {checked ? (
                                  <CheckSquare className="h-4 w-4" />
                                ) : (
                                  <Square className="h-4 w-4 text-slate-400" />
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-300 text-xs">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3.5">
                            <p className="font-semibold text-slate-900">{ses.studentName}</p>
                            <p className="text-xs text-slate-500">
                              <span className="font-mono">{ses.studentNisn}</span> · {ses.studentClass} ·{' '}
                              {ses.studentRoom}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-[#1D4ED8]">
                              {ses.examGradeLevel ? `${ses.examGradeLevel} · ` : ''}
                              {ses.examSubject}
                              {ses.attemptType && ses.attemptType !== 'reguler' && (
                                <span className="ml-1.5 font-semibold text-[#B45309]">
                                  · {ses.attemptType === 'remedial' ? `Remedial #${ses.attemptNumber || 2}` : 'Susulan'}
                                </span>
                              )}
                              {Boolean(ses.extraMinutes && ses.extraMinutes > 0) && (
                                <span className="ml-1.5 font-mono font-semibold text-[#15803D] tabular-nums">
                                  · +{ses.extraMinutes} mnt
                                </span>
                              )}
                            </p>
                            {ses.lastAiSummary && (
                              <p className="mt-1 text-xs text-slate-600 max-w-xs truncate">
                                AI: {ses.lastAiSummary}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-xs">
                            <div className="flex items-center gap-1.5 font-medium text-slate-800">
                              <Laptop className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
                              <span className="truncate max-w-[190px]">
                                {ses.deviceInfo || 'Perangkat Web'}
                              </span>
                            </div>
                            {ses.clientIp && (
                              <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                                IP: {ses.clientIp}
                              </p>
                            )}
                            {typeof ses.locationLat === 'number' && typeof ses.locationLng === 'number' ? (
                              <a
                                href={`https://maps.google.com/?q=${ses.locationLat},${ses.locationLng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] hover:underline"
                                title="Buka titik koordinat di Google Maps"
                              >
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span className="font-mono">
                                  {ses.locationLat.toFixed(4)}, {ses.locationLng.toFixed(4)}
                                </span>
                                {typeof ses.locationDistanceM === 'number' && (
                                  <span className="font-normal text-slate-600">
                                    ({ses.locationDistanceM} m)
                                  </span>
                                )}
                                <span>↗</span>
                              </a>
                            ) : (
                              <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-slate-400">
                                <MapPin className="h-3 w-3" />
                                GPS nonaktif
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-xs font-semibold">
                            {isLocked ? (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                  Terkunci
                                </span>
                                {countdown && (
                                  <p className="font-mono text-[11px] font-medium text-[#1D4ED8] tabular-nums">
                                    Auto: {countdown}
                                  </p>
                                )}
                              </div>
                            ) : ses.status === 'in_progress' ? (
                              <span className="inline-flex items-center gap-1 text-[#1D4ED8]">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Mengerjakan
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#15803D]">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {ses.status === 'graded' ? 'Dinilai' : 'Dikumpulkan'}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono text-xs tabular-nums text-slate-700">
                            {ses.answeredCount}/{ses.totalQuestions}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono text-xs font-bold tabular-nums">
                            <span
                              className={
                                ses.violationsCount === 0
                                  ? 'text-[#15803D]'
                                  : ses.violationsCount < ses.maxViolations
                                    ? 'text-[#B45309]'
                                    : 'text-[#B91C1C]'
                              }
                            >
                              {ses.violationsCount}/{ses.maxViolations}
                            </span>
                            {(ses.lockCount || 0) > 0 && (
                              <span className="block text-[10px] font-medium text-slate-500">
                                Reset {ses.lockCount}x
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                            {ses.integrityScore}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {ses.lastSnapshot && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSnapshotPreview({
                                      studentName: ses.studentName || 'Siswa',
                                      summary: ses.lastAiSummary || '',
                                      img: ses.lastSnapshot!,
                                    })
                                  }
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                  title="Lihat Snapshot Kamera AI"
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                </button>
                              )}

                              {isLocked && (
                                <button
                                  type="button"
                                  onClick={() => void handleProctorAction(ses.id, 'unlock')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer"
                                >
                                  <LockOpen className="h-3.5 w-3.5" />
                                  Buka Kunci
                                </button>
                              )}

                              {(ses.status === 'in_progress' || isLocked || ses.status === 'ready') && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExtraTimeMinutes(10);
                                      setExtraTimeModal({ mode: 'session', session: ses });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                                    title="Tambah Waktu Ujian Peserta"
                                  >
                                    <Clock className="h-3.5 w-3.5 text-[#1D4ED8]" />
                                    +Waktu
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setWarnTarget(ses)}
                                    className="rounded-lg border border-slate-200 p-1.5 text-[#B45309] hover:bg-amber-50 cursor-pointer"
                                    title="Kirim Peringatan Langsung"
                                  >
                                    <MessageSquareWarning className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleProctorAction(ses.id, 'force_submit')}
                                    className="rounded-lg border border-slate-200 p-1.5 text-[#B91C1C] hover:bg-red-50 cursor-pointer"
                                    title="Paksa Selesai Sesi"
                                  >
                                    <StopCircle className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleProctorAction(ses.id, 'reset_session', undefined, ses.studentName)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                                title="Reset Pengerjaan Siswa ke Awal"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditSessionModal(ses)}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                                title="Ubah Progress Sesi Siswa"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls for High-Concurrency Exams */}
              {filteredSessions.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <span>
                      Menampilkan{' '}
                      <strong className="font-mono text-slate-900">
                        {(safePage - 1) * pageSize + 1}–
                        {Math.min(safePage * pageSize, filteredSessions.length)}
                      </strong>{' '}
                      dari{' '}
                      <strong className="font-mono text-slate-900">{filteredSessions.length}</strong>{' '}
                      peserta
                    </span>
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50 | 100)}
                      aria-label="Jumlah baris per halaman"
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                    >
                      <option value={25}>25 / hal</option>
                      <option value={50}>50 / hal</option>
                      <option value={100}>100 / hal</option>
                    </select>
                  </div>
                  {totalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="rounded border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Sebelumnya
                      </button>
                      <span className="font-mono px-2">
                        {safePage}/{totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="rounded border border-slate-200 px-2.5 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Berikutnya
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right: Chronological AI Proctoring & Anti-Cheat Incident Feed */}
        {showIncidentPanel && (
        <aside className="xl:col-span-3 min-w-0">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Log Pelanggaran &amp; Proktoring</h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">{logs.length} log</span>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-semibold">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'anticheat', label: 'Pelanggaran Browser' },
                { id: 'critical', label: 'Kritis' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id as typeof logFilter)}
                  className={`flex-1 rounded-md py-1.5 text-center cursor-pointer ${
                    logFilter === tab.id
                      ? 'bg-white text-[#0F294D] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-slate-100 max-h-[460px] xl:max-h-[540px] overflow-y-auto">
              {logs.filter((l) => {
                if (logFilter === 'anticheat') return l.source === 'browser_anticheat';
                if (logFilter === 'critical') return l.severity === 'critical';
                return true;
              }).length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Belum ada catatan anomali atau tindakan pengawas.
                </p>
              ) : (
                logs
                  .filter((l) => {
                    if (logFilter === 'anticheat') return l.source === 'browser_anticheat';
                    if (logFilter === 'critical') return l.severity === 'critical';
                    return true;
                  })
                  .map((log) => {
                    const badge = EVENT_TYPE_BADGES[log.eventType];
                    return (
                      <div key={log.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-900 truncate">
                            {log.studentName}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {badge && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            )}
                            <span
                              className={`font-semibold text-[11px] ${
                                log.severity === 'critical'
                                  ? 'text-[#B91C1C]'
                                  : log.severity === 'warning'
                                    ? 'text-[#B45309]'
                                    : 'text-[#1D4ED8]'
                              }`}
                            >
                              {log.source === 'ai_vision'
                                ? 'AI'
                                : log.source === 'browser_anticheat'
                                  ? 'Cheat'
                                  : 'Proktor'}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed break-words">
                          {log.description}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                          <span>{new Date(log.createdAt).toLocaleTimeString('id-ID')}</span>
                          {log.confidence !== null && log.confidence !== undefined && (
                            <span>Keyakinan {Math.round(log.confidence * 100)}%</span>
                          )}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </aside>
        )}
      </div>

      {/* Warn Student Modal */}
      {warnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center gap-2 text-[#B45309]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-bold text-slate-900 truncate">
                Kirim Peringatan ke {warnTarget.studentName}
              </h3>
            </div>
            <textarea
              rows={3}
              value={warnText}
              onChange={(e) => setWarnText(e.target.value)}
              className="mt-3 w-full rounded-lg border border-slate-200 p-3 text-sm focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="mt-4 flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setWarnTarget(null)}
                className="rounded-lg border border-slate-200 px-4 min-h-[40px] text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleProctorAction(warnTarget.id, 'warn', warnText)}
                className="rounded-lg bg-[#0F294D] px-4 min-h-[40px] text-xs font-semibold text-white cursor-pointer"
              >
                Kirim Peringatan Real-Time
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Snapshot Preview Modal */}
      {snapshotPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Bukti Kamera AI — {snapshotPreview.studentName}
              </h3>
              <button
                type="button"
                onClick={() => setSnapshotPreview(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={snapshotPreview.img}
              alt="Cuplikan kamera pengawasan AI"
              className="mt-3 w-full rounded-lg border border-slate-200"
            />
            <p className="mt-2.5 text-xs text-slate-700 leading-relaxed">{snapshotPreview.summary}</p>
          </div>
        </div>
      )}

      {/* Extra Time Modal (Individual or Bulk per Room) */}
      {extraTimeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#0F294D]">
                <Clock className="h-5 w-5 text-[#1D4ED8] shrink-0" />
                <h3 className="text-base font-bold">
                  {extraTimeModal.mode === 'session'
                    ? `Tambah Waktu — ${extraTimeModal.session.studentName}`
                    : 'Tambah Waktu Massal per Ruang Ujian'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setExtraTimeModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1.5 text-xs text-slate-500">
              {extraTimeModal.mode === 'session'
                ? `Timer di layar siswa akan langsung bertambah secara real-time. Total tambahan sebelumnya: +${extraTimeModal.session.extraMinutes || 0} menit.`
                : 'Seluruh sesi aktif/terkunci di ruang terpilih akan langsung menerima tambahan waktu secara serentak.'}
            </p>

            {extraTimeModal.mode === 'room' && (
              <div className="mt-4">
                <label className="block text-xs font-semibold text-slate-600">Pilih Ruang Ujian</label>
                <select
                  value={extraTimeRoom}
                  onChange={(e) => setExtraTimeRoom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                >
                  <option value="ALL">Semua Ruang Aktif ({activeSessionRooms.length} ruang)</option>
                  {activeSessionRooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-600">Pilih Durasi Tambahan (Menit)</label>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                {[5, 10, 15, 30].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtraTimeMinutes(m)}
                    className={`rounded-lg border py-2 font-mono text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                      extraTimeMinutes === m
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    +{m} mnt
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={1}
                max={120}
                value={extraTimeMinutes}
                onChange={(e) => setExtraTimeMinutes(Number(e.target.value))}
                className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="mt-4">
              <label className="block text-xs font-semibold text-slate-600">Alasan Tambahan Waktu (Tercatat di Audit Log)</label>
              <input
                type="text"
                value={extraTimeReason}
                onChange={(e) => setExtraTimeReason(e.target.value)}
                placeholder="Mis. Kendala koneksi Wi-Fi / pemadaman listrik"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="mt-5 flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setExtraTimeModal(null)}
                className="rounded-lg border border-slate-200 px-4 min-h-[40px] text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingExtraTime || extraTimeMinutes < 1 || extraTimeMinutes > 120}
                onClick={() => void handleGrantExtraTime()}
                className="rounded-lg bg-[#1D4ED8] px-4 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                {savingExtraTime ? 'Mengirim...' : `Tambahkan +${extraTimeMinutes} Menit`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Live Session Progress Modal */}
      {editSessionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#0F294D]">
                  Ubah Progress Sesi Siswa
                </h3>
                <p className="text-xs text-slate-500">
                  {editSessionTarget.studentName} · {editSessionTarget.examTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditSessionTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700">Status Sesi</label>
                <select
                  value={editSessionForm.status}
                  onChange={(e) =>
                    setEditSessionForm((p) => ({ ...p, status: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-semibold"
                >
                  <option value="ready">ready</option>
                  <option value="in_progress">in_progress</option>
                  <option value="locked">locked</option>
                  <option value="submitted">submitted</option>
                  <option value="graded">graded</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700">
                  Terjawab (/{editSessionTarget.totalQuestions})
                </label>
                <input
                  type="number"
                  min={0}
                  max={editSessionTarget.totalQuestions || 999}
                  value={editSessionForm.answeredCount}
                  onChange={(e) =>
                    setEditSessionForm((p) => ({ ...p, answeredCount: Number(e.target.value) }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">
                  Pelanggaran (/{editSessionTarget.maxViolations})
                </label>
                <input
                  type="number"
                  min={0}
                  max={editSessionTarget.maxViolations}
                  value={editSessionForm.violationsCount}
                  onChange={(e) =>
                    setEditSessionForm((p) => ({
                      ...p,
                      violationsCount: Number(e.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Skor Integritas</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editSessionForm.integrityScore}
                  onChange={(e) =>
                    setEditSessionForm((p) => ({
                      ...p,
                      integrityScore: Number(e.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700">Tambahan Waktu (mnt)</label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={editSessionForm.extraMinutes}
                  onChange={(e) =>
                    setEditSessionForm((p) => ({ ...p, extraMinutes: Number(e.target.value) }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditSessionTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingSessionEdit}
                onClick={() => void handleSaveSessionEdit()}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-50"
              >
                {savingSessionEdit ? 'Menyimpan...' : 'Simpan Progress'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
