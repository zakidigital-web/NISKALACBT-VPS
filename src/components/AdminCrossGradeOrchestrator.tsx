import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  Edit3,
  KeyRound,
  Layers,
  LayoutList,
  Megaphone,
  MonitorCheck,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { AdminFollowupManager } from './AdminFollowupManager';
import type { Exam, ExamBatch, QuestionBank, SchoolClass, UserRole } from '../types/cbt';

interface AdminCrossGradeOrchestratorProps {
  exams: Exam[];
  userRole: UserRole;
  currentUserId?: string;
  canManageExams?: boolean;
  liveEventCounter: number;
  preselectedBankId?: string | null;
  onConsumePreselectedBank?: () => void;
  onExamsChanged: () => void;
  onOpenMonitor: (examId: string, gradeLevel: string) => void;
  onOpenQuestionBank: () => void;
}

type MainExamTab = 'all_exams' | 'concurrent' | 'followup' | 'archived';
type ScheduleViewMode = 'timeline' | 'list';
type CreateMode = 'single' | 'concurrent';

interface ScheduleConflict {
  otherExamId: string;
  otherTitle: string;
  reasons: string[];
}

interface GradeDraft {
  enabled: boolean;
  gradeLevel: string;
  sourceBankId: string;
  subject: string;
  targetClasses: string;
  durationMinutes: number;
  roomAssignment: string;
}

const SESSION_PRESETS: Array<{ slot: string; label: string; time: string; end: string }> = [
  { slot: 'Sesi 1', label: 'Sesi 1 · 07:30', time: '07:30', end: '09:00' },
  { slot: 'Sesi 2', label: 'Sesi 2 · 09:30', time: '09:30', end: '11:00' },
  { slot: 'Sesi 3', label: 'Sesi 3 · 11:30', time: '11:30', end: '13:00' },
  { slot: 'Sesi 4', label: 'Sesi 4 · 13:30', time: '13:30', end: '15:00' },
];

const DEFAULT_GRADE_DRAFTS: GradeDraft[] = [
  {
    enabled: true,
    gradeLevel: 'Kelas VII',
    sourceBankId: '',
    subject: 'Bahasa Indonesia',
    targetClasses: '',
    durationMinutes: 60,
    roomAssignment: 'Lab Komputer 03',
  },
  {
    enabled: true,
    gradeLevel: 'Kelas VIII',
    sourceBankId: '',
    subject: 'Matematika',
    targetClasses: '',
    durationMinutes: 60,
    roomAssignment: 'Lab Komputer 04',
  },
  {
    enabled: true,
    gradeLevel: 'Kelas IX',
    sourceBankId: '',
    subject: 'IPA Terpadu',
    targetClasses: '',
    durationMinutes: 60,
    roomAssignment: 'Lab Komputer 01 & 02',
  },
];

function toLocalDateTimeInput(iso?: string): string {
  const date = iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getTodayDateInput(): string {
  return toLocalDateTimeInput().split('T')[0];
}

function formatTimeWindow(scheduledAt: string, durationMinutes: number): string {
  const start = new Date(scheduledAt);
  if (Number.isNaN(start.getTime())) return 'Waktu belum diatur';
  const end = new Date(start.getTime() + Math.max(10, durationMinutes) * 60_000);
  const fmt = (d: Date) =>
    d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${fmt(start)}–${fmt(end)} WIB`;
}

function getLocalDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '0000-00-00';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateGroupHeader(dateKey: string): string {
  if (dateKey === '0000-00-00') return 'Tanggal Belum Ditetapkan';
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function splitTokens(raw?: string): string[] {
  return (raw || '')
    .split(/[,&+/|]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function roomsOverlap(roomA?: string, roomB?: string): boolean {
  const a = (roomA || '').trim().toUpperCase();
  const b = (roomB || '').trim().toUpperCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const tokensA = splitTokens(a);
  const tokensB = splitTokens(b);
  return tokensA.some((ta) => tokensB.some((tb) => ta === tb));
}

function targetClassesOverlap(
  gradeA: string,
  classesA: string | undefined,
  gradeB: string,
  classesB: string | undefined
): boolean {
  if (gradeA !== gradeB) return false;
  const listA = splitTokens(classesA);
  const listB = splitTokens(classesB);
  if (listA.length === 0 || listB.length === 0) return true;
  return listA.some((c) => listB.includes(c));
}

function detectScheduleConflicts(
  candidate: {
    id?: string;
    scheduledAt: string;
    durationMinutes: number;
    roomAssignment?: string;
    gradeLevel: string;
    targetClasses?: string;
    status?: string;
    archived?: boolean;
  },
  allExams: Exam[]
): ScheduleConflict[] {
  if (candidate.status === 'closed' || candidate.archived) return [];
  const startA = Date.parse(candidate.scheduledAt);
  if (Number.isNaN(startA)) return [];
  const endA = startA + Math.max(10, candidate.durationMinutes) * 60_000;

  const conflicts: ScheduleConflict[] = [];
  for (const other of allExams) {
    if (candidate.id && other.id === candidate.id) continue;
    if (other.status === 'closed' || other.archived) continue;
    const startB = Date.parse(other.scheduledAt);
    if (Number.isNaN(startB)) continue;
    const endB = startB + Math.max(10, other.durationMinutes) * 60_000;

    const overlapsTime = startA < endB && startB < endA;
    if (!overlapsTime) continue;

    const reasons: string[] = [];
    if (roomsOverlap(candidate.roomAssignment, other.roomAssignment)) {
      reasons.push(`Ruang sama (${other.roomAssignment || 'Lab'})`);
    }
    if (
      targetClassesOverlap(
        candidate.gradeLevel,
        candidate.targetClasses,
        other.gradeLevel,
        other.targetClasses
      )
    ) {
      reasons.push(`Peserta ${other.targetClasses || other.gradeLevel} beririsan waktu`);
    }

    if (reasons.length > 0) {
      conflicts.push({
        otherExamId: other.id,
        otherTitle: other.title,
        reasons,
      });
    }
  }
  return conflicts;
}

function describeProctoringMode(exam: {
  proctoringEnabled?: boolean;
  aiProctoringEnabled?: boolean;
}): string {
  if (exam.proctoringEnabled === false) return 'Tanpa Kamera (Anti-Cheat Browser)';
  if (exam.aiProctoringEnabled === false) return 'Kamera Pengawas (Non-AI)';
  return 'Kamera + AI Proctoring';
}

export const AdminCrossGradeOrchestrator: React.FC<AdminCrossGradeOrchestratorProps> = ({
  exams = [],
  userRole,
  currentUserId,
  canManageExams = true,
  liveEventCounter,
  preselectedBankId,
  onConsumePreselectedBank,
  onExamsChanged,
  onOpenMonitor,
  onOpenQuestionBank,
}) => {
  const isAdmin = userRole === 'admin';
  const canScheduleSingle = isAdmin || (userRole === 'teacher' && canManageExams !== false);
  const canManageThisExam = (ex: Exam) =>
    isAdmin || (userRole === 'teacher' && canManageExams !== false && ex.createdBy === currentUserId);
  const [mainTab, setMainTab] = useState<MainExamTab>('all_exams');
  const [batches, setBatches] = useState<ExamBatch[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [questionBanks, setQuestionBanks] = useState<QuestionBank[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null);

  // Filters for All Exams & Archive
  const [gradeFilter, setGradeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft' | 'closed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('list');

  // Unified Create / Edit Exam Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [createMode, setCreateMode] = useState<CreateMode>('single');
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [saving, setSaving] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  // Single Exam form state (starts from selecting a Question Bank!)
  const [exSourceBankId, setExSourceBankId] = useState('');
  const [exTitle, setExTitle] = useState('');
  const [exSubject, setExSubject] = useState('Matematika');
  const [exGrade, setExGrade] = useState('Kelas IX');
  const [exTargetClasses, setExTargetClasses] = useState('');
  const [exScheduledAt, setExScheduledAt] = useState(`${getTodayDateInput()}T07:30`);
  const [exSessionSlot, setExSessionSlot] = useState('Sesi 1');
  const [exRoom, setExRoom] = useState('Lab Komputer 01');
  const [exDuration, setExDuration] = useState(60);
  const [exKkm, setExKkm] = useState(75);
  const [exMaxViolations, setExMaxViolations] = useState(3);
  const [exStatus, setExStatus] = useState<'active' | 'draft' | 'closed'>('active');
  const [exShuffle, setExShuffle] = useState(false);
  const [exShuffleOptions, setExShuffleOptions] = useState(false);
  const [exProctoring, setExProctoring] = useState(false);
  const [exAiProctoring, setExAiProctoring] = useState(false);
  const [exRequireToken, setExRequireToken] = useState(false);
  const [exShowScoreToStudent, setExShowScoreToStudent] = useState(true);
  const [exAllowStudentReview, setExAllowStudentReview] = useState(false);
  const [exShowCorrectAnswers, setExShowCorrectAnswers] = useState(false);
  const [exRequireFullscreen, setExRequireFullscreen] = useState(false);
  const [exShowLeaderboard, setExShowLeaderboard] = useState(false);

  // Concurrent Batch form state
  const [batchName, setBatchName] = useState('PTS Genap Serentak');
  const [batchDate, setBatchDate] = useState(getTodayDateInput());
  const [batchSessionSlot, setBatchSessionSlot] = useState('Sesi 1');
  const [batchStartTime, setBatchStartTime] = useState('07:30');
  const [batchEndTime, setBatchEndTime] = useState('09:00');
  const [batchStatus, setBatchStatus] = useState<'active' | 'draft'>('active');
  const [batchTokenMode, setBatchTokenMode] = useState<'separate' | 'unified' | 'optional'>('optional');
  const [batchProctoring, setBatchProctoring] = useState(false);
  const [batchAiProctoring, setBatchAiProctoring] = useState(false);
  const [batchShowScoreToStudent, setBatchShowScoreToStudent] = useState(true);
  const [batchAllowStudentReview, setBatchAllowStudentReview] = useState(false);
  const [batchShowCorrectAnswers, setBatchShowCorrectAnswers] = useState(false);
  const [batchRequireFullscreen, setBatchRequireFullscreen] = useState(false);
  const [batchShowLeaderboard, setBatchShowLeaderboard] = useState(false);
  const [batchShuffleQuestions, setBatchShuffleQuestions] = useState(false);
  const [batchShuffleOptions, setBatchShuffleOptions] = useState(false);
  const [gradeDrafts, setGradeDrafts] = useState<GradeDraft[]>(DEFAULT_GRADE_DRAFTS);

  // Broadcast Modal
  const [broadcastBatch, setBroadcastBatch] = useState<ExamBatch | null>(null);
  const [broadcastText, setBroadcastText] = useState(
    'Waktu pengerjaan tersisa 15 menit. Periksa kembali seluruh jawaban sebelum menekan tombol Selesai.'
  );

  const activeQuestionBanks = useMemo(
    () => questionBanks.filter((b) => !b.archived),
    [questionBanks]
  );

  const schedulableQuestionBanks = useMemo(
    () =>
      isAdmin
        ? activeQuestionBanks
        : activeQuestionBanks.filter((b) => b.createdBy === currentUserId),
    [activeQuestionBanks, isAdmin, currentUserId]
  );

  const loadBatchesAndClasses = async () => {
    try {
      const [batchRes, classRes, bankRes] = await Promise.all([
        apiFetch<{ batches: ExamBatch[] }>('/api/batches'),
        apiFetch<{ classes: SchoolClass[] }>('/api/classes').catch(() => ({ classes: [] })),
        apiFetch<{ banks: QuestionBank[] }>('/api/question-banks').catch(() => ({ banks: [] })),
      ]);
      setBatches(batchRes.batches);
      setClasses(classRes.classes);
      setQuestionBanks(bankRes.banks);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat data manajemen ujian.'
      );
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    void loadBatchesAndClasses();
  }, [liveEventCounter, exams.length]);

  // Lookup maps from batches for live stats & wave labels on each exam
  const batchInfoByExamId = useMemo(() => {
    const map = new Map<
      string,
      {
        batchName: string;
        activeSessions: number;
        lockedSessions: number;
        completedSessions: number;
        avgIntegrity: number;
      }
    >();
    for (const b of batches) {
      for (const be of b.exams) {
        map.set(be.id, {
          batchName: b.name,
          activeSessions: be.activeSessions,
          lockedSessions: be.lockedSessions,
          completedSessions: be.completedSessions,
          avgIntegrity: be.avgIntegrity,
        });
      }
    }
    return map;
  }, [batches]);

  const activePoolExams = useMemo(() => exams.filter((e) => !e.archived), [exams]);
  const archivedPoolExams = useMemo(() => exams.filter((e) => Boolean(e.archived)), [exams]);

  const conflictMap = useMemo(() => {
    const map = new Map<string, ScheduleConflict[]>();
    for (const ex of activePoolExams) {
      const list = detectScheduleConflicts(ex, activePoolExams);
      if (list.length > 0) map.set(ex.id, list);
    }
    return map;
  }, [activePoolExams]);

  const modalConflicts = useMemo(() => {
    if (!modalOpen || createMode !== 'single' || !exScheduledAt) return [];
    const parsed = new Date(exScheduledAt);
    if (Number.isNaN(parsed.getTime())) return [];
    return detectScheduleConflicts(
      {
        id: editingExam?.id,
        scheduledAt: parsed.toISOString(),
        durationMinutes: exDuration,
        roomAssignment: exRoom,
        gradeLevel: exGrade,
        targetClasses: exTargetClasses,
        status: exStatus,
      },
      activePoolExams
    );
  }, [
    modalOpen,
    createMode,
    editingExam?.id,
    exScheduledAt,
    exDuration,
    exRoom,
    exGrade,
    exTargetClasses,
    exStatus,
    activePoolExams,
  ]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = mainTab === 'archived' ? archivedPoolExams : activePoolExams;
    return pool
      .filter((ex) => {
        if (gradeFilter !== 'all' && ex.gradeLevel !== gradeFilter) return false;
        if (mainTab !== 'archived' && statusFilter !== 'all' && ex.status !== statusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          ex.title.toLowerCase().includes(q) ||
          ex.subject.toLowerCase().includes(q) ||
          (ex.roomAssignment || '').toLowerCase().includes(q) ||
          (ex.targetClasses || '').toLowerCase().includes(q) ||
          ex.token.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  }, [activePoolExams, archivedPoolExams, mainTab, gradeFilter, statusFilter, searchQuery]);

  const groupedTimelineExams = useMemo(() => {
    const groups = new Map<string, Exam[]>();
    for (const ex of filteredExams) {
      const key = getLocalDateKey(ex.scheduledAt);
      const list = groups.get(key) || [];
      list.push(ex);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredExams]);

  // KPI Metrics
  const openExamsCount = activePoolExams.filter((e) => e.status === 'active').length;
  const draftExamsCount = activePoolExams.filter((e) => e.status === 'draft').length;
  const totalActiveSessions = batches
    .flatMap((b) => b.exams)
    .reduce((acc, e) => acc + e.activeSessions, 0);
  const totalLockedSessions = batches
    .flatMap((b) => b.exams)
    .reduce((acc, e) => acc + e.lockedSessions, 0);

  const buildDefaultGradeDrafts = (banksList: QuestionBank[]): GradeDraft[] =>
    DEFAULT_GRADE_DRAFTS.map((draft) => {
      const matchingBank =
        banksList.find((b) => !b.archived && b.gradeLevel === draft.gradeLevel && b.questionCount > 0) ||
        banksList.find((b) => !b.archived && b.gradeLevel === draft.gradeLevel);
      return {
        ...draft,
        sourceBankId: matchingBank?.id || '',
        subject: matchingBank?.subject || draft.subject,
      };
    });

  // Modal Open Helpers
  const openCreateModal = (initialMode: CreateMode = 'single', initialBankId?: string) => {
    setEditingExam(null);
    setCreateMode(initialMode);
    setShowAdvancedOptions(false);

    const chosenBank =
      (initialBankId ? schedulableQuestionBanks.find((b) => b.id === initialBankId) : undefined) ||
      schedulableQuestionBanks.find((b) => b.questionCount > 0) ||
      schedulableQuestionBanks[0];

    setExSourceBankId(chosenBank?.id || '');
    setExTitle(chosenBank?.title || '');
    setExSubject(chosenBank?.subject || 'Matematika');
    setExGrade(chosenBank?.gradeLevel || 'Kelas IX');
    setExTargetClasses('');
    setExScheduledAt(`${getTodayDateInput()}T07:30`);
    setExSessionSlot('Sesi 1');
    setExRoom('Lab Komputer 01');
    setExDuration(60);
    setExKkm(75);
    setExMaxViolations(3);
    setExStatus('active');
    setExShuffle(false);
    setExShuffleOptions(false);
    setExProctoring(false);
    setExAiProctoring(false);
    setExRequireToken(false);
    setExShowScoreToStudent(true);
    setExAllowStudentReview(false);
    setExShowCorrectAnswers(false);
    setExRequireFullscreen(false);
    setExShowLeaderboard(false);

    setBatchName('PTS Genap Serentak');
    setBatchDate(getTodayDateInput());
    setBatchSessionSlot('Sesi 1');
    setBatchStartTime('07:30');
    setBatchEndTime('09:00');
    setBatchStatus('active');
    setBatchTokenMode('optional');
    setBatchProctoring(false);
    setBatchAiProctoring(false);
    setBatchShowScoreToStudent(true);
    setBatchAllowStudentReview(false);
    setBatchShowCorrectAnswers(false);
    setBatchRequireFullscreen(false);
    setBatchShowLeaderboard(false);
    setBatchShuffleQuestions(false);
    setBatchShuffleOptions(false);
    setGradeDrafts(buildDefaultGradeDrafts(activeQuestionBanks));
    setModalOpen(true);
  };

  // Auto-open schedule modal when handed off from Bank Soal ("Jadwalkan Ujian")
  useEffect(() => {
    if (!preselectedBankId || loadingBatches) return;
    if (canScheduleSingle) {
      openCreateModal('single', preselectedBankId);
    }
    onConsumePreselectedBank?.();
  }, [preselectedBankId, loadingBatches, schedulableQuestionBanks.length]);

  const handleSelectSingleBank = (bankId: string) => {
    setExSourceBankId(bankId);
    const chosen = schedulableQuestionBanks.find((b) => b.id === bankId);
    if (chosen) {
      setExTitle(chosen.title);
      setExSubject(chosen.subject);
      setExGrade(chosen.gradeLevel);
      setExTargetClasses('');
    }
  };

  const openEditExam = (ex: Exam) => {
    setEditingExam(ex);
    setCreateMode('single');
    setShowAdvancedOptions(false);
    setExSourceBankId(ex.sourceBankId || '');
    setExTitle(ex.title);
    setExSubject(ex.subject);
    setExGrade(ex.gradeLevel);
    setExTargetClasses(ex.targetClasses || '');
    setExScheduledAt(toLocalDateTimeInput(ex.scheduledAt));
    setExSessionSlot(ex.sessionSlot || 'Sesi 1');
    setExRoom(ex.roomAssignment || 'Lab Komputer 01');
    setExDuration(ex.durationMinutes);
    setExKkm(ex.kkm);
    setExMaxViolations(ex.maxViolations);
    setExStatus(ex.status);
    setExShuffle(ex.shuffleQuestions);
    setExShuffleOptions(Boolean(ex.shuffleOptions));
    setExProctoring(ex.proctoringEnabled);
    setExAiProctoring(ex.aiProctoringEnabled !== false);
    setExRequireToken(ex.requireToken === true);
    setExShowScoreToStudent(ex.showScoreToStudent !== false);
    setExAllowStudentReview(Boolean(ex.allowStudentReview));
    setExShowCorrectAnswers(Boolean(ex.showCorrectAnswers));
    setExRequireFullscreen(Boolean(ex.requireFullscreen));
    setExShowLeaderboard(Boolean(ex.showLeaderboard));
    setModalOpen(true);
  };

  const applySessionPresetSingle = (preset: { slot: string; time: string }) => {
    setExSessionSlot(preset.slot);
    const datePart = exScheduledAt.includes('T')
      ? exScheduledAt.split('T')[0]
      : getTodayDateInput();
    setExScheduledAt(`${datePart}T${preset.time}`);
  };

  const matchesGradeLevel = (cls: SchoolClass, targetGrade: string): boolean => {
    const normalizeGradeToken = (raw: string): string => {
      const upper = raw.toUpperCase();
      if (upper.includes('IX') || /\b9\b|^9/.test(upper)) return 'IX';
      if (upper.includes('VIII') || /\b8\b|^8/.test(upper)) return 'VIII';
      if (upper.includes('VII') || /\b7\b|^7/.test(upper)) return 'VII';
      return upper.replace(/KELAS/g, '').trim();
    };
    const targetToken = normalizeGradeToken(targetGrade);
    return (
      cls.gradeLevel === targetGrade ||
      normalizeGradeToken(cls.gradeLevel) === targetToken ||
      normalizeGradeToken(cls.name) === targetToken
    );
  };

  const toggleTargetClass = (clsNameItem: string) => {
    const current = exTargetClasses
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.includes(clsNameItem);
    const next = exists ? current.filter((c) => c !== clsNameItem) : [...current, clsNameItem];
    setExTargetClasses(next.join(', '));
  };

  const toggleBatchGradeClass = (draftIdx: number, clsNameItem: string) => {
    setGradeDrafts((prev) =>
      prev.map((item, i) => {
        if (i !== draftIdx) return item;
        const current = item.targetClasses
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const exists = current.includes(clsNameItem);
        const next = exists
          ? current.filter((c) => c !== clsNameItem)
          : [...current, clsNameItem];
        return { ...item, targetClasses: next.join(', ') };
      })
    );
  };

  // Save Single Exam or Concurrent Wave
  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      if (createMode === 'single' || editingExam) {
        if (!editingExam && !exSourceBankId) {
          setErrorMsg('Pilih paket soal dari Bank Soal terlebih dahulu sebelum menjadwalkan ujian.');
          setSaving(false);
          return;
        }
        const payload: Record<string, unknown> = {
          title: exTitle.trim(),
          subject: exSubject.trim(),
          gradeLevel: exGrade,
          targetClasses: exTargetClasses.trim(),
          scheduledAt: new Date(exScheduledAt).toISOString(),
          sessionSlot: exSessionSlot,
          roomAssignment: exRoom.trim(),
          durationMinutes: exDuration,
          kkm: exKkm,
          maxViolations: exMaxViolations,
          status: exStatus,
          shuffleQuestions: exShuffle,
          shuffleOptions: exShuffleOptions,
          proctoringEnabled: exProctoring,
          aiProctoringEnabled: exProctoring ? exAiProctoring : false,
          requireToken: exRequireToken,
          showScoreToStudent: exShowScoreToStudent,
          allowStudentReview: exAllowStudentReview,
          showCorrectAnswers: exAllowStudentReview ? exShowCorrectAnswers : false,
          requireFullscreen: exRequireFullscreen,
          showLeaderboard: exShowLeaderboard,
          sourceBankId: exSourceBankId || undefined,
        };

        if (editingExam) {
          await apiFetch(`/api/exams/${editingExam.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
          setStatusMsg(`Pengaturan ujian "${exTitle.trim()}" berhasil diperbarui.`);
        } else {
          const res = await apiFetch<{ exam: Exam }>('/api/exams', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setStatusMsg(
            exRequireToken
              ? `Ujian "${res.exam.title}" dijadwalkan dengan ${res.exam.questionCount || 0} soal siap (Token: ${res.exam.token}).`
              : `Ujian "${res.exam.title}" dijadwalkan dengan ${res.exam.questionCount || 0} soal siap (Tanpa Token — langsung sesuai jadwal kelas).`
          );
        }
      } else {
        const activeGrades = gradeDrafts
          .filter((g) => g.enabled && (g.sourceBankId || g.subject.trim()))
          .map((g) => ({
            gradeLevel: g.gradeLevel,
            sourceBankId: g.sourceBankId || undefined,
            subject: g.subject.trim(),
            targetClasses: g.targetClasses.trim(),
            durationMinutes: g.durationMinutes,
            kkm: 75,
            roomAssignment: g.roomAssignment.trim() || 'Lab Komputer Terjadwal',
          }));

        if (activeGrades.length === 0) {
          setErrorMsg('Centang minimal satu jenjang kelas (VII, VIII, atau IX) dan pilih paket soalnya.');
          setSaving(false);
          return;
        }

        await apiFetch('/api/batches', {
          method: 'POST',
          body: JSON.stringify({
            name: batchName.trim(),
            sessionSlot: batchSessionSlot,
            scheduledDate: batchDate,
            startTime: batchStartTime,
            endTime: batchEndTime,
            status: batchStatus,
            unifiedTokenMode: batchTokenMode === 'unified',
            requireToken: batchTokenMode !== 'optional',
            proctoringEnabled: batchProctoring,
            aiProctoringEnabled: batchProctoring ? batchAiProctoring : false,
            showScoreToStudent: batchShowScoreToStudent,
            allowStudentReview: batchAllowStudentReview,
            showCorrectAnswers: batchAllowStudentReview ? batchShowCorrectAnswers : false,
            requireFullscreen: batchRequireFullscreen,
            showLeaderboard: batchShowLeaderboard,
            shuffleQuestions: batchShuffleQuestions,
            shuffleOptions: batchShuffleOptions,
            gradeConfigs: activeGrades,
          }),
        });

        setStatusMsg(
          `Paket serentak "${batchName.trim()}" (${activeGrades.length} jenjang) berhasil dijadwalkan lengkap dengan soal dari Bank Soal.`
        );
        setMainTab('concurrent');
      }

      setModalOpen(false);
      await loadBatchesAndClasses();
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.');
    } finally {
      setSaving(false);
    }
  };

  // Single-exam quick actions
  const handleQuickExamPatch = async (
    exam: Exam,
    patch: { status?: 'active' | 'draft' | 'closed'; rotateToken?: boolean }
  ) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ exam: Exam }>(`/api/exams/${exam.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (patch.rotateToken) {
        setStatusMsg(`Token ujian "${exam.subject}" diperbarui menjadi ${res.exam.token}.`);
      } else if (patch.status) {
        setStatusMsg(
          `Status ujian "${exam.subject}" diubah menjadi ${
            patch.status === 'active'
              ? 'Aktif (Dibuka)'
              : patch.status === 'draft'
                ? 'Terjadwal (Draft)'
                : 'Ditutup'
          }.`
        );
      }
      await loadBatchesAndClasses();
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status ujian.');
    }
  };

  const handleArchiveExam = async (exam: Exam, archived: boolean) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/exams/${exam.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      });
      setStatusMsg(
        archived
          ? `Ujian "${exam.title}" telah dipindahkan ke Arsip dan dinonaktifkan dari jadwal aktif.`
          : `Ujian "${exam.title}" berhasil dipulihkan dari Arsip (status Draft).`
      );
      await loadBatchesAndClasses();
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status arsip ujian.');
    }
  };

  const handleDeleteExam = async (exam: Exam) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/exams/${exam.id}`, { method: 'DELETE' });
      setStatusMsg(`Ujian "${exam.title}" telah dihapus.`);
      await loadBatchesAndClasses();
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus ujian.');
    }
  };

  // Concurrent Batch Bulk Actions
  const handleBulkAction = async (
    batchId: string,
    action: 'activate_all' | 'close_all' | 'rotate_all_tokens' | 'broadcast_announcement',
    extra?: { message?: string; unifiedToken?: boolean }
  ) => {
    setBusyBatchId(batchId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        affectedExams?: number;
        notifiedStudents?: number;
        updatedTokens?: Array<{ gradeLevel: string; token: string }>;
      }>(`/api/batches/${batchId}/bulk-action`, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      });

      if (action === 'activate_all') {
        setStatusMsg(
          `Seluruh ujian dalam paket (${res.affectedExams || 0} jenjang) berhasil dibuka serentak.`
        );
      } else if (action === 'close_all') {
        setStatusMsg(
          `Seluruh ujian dalam paket (${res.affectedExams || 0} jenjang) berhasil ditutup serentak.`
        );
      } else if (action === 'rotate_all_tokens') {
        const summary = (res.updatedTokens || [])
          .map((t) => `${t.gradeLevel}: ${t.token}`)
          .join(' · ');
        setStatusMsg(`Token serentak berhasil diperbarui (${summary}).`);
      } else if (action === 'broadcast_announcement') {
        setStatusMsg(
          `Pengumuman berhasil dikirim real-time ke ${res.notifiedStudents || 0} siswa peserta.`
        );
        setBroadcastBatch(null);
      }

      await loadBatchesAndClasses();
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan aksi serentak.');
    } finally {
      setBusyBatchId(null);
    }
  };

  useEffect(() => {
    if (modalOpen) {
      void loadBatchesAndClasses();
    }
  }, [modalOpen]);

  const classesForSelectedExamGrade = classes.filter((c) => matchesGradeLevel(c, exGrade));

  const renderExamCard = (ex: Exam) => {
    const conflicts = conflictMap.get(ex.id) || [];
    const batchInfo = batchInfoByExamId.get(ex.id);
    const hasNoQuestions = (ex.questionCount || 0) === 0;

    return (
      <div
        key={ex.id}
        className={`rounded-xl border bg-white p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 ${
          conflicts.length > 0 ? 'border-amber-300' : 'border-slate-200'
        }`}
      >
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="font-mono font-bold text-[#1D4ED8] tabular-nums">
              {formatTimeWindow(ex.scheduledAt, ex.durationMinutes)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-[#0F294D]">{ex.gradeLevel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">{ex.subject}</span>
            <span aria-hidden="true">·</span>
            <span>{ex.sessionSlot || 'Sesi 1'}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                ex.archived
                  ? 'text-[#B45309]'
                  : ex.status === 'active'
                    ? 'text-[#15803D]'
                    : ex.status === 'draft'
                      ? 'text-[#B45309]'
                      : 'text-slate-500'
              }`}
            >
              {ex.archived
                ? 'Diarsipkan'
                : ex.status === 'active'
                  ? 'Aktif (Dibuka)'
                  : ex.status === 'draft'
                    ? 'Draft (Belum Dibuka)'
                    : 'Ditutup'}
            </span>
            {batchInfo && !ex.archived && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#1D4ED8] font-medium">
                  Paket Serentak: {batchInfo.batchName}
                </span>
              </>
            )}
          </div>

          <h3 className="text-base font-bold text-slate-900">{ex.title}</h3>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              {new Date(ex.scheduledAt).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </span>
            <span>
              Kelas:{' '}
              <strong className="text-slate-800">
                {ex.targetClasses || `Semua ${ex.gradeLevel}`}
              </strong>
            </span>
            <span>Ruang: {ex.roomAssignment || 'Lab Komputer'}</span>
            <span className="font-mono tabular-nums">
              {ex.durationMinutes} mnt · KKM {ex.kkm}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-0.5">
            <span className="font-mono tabular-nums">
              {ex.requireToken === false ? (
                <strong className="text-[#15803D]">Tanpa Token (Opsional)</strong>
              ) : (
                <>
                  Token: <strong className="text-[#1D4ED8] tracking-wider">{ex.token}</strong>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-slate-700">
              <Camera className="h-3.5 w-3.5 text-[#1D4ED8]" />
              {describeProctoringMode(ex)}
            </span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                hasNoQuestions ? 'text-[#B45309]' : 'text-[#15803D]'
              }`}
            >
              {hasNoQuestions ? '0 soal (pilih paket di Ubah)' : `${ex.questionCount} soal siap`}
            </span>
            {ex.sourceBankTitle && (
              <span className="text-slate-500 truncate max-w-[240px]">
                Bank: {ex.sourceBankTitle}
              </span>
            )}
            {batchInfo && (batchInfo.activeSessions > 0 || batchInfo.lockedSessions > 0) && (
              <span className="font-mono tabular-nums text-slate-600">
                Online: <strong className="text-[#15803D]">{batchInfo.activeSessions}</strong>
                {batchInfo.lockedSessions > 0 && (
                  <>
                    {' '}
                    · Terkunci:{' '}
                    <strong className="text-[#B91C1C]">{batchInfo.lockedSessions}</strong>
                  </>
                )}
              </span>
            )}
          </div>

          {conflicts.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#92400E] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
              <div>
                <span className="font-semibold">Jadwal Beririsan:</span>{' '}
                {conflicts
                  .map((c) => `"${c.otherTitle}" (${c.reasons.join(', ')})`)
                  .join('; ')}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {ex.archived ? (
            <>
              {canManageThisExam(ex) && (
                <button
                  type="button"
                  onClick={() => void handleArchiveExam(ex, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 min-h-[38px] text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap cursor-pointer"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Pulihkan
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleDeleteExam(ex)}
                  className="rounded-lg border border-slate-200 p-2 min-h-[38px] text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                  title="Hapus Permanen"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          ) : (
            <>
              {canManageThisExam(ex) &&
                (ex.status !== 'active' ? (
                  <button
                    type="button"
                    onClick={() => void handleQuickExamPatch(ex, { status: 'active' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-3 min-h-[38px] text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Aktifkan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleQuickExamPatch(ex, { status: 'closed' })}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 min-h-[38px] text-xs font-semibold text-[#B45309] hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                  >
                    <Square className="h-3 w-3" />
                    Tutup
                  </button>
                ))}

              <button
                type="button"
                onClick={() => onOpenMonitor(ex.id, ex.gradeLevel)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 min-h-[38px] text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] whitespace-nowrap cursor-pointer"
              >
                <MonitorCheck className="h-3.5 w-3.5" />
                Pantau
              </button>

              {canManageThisExam(ex) && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditExam(ex)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 min-h-[38px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Ubah
                  </button>

                  {ex.requireToken !== false && (
                    <button
                      type="button"
                      onClick={() => void handleQuickExamPatch(ex, { rotateToken: true })}
                      className="rounded-lg border border-slate-200 p-2 min-h-[38px] text-slate-600 hover:bg-slate-50 cursor-pointer"
                      title="Acak Token Baru"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleArchiveExam(ex, true)}
                    className="rounded-lg border border-slate-200 p-2 min-h-[38px] text-slate-600 hover:border-amber-200 hover:bg-amber-50 hover:text-[#B45309] cursor-pointer"
                    title="Arsipkan (Nonaktifkan dari jadwal aktif)"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteExam(ex)}
                    className="rounded-lg border border-slate-200 p-2 min-h-[38px] text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                    title="Hapus Ujian"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const selectedSingleBank = activeQuestionBanks.find((b) => b.id === exSourceBankId);

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Top Unified Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1D4ED8]">
            Langkah 2 · Pilih Paket dari Bank Soal Lalu Jadwalkan Ujian
          </p>
          <h1 className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900">
            Manajemen Ujian
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
            Jadwalkan ujian satuan (per kelas) atau serentak (VII–IX) dengan memilih paket soal yang sudah disiapkan di Bank Soal — tidak perlu mengisi soal ulang.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenQuestionBank}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 min-h-[40px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="h-4 w-4 text-[#1D4ED8]" />
            Bank Soal ({activeQuestionBanks.length})
          </button>
          {canScheduleSingle && (
            <button
              type="button"
              onClick={() => openCreateModal('single')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Jadwalkan Ujian
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* 4-Column Compact KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Ujian Aktif Dibuka</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
            {openExamsCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            dari {activePoolExams.length} jadwal ({draftExamsCount} draft)
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Paket Serentak</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F294D] tabular-nums">
            {batches.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Kelompok sesi VII · VIII · IX</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Peserta Mengerjakan</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#1D4ED8] tabular-nums">
            {totalActiveSessions}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {totalLockedSessions > 0 ? (
              <span className="font-semibold text-[#B91C1C]">
                {totalLockedSessions} sesi terkunci
              </span>
            ) : (
              'Tidak ada sesi terkunci'
            )}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Arsip Ujian</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
            {archivedPoolExams.length}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Nonaktif & tersimpan aman</p>
        </div>
      </div>

      {/* Main 4-Tab Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full sm:w-fit">
          {[
            { id: 'all_exams' as MainExamTab, label: `Semua Ujian (${activePoolExams.length})` },
            { id: 'concurrent' as MainExamTab, label: `Kendali Serentak (${batches.length})` },
            { id: 'followup' as MainExamTab, label: 'Susulan & Remedial' },
            { id: 'archived' as MainExamTab, label: `Arsip (${archivedPoolExams.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMainTab(t.id)}
              className={`rounded-md px-3.5 min-h-[38px] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                mainTab === t.id
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {mainTab === 'concurrent' && isAdmin && (
          <button
            type="button"
            onClick={() => openCreateModal('concurrent')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3.5 min-h-[38px] text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" />
            Buat Paket Serentak (VII–IX)
          </button>
        )}
      </div>

      {/* TAB: SUSULAN & REMEDIAL OTOMATIS */}
      {mainTab === 'followup' && (
        <AdminFollowupManager
          exams={exams}
          onFollowupAssigned={onExamsChanged}
        />
      )}

      {/* TAB 1 & TAB 3: ALL EXAMS & ARCHIVED EXAMS */}
      {(mainTab === 'all_exams' || mainTab === 'archived') && (
        <section className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama ujian, mapel, kelas (IX-A), ruang, atau token..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {mainTab === 'all_exams' && (
                  <select
                    aria-label="Filter status ujian"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'all' | 'active' | 'draft' | 'closed')
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
                  >
                    <option value="all">Semua Status</option>
                    <option value="active">Aktif (Dibuka)</option>
                    <option value="draft">Draft (Belum Dibuka)</option>
                    <option value="closed">Ditutup</option>
                  </select>
                )}

                <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      viewMode === 'list' ? 'bg-white text-[#0F294D] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <LayoutList className="h-3.5 w-3.5" />
                    Daftar
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('timeline')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      viewMode === 'timeline'
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Per Hari
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit overflow-x-auto">
                {['all', 'Kelas VII', 'Kelas VIII', 'Kelas IX', 'Tryout SD'].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradeFilter(g)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      gradeFilter === g
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g === 'all' ? 'Semua Jenjang' : g}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Menampilkan{' '}
                <strong className="font-mono text-slate-800">{filteredExams.length}</strong>{' '}
                {mainTab === 'archived' ? 'ujian diarsipkan' : 'jadwal ujian'}
              </p>
            </div>
          </div>

          {filteredExams.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                {mainTab === 'archived'
                  ? 'Belum ada ujian yang diarsipkan. Ujian yang sudah selesai dilaksanakan dapat diarsipkan agar daftar jadwal aktif tetap bersih.'
                  : 'Belum ada jadwal ujian yang cocok dengan filter ini.'}
              </p>
              {mainTab === 'all_exams' && canScheduleSingle && (
                <button
                  type="button"
                  onClick={() => openCreateModal('single')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Buat Ujian Pertama
                </button>
              )}
            </div>
          ) : viewMode === 'timeline' ? (
            <div className="space-y-6">
              {groupedTimelineExams.map(([dateKey, dayExams]) => (
                <div key={dateKey} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-[#1D4ED8]" />
                      <h2 className="text-sm font-bold text-[#0F294D]">
                        {formatDateGroupHeader(dateKey)}
                      </h2>
                    </div>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {dayExams.length} ujian
                    </span>
                  </div>
                  <div className="space-y-3">{dayExams.map(renderExamCard)}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">{filteredExams.map(renderExamCard)}</div>
          )}
        </section>
      )}

      {/* TAB 2: CONCURRENT MULTI-GRADE WAVE CONTROL */}
      {mainTab === 'concurrent' && (
        <section className="space-y-5">
          {loadingBatches ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : batches.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                Belum ada paket ujian serentak lintas jenjang. Gunakan tombol di bawah jika ingin menjalankan ujian Kelas VII, VIII, dan IX secara bersamaan dalam satu sesi.
              </p>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => openCreateModal('concurrent')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Buat Paket Serentak
                </button>
              )}
            </div>
          ) : (
            batches.map((batch) => {
              const isBusy = busyBatchId === batch.id;
              return (
                <div
                  key={batch.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  {/* Wave Header + 1-Click Mass Controls */}
                  <div className="border-b border-slate-200 bg-[#F8FAFC] p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#0F294D]">
                          <Layers className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          {batch.sessionSlot}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {batch.startTime}–{batch.endTime} WIB
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            batch.status === 'active'
                              ? 'text-[#15803D]'
                              : batch.status === 'closed'
                                ? 'text-slate-600'
                                : 'text-[#B45309]'
                          }`}
                        >
                          {batch.status === 'active'
                            ? 'Sedang Dibuka'
                            : batch.status === 'closed'
                              ? 'Sesi Ditutup'
                              : 'Terjadwal'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {batch.unifiedTokenMode
                            ? '1 Token untuk Semua Jenjang'
                            : 'Token Terpisah per Jenjang'}
                        </span>
                      </div>
                      <h2 className="mt-1 text-base sm:text-lg font-bold text-slate-900">
                        {batch.name}
                      </h2>
                    </div>

                    {isAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        {batch.status !== 'active' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleBulkAction(batch.id, 'activate_all')}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 min-h-[38px] text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Buka Semua
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleBulkAction(batch.id, 'close_all')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-[#B91C1C] hover:bg-red-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <Square className="h-3.5 w-3.5" />
                            Tutup Semua
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleBulkAction(batch.id, 'rotate_all_tokens', {
                              unifiedToken: false,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Acak Token
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleBulkAction(batch.id, 'rotate_all_tokens', {
                              unifiedToken: true,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[38px] text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Samakan 1 Token
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setBroadcastBatch(batch)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-3 min-h-[38px] text-xs font-semibold text-white hover:bg-[#173a6b] whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <Megaphone className="h-3.5 w-3.5" />
                          Kirim Pengumuman
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Exams inside this concurrent wave */}
                  <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
                    {batch.exams.map((ex) => {
                      const fullExam = exams.find((item) => item.id === ex.id);
                      const tokenOptional = fullExam?.requireToken === false;
                      return (
                        <div
                          key={ex.id}
                          className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#0F294D]">{ex.gradeLevel}</span>
                              <span
                                className={`font-semibold ${
                                  ex.status === 'active' ? 'text-[#15803D]' : 'text-slate-500'
                                }`}
                              >
                                {ex.status === 'active'
                                  ? 'Dibuka'
                                  : ex.status === 'draft'
                                    ? 'Draft'
                                    : 'Ditutup'}
                              </span>
                            </div>

                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{ex.subject}</h3>
                              <p className="text-xs text-slate-500 line-clamp-1">{ex.title}</p>
                            </div>

                            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 flex items-center justify-between">
                              <span className="text-[11px] font-medium text-slate-500">
                                {tokenOptional ? 'Kebijakan Masuk' : 'Token Masuk'}
                              </span>
                              <span
                                className={`font-mono text-xs sm:text-sm font-bold tracking-wider ${
                                  tokenOptional ? 'text-[#15803D]' : 'text-[#1D4ED8]'
                                }`}
                              >
                                {tokenOptional ? 'TANPA TOKEN' : ex.token}
                              </span>
                            </div>

                            <div className="text-xs text-slate-600 space-y-1">
                              <p>
                                Ruang:{' '}
                                <span className="font-medium text-slate-900">
                                  {ex.roomAssignment}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {describeProctoringMode(fullExam || ex)}
                              </p>
                              <p className="font-mono tabular-nums text-slate-500">
                                {ex.questionCount || 0} soal · {ex.durationMinutes} mnt · KKM{' '}
                                {ex.kkm}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-3 border-t border-slate-100 pt-3">
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div className="rounded-lg bg-[#F8FAFC] py-1.5">
                                <p className="font-mono text-sm font-bold text-[#1D4ED8] tabular-nums">
                                  {ex.activeSessions}
                                </p>
                                <p className="text-[10px] text-slate-500">Aktif</p>
                              </div>
                              <div className="rounded-lg bg-[#F8FAFC] py-1.5">
                                <p className="font-mono text-sm font-bold text-[#B91C1C] tabular-nums">
                                  {ex.lockedSessions}
                                </p>
                                <p className="text-[10px] text-slate-500">Terkunci</p>
                              </div>
                              <div className="rounded-lg bg-[#F8FAFC] py-1.5">
                                <p className="font-mono text-sm font-bold text-[#15803D] tabular-nums">
                                  {ex.completedSessions}
                                </p>
                                <p className="text-[10px] text-slate-500">Selesai</p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              {isAdmin && fullExam ? (
                                <button
                                  type="button"
                                  onClick={() => openEditExam(fullExam)}
                                  className="font-semibold text-slate-600 hover:text-[#0F294D] hover:underline cursor-pointer"
                                >
                                  Ubah Jadwal
                                </button>
                              ) : (
                                <span className="text-slate-400">{ex.questionCount || 0} soal</span>
                              )}
                              <button
                                type="button"
                                onClick={() => onOpenMonitor(ex.id, ex.gradeLevel)}
                                className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                              >
                                {ex.lockedSessions > 0 && (
                                  <ShieldAlert className="h-3.5 w-3.5 text-[#B91C1C]" />
                                )}
                                Pantau Live
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* UNIFIED CREATE / EDIT EXAM MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  {editingExam ? 'Ubah Pengaturan Ujian' : 'Jadwalkan Ujian CBT Baru'}
                </p>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingExam ? editingExam.title : 'Pilih Jenis Ujian yang Ingin Dibuat'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Mode Switcher when creating a new exam */}
            {!editingExam && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCreateMode('single')}
                  className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    createMode === 'single'
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold">Ujian Satuan (1 Mapel / Kelas)</p>
                  <p className="mt-1 text-[11px] text-slate-600 leading-snug">
                    Ulangan harian, susulan, atau ujian khusus kelas tertentu (misal hanya IX-A).
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode('concurrent')}
                  className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    createMode === 'concurrent'
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="text-xs font-bold">Paket Serentak (Kelas VII, VIII & IX)</p>
                  <p className="mt-1 text-[11px] text-slate-600 leading-snug">
                    Untuk PTS/PAS serentak di jam sama — buka, tutup, atau umumkan sekaligus dalam 1 klik.
                  </p>
                </button>
              </div>
            )}

            <form onSubmit={handleSubmitModal} className="space-y-4">
              {createMode === 'single' || editingExam ? (
                <>
                  {/* Step 1: Pick Prepared Question Bank Packet */}
                  <div className="rounded-xl border border-blue-200 bg-[#EFF6FF]/60 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="exam-source-bank"
                        className="block text-xs font-bold text-[#0F294D]"
                      >
                        1. Pilih Paket Soal dari Bank Soal
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setModalOpen(false);
                          onOpenQuestionBank();
                        }}
                        className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        + Buat Paket Soal Dulu
                      </button>
                    </div>
                    <select
                      id="exam-source-bank"
                      value={exSourceBankId}
                      onChange={(e) => handleSelectSingleBank(e.target.value)}
                      required={!editingExam}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none"
                    >
                      <option value="">
                        {schedulableQuestionBanks.length === 0
                          ? isAdmin
                            ? 'Belum ada paket soal — buat dulu di menu Bank Soal'
                            : 'Belum ada paket soal milik Anda — buat atau duplikasi dulu di Bank Soal'
                          : editingExam
                            ? '-- Pertahankan soal yang sudah ada --'
                            : '-- Pilih paket soal siap pakai --'}
                      </option>
                      {schedulableQuestionBanks.map((bk) => (
                        <option key={bk.id} value={bk.id}>
                          [{bk.gradeLevel}] {bk.subject} — {bk.title} ({bk.questionCount} soal)
                        </option>
                      ))}
                    </select>
                    {!isAdmin && (
                      <p className="text-[11px] text-slate-600">
                        Guru hanya dapat memilih bank soal buatan sendiri atau hasil duplikasi milik sendiri.
                      </p>
                    )}
                    {selectedSingleBank && (
                      <p className="text-[11px] text-[#15803D] font-medium">
                        ✓ {selectedSingleBank.questionCount} butir soal dari paket ini otomatis terpasang — tidak perlu mengisi soal lagi.
                      </p>
                    )}
                  </div>

                  {/* Title & Grade/Subject (auto-filled from Bank Soal, editable if needed) */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-7">
                      <label className="block text-xs font-semibold text-slate-700">
                        Judul Jadwal Ujian
                      </label>
                      <input
                        type="text"
                        value={exTitle}
                        onChange={(e) => setExTitle(e.target.value)}
                        placeholder="Otomatis terisi dari paket soal"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-semibold text-slate-700">
                        Jenjang Kelas
                      </label>
                      <select
                        value={exGrade}
                        onChange={(e) => {
                          setExGrade(e.target.value);
                          setExTargetClasses('');
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      >
                        <option value="Kelas VII">Kelas VII</option>
                        <option value="Kelas VIII">Kelas VIII</option>
                        <option value="Kelas IX">Kelas IX</option>
                        <option value="Tryout SD">Tryout SD</option>
                      </select>
                    </div>
                  </div>

                  {/* Quick Target Classes Picker */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        2. Kelas Peserta (kosongkan = semua kelas di {exGrade})
                      </label>
                      {classesForSelectedExamGrade.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExTargetClasses('')}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                              !exTargetClasses.trim()
                                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            Semua {exGrade}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExTargetClasses(
                                classesForSelectedExamGrade.map((c) => c.name).join(', ')
                              )
                            }
                            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Pilih Semua
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      type="text"
                      value={exTargetClasses}
                      onChange={(e) => setExTargetClasses(e.target.value)}
                      placeholder={`Kosongkan untuk semua ${exGrade}, atau klik kelas di bawah`}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                    {classesForSelectedExamGrade.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {classesForSelectedExamGrade.map((c) => {
                          const active = exTargetClasses
                            .split(',')
                            .map((s) => s.trim())
                            .includes(c.name);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleTargetClass(c.name)}
                              className={`rounded-md border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                active
                                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {c.name} ({c.studentCount} siswa)
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Belum ada data kelas {exGrade} terdaftar (atau ketik manual dipisahkan koma).
                      </p>
                    )}
                  </div>

                  {/* Quick Session Presets + Date/Time + Room + Duration */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700">
                        3. Jadwal, Ruang & Durasi
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SESSION_PRESETS.map((p) => (
                          <button
                            key={p.slot}
                            type="button"
                            onClick={() => applySessionPresetSingle(p)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                              exSessionSlot === p.slot
                                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="datetime-local"
                        value={exScheduledAt}
                        onChange={(e) => setExScheduledAt(e.target.value)}
                        required
                        className="sm:col-span-5 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                      />
                      <input
                        type="text"
                        value={exRoom}
                        onChange={(e) => setExRoom(e.target.value)}
                        placeholder="Ruang / Lab 01"
                        className="sm:col-span-3 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                      />
                      <input
                        type="number"
                        min={10}
                        max={240}
                        value={exDuration}
                        onChange={(e) => setExDuration(Number(e.target.value))}
                        title="Durasi (menit)"
                        className="sm:col-span-2 rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs"
                      />
                      <select
                        value={exStatus}
                        onChange={(e) => setExStatus(e.target.value as 'active' | 'draft' | 'closed')}
                        className="sm:col-span-2 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold"
                      >
                        <option value="active">Aktif</option>
                        <option value="draft">Draft</option>
                        <option value="closed">Tutup</option>
                      </select>
                    </div>
                  </div>

                  {modalConflicts.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-[#92400E] flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
                      <div>
                        <strong>Perhatian — Jadwal Beririsan:</strong>{' '}
                        {modalConflicts
                          .map((c) => `"${c.otherTitle}" (${c.reasons.join(', ')})`)
                          .join('; ')}
                      </div>
                    </div>
                  )}

                  {/* Compact Camera & Token Policy */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F294D]">
                        Pengawasan Kamera
                      </label>
                      <select
                        value={!exProctoring ? 'none' : exAiProctoring ? 'ai' : 'camera_only'}
                        onChange={(e) => {
                          if (e.target.value === 'none') {
                            setExProctoring(false);
                            setExAiProctoring(false);
                          } else if (e.target.value === 'camera_only') {
                            setExProctoring(true);
                            setExAiProctoring(false);
                          } else {
                            setExProctoring(true);
                            setExAiProctoring(true);
                          }
                        }}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="ai">Kamera + AI Proctoring</option>
                        <option value="camera_only">Kamera Pengawas (Non-AI)</option>
                        <option value="none">Tanpa Kamera (Anti-Cheat Browser)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F294D]">
                        Token Masuk Ujian
                      </label>
                      <select
                        value={exRequireToken ? 'required' : 'optional'}
                        onChange={(e) => setExRequireToken(e.target.value === 'required')}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="optional">Masuk dengan Akun (Tanpa Token)</option>
                        <option value="required">Wajib Token 6 Karakter</option>
                      </select>
                    </div>
                  </div>

                  {/* Score & Review Visibility Defaults */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                    <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={exShowScoreToStudent}
                        onChange={(e) => setExShowScoreToStudent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Tampilkan Nilai ke Siswa</strong>
                        <span className="block text-[11px] text-slate-500">
                          Siswa langsung melihat nilai setelah selesai mengerjakan.
                        </span>
                      </span>
                    </label>
                    <div className="space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={exAllowStudentReview}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setExAllowStudentReview(next);
                            if (!next) setExShowCorrectAnswers(false);
                          }}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Tampilkan Pembahasan ke Siswa</strong>
                          <span className="block text-[11px] text-slate-500">
                            Izinkan siswa melihat review soal setelah ujian selesai.
                          </span>
                        </span>
                      </label>
                      {exAllowStudentReview && (
                        <label className="flex items-center gap-2 pl-6 cursor-pointer text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={exShowCorrectAnswers}
                            onChange={(e) => setExShowCorrectAnswers(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#1D4ED8]"
                          />
                          <span>Sertakan kunci jawaban benar saat review</span>
                        </label>
                      )}
                    </div>
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={exShuffle}
                          onChange={(e) => setExShuffle(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Acak Urutan Soal</strong>
                          <span className="block text-[11px] text-slate-500">
                            Setiap siswa mendapat urutan nomor soal yang berbeda agar tidak menyontek nomor yang sama.
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={exShuffleOptions}
                          onChange={(e) => setExShuffleOptions(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Acak Urutan Jawaban</strong>
                          <span className="block text-[11px] text-slate-500">
                            Posisi opsi jawaban (A, B, C, D) diacak per siswa tanpa mengubah kunci jawaban.
                          </span>
                        </span>
                      </label>
                    </div>
                    <label className="sm:col-span-2 flex items-start gap-2.5 cursor-pointer border-t border-slate-100 pt-2.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={exRequireFullscreen}
                        onChange={(e) => setExRequireFullscreen(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Mode Wajib Fullscreen</strong>
                        <span className="block text-[11px] text-slate-500">
                          Jika aktif, siswa tidak dapat mengklik jawaban sebelum masuk mode layar penuh (Chrome/Edge/Firefox/Android; iOS Safari iPhone otomatis melewati pembatasan ini karena tidak mendukung Fullscreen API halaman).
                        </span>
                      </span>
                    </label>
                    <label className="sm:col-span-2 flex items-start gap-2.5 cursor-pointer border-t border-slate-100 pt-2.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={exShowLeaderboard}
                        onChange={(e) => setExShowLeaderboard(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Tampilkan Leaderboard Tryout ke Peserta (Opsional)</strong>
                        <span className="block text-[11px] text-slate-500">
                          Jika aktif, siswa dapat melihat papan peringkat nilai sementara/akhir pada ujian atau Tryout SD ini. Admin &amp; guru tetap dapat memantau leaderboard kapan saja.
                        </span>
                      </span>
                    </label>
                  </div>

                  {/* Collapsible Advanced Options (KKM, Max Violations) */}
                  <div className="rounded-lg border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedOptions((v) => !v)}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <span>
                        Pengaturan Lanjutan (KKM {exKkm} · Batas Curang {exMaxViolations}x ·{' '}
                        {exShuffle ? 'Acak Soal' : 'Soal Urut'} ·{' '}
                        {exShuffleOptions ? 'Acak Jawaban' : 'Jawaban Urut'})
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
                          showAdvancedOptions ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {showAdvancedOptions && (
                      <div className="border-t border-slate-100 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700">KKM</label>
                          <input
                            type="number"
                            min={50}
                            max={100}
                            value={exKkm}
                            onChange={(e) => setExKkm(Number(e.target.value))}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700">
                            Batas Pelanggaran
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={exMaxViolations}
                            onChange={(e) => setExMaxViolations(Number(e.target.value))}
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* CONCURRENT MULTI-GRADE FORM (Picks prepared Question Banks per grade!) */
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-6">
                      <label className="block text-xs font-semibold text-slate-700">
                        Nama Paket Serentak
                      </label>
                      <input
                        type="text"
                        value={batchName}
                        onChange={(e) => setBatchName(e.target.value)}
                        placeholder="Contoh: PTS Genap Hari 1 — Sesi 1"
                        required
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700">Tanggal</label>
                      <input
                        type="date"
                        value={batchDate}
                        onChange={(e) => setBatchDate(e.target.value)}
                        required
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700">Status Awal</label>
                      <select
                        value={batchStatus}
                        onChange={(e) => setBatchStatus(e.target.value as 'active' | 'draft')}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="active">Langsung Aktif</option>
                        <option value="draft">Draft</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Sesi</label>
                      <select
                        value={batchSessionSlot}
                        onChange={(e) => {
                          const slot = e.target.value;
                          setBatchSessionSlot(slot);
                          const preset = SESSION_PRESETS.find((p) => p.slot === slot);
                          if (preset) {
                            setBatchStartTime(preset.time);
                            setBatchEndTime(preset.end);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold"
                      >
                        {SESSION_PRESETS.map((p) => (
                          <option key={p.slot} value={p.slot}>
                            {p.slot}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Jam Mulai</label>
                      <input
                        type="time"
                        value={batchStartTime}
                        onChange={(e) => setBatchStartTime(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Jam Selesai</label>
                      <input
                        type="time"
                        value={batchEndTime}
                        onChange={(e) => setBatchEndTime(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs"
                      />
                    </div>
                  </div>

                  {/* Token & Camera policy for the whole wave */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F294D]">
                        Kebijakan Token Masuk
                      </label>
                      <select
                        value={batchTokenMode}
                        onChange={(e) =>
                          setBatchTokenMode(e.target.value as 'separate' | 'unified' | 'optional')
                        }
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="separate">Wajib Token (Unik per Jenjang)</option>
                        <option value="unified">Wajib Token (1 Token Sama untuk Semua)</option>
                        <option value="optional">Tanpa Token (Masuk via Akun)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F294D]">
                        Pengawasan Kamera
                      </label>
                      <select
                        value={
                          !batchProctoring ? 'none' : batchAiProctoring ? 'ai' : 'camera_only'
                        }
                        onChange={(e) => {
                          if (e.target.value === 'none') {
                            setBatchProctoring(false);
                            setBatchAiProctoring(false);
                          } else if (e.target.value === 'camera_only') {
                            setBatchProctoring(true);
                            setBatchAiProctoring(false);
                          } else {
                            setBatchProctoring(true);
                            setBatchAiProctoring(true);
                          }
                        }}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                      >
                        <option value="ai">Kamera + AI Proctoring</option>
                        <option value="camera_only">Kamera Pengawas (Non-AI)</option>
                        <option value="none">Tanpa Kamera (Anti-Cheat Browser)</option>
                      </select>
                    </div>
                  </div>

                  {/* Score & Review Visibility for Concurrent Wave */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                    <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={batchShowScoreToStudent}
                        onChange={(e) => setBatchShowScoreToStudent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Tampilkan Nilai ke Siswa</strong>
                        <span className="block text-[11px] text-slate-500">
                          Nilai otomatis terlihat setelah siswa mengumpulkan ujian.
                        </span>
                      </span>
                    </label>
                    <div className="space-y-2">
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={batchAllowStudentReview}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setBatchAllowStudentReview(next);
                            if (!next) setBatchShowCorrectAnswers(false);
                          }}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Tampilkan Pembahasan ke Siswa</strong>
                          <span className="block text-[11px] text-slate-500">
                            Izinkan siswa membuka pembahasan soal setelah ujian selesai.
                          </span>
                        </span>
                      </label>
                      {batchAllowStudentReview && (
                        <label className="flex items-center gap-2 pl-6 cursor-pointer text-[11px] text-slate-600">
                          <input
                            type="checkbox"
                            checked={batchShowCorrectAnswers}
                            onChange={(e) => setBatchShowCorrectAnswers(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#1D4ED8]"
                          />
                          <span>Sertakan kunci jawaban benar saat review</span>
                        </label>
                      )}
                    </div>
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={batchShuffleQuestions}
                          onChange={(e) => setBatchShuffleQuestions(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Acak Urutan Soal</strong>
                          <span className="block text-[11px] text-slate-500">
                            Urutan nomor soal diacak per siswa untuk mencegah menyontek nomor yang sama.
                          </span>
                        </span>
                      </label>
                      <label className="flex items-start gap-2.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={batchShuffleOptions}
                          onChange={(e) => setBatchShuffleOptions(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                        />
                        <span>
                          <strong className="text-[#0F294D]">Acak Urutan Jawaban</strong>
                          <span className="block text-[11px] text-slate-500">
                            Urutan opsi jawaban (A, B, C, D) diacak per siswa dengan kunci tetap akurat.
                          </span>
                        </span>
                      </label>
                    </div>
                    <label className="sm:col-span-2 flex items-start gap-2.5 cursor-pointer border-t border-slate-100 pt-2.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={batchRequireFullscreen}
                        onChange={(e) => setBatchRequireFullscreen(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Mode Wajib Fullscreen</strong>
                        <span className="block text-[11px] text-slate-500">
                          Jika aktif, siswa tidak dapat mengklik jawaban sebelum masuk mode layar penuh (Android/Desktop Chrome, Brave, Edge, Firefox).
                        </span>
                      </span>
                    </label>
                    <label className="sm:col-span-2 flex items-start gap-2.5 cursor-pointer border-t border-slate-100 pt-2.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={batchShowLeaderboard}
                        onChange={(e) => setBatchShowLeaderboard(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                      />
                      <span>
                        <strong className="text-[#0F294D]">Tampilkan Leaderboard Tryout ke Peserta (Opsional)</strong>
                        <span className="block text-[11px] text-slate-500">
                          Jika aktif, papan peringkat nilai ditampilkan kepada peserta di portal siswa.
                        </span>
                      </span>
                    </label>
                  </div>

                  {/* Per-grade rows picking directly from Bank Soal */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-800">
                        Pilih Paket Soal untuk Setiap Jenjang
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setModalOpen(false);
                          onOpenQuestionBank();
                        }}
                        className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        + Kelola Bank Soal
                      </button>
                    </div>
                    {gradeDrafts.map((g, idx) => {
                      const gradeBanks = activeQuestionBanks.filter(
                        (b) => b.gradeLevel === g.gradeLevel
                      );
                      const otherBanks = activeQuestionBanks.filter(
                        (b) => b.gradeLevel !== g.gradeLevel
                      );
                      return (
                        <div
                          key={g.gradeLevel}
                          className={`rounded-xl border p-3 space-y-2 ${
                            g.enabled
                              ? 'border-slate-200 bg-white'
                              : 'border-slate-100 bg-slate-50 opacity-60'
                          }`}
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                            <label className="sm:col-span-3 flex items-center gap-2 text-xs font-bold text-[#0F294D] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={g.enabled}
                                onChange={(e) =>
                                  setGradeDrafts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, enabled: e.target.checked } : item
                                    )
                                  )
                                }
                                className="h-4 w-4 accent-[#1D4ED8]"
                              />
                              {g.gradeLevel}
                            </label>
                            <select
                              value={g.sourceBankId}
                              disabled={!g.enabled}
                              onChange={(e) => {
                                const bankId = e.target.value;
                                const picked = activeQuestionBanks.find((b) => b.id === bankId);
                                setGradeDrafts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          sourceBankId: bankId,
                                          subject: picked?.subject || item.subject,
                                        }
                                      : item
                                  )
                                );
                              }}
                              className="sm:col-span-9 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F294D]"
                            >
                              <option value="">-- Pilih Paket Soal {g.gradeLevel} --</option>
                              {gradeBanks.map((bk) => (
                                <option key={bk.id} value={bk.id}>
                                  {bk.subject} — {bk.title} ({bk.questionCount} soal)
                                </option>
                              ))}
                              {otherBanks.length > 0 && (
                                <optgroup label="Paket Jenjang Lain">
                                  {otherBanks.map((bk) => (
                                    <option key={bk.id} value={bk.id}>
                                      [{bk.gradeLevel}] {bk.subject} — {bk.title} ({bk.questionCount}{' '}
                                      soal)
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                            <input
                              type="text"
                              value={g.roomAssignment}
                              disabled={!g.enabled}
                              onChange={(e) =>
                                setGradeDrafts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, roomAssignment: e.target.value } : item
                                  )
                                )
                              }
                              placeholder="Ruang / Lab"
                              className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              value={g.targetClasses}
                              disabled={!g.enabled}
                              onChange={(e) =>
                                setGradeDrafts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, targetClasses: e.target.value } : item
                                  )
                                )
                              }
                              placeholder={`Kelas opsional (kosong = semua ${g.gradeLevel})`}
                              className="sm:col-span-5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                            />
                            <div className="sm:col-span-3 flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-500">Durasi:</span>
                              <input
                                type="number"
                                min={15}
                                max={180}
                                value={g.durationMinutes}
                                disabled={!g.enabled}
                                onChange={(e) =>
                                  setGradeDrafts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, durationMinutes: Number(e.target.value) }
                                        : item
                                    )
                                  )
                                }
                                className="w-full rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
                              />
                            </div>
                          </div>
                          {g.enabled && classes.filter((c) => matchesGradeLevel(c, g.gradeLevel)).length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setGradeDrafts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, targetClasses: '' } : item
                                    )
                                  )
                                }
                                className={`rounded border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                                  !g.targetClasses.trim()
                                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                    : 'border-slate-200 bg-white text-slate-600'
                                }`}
                              >
                                Semua {g.gradeLevel}
                              </button>
                              {classes
                                .filter((c) => matchesGradeLevel(c, g.gradeLevel))
                                .map((c) => {
                                  const active = g.targetClasses
                                    .split(',')
                                    .map((s) => s.trim())
                                    .includes(c.name);
                                  return (
                                    <button
                                      key={c.id}
                                      type="button"
                                      onClick={() => toggleBatchGradeClass(idx, c.name)}
                                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                                        active
                                          ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {c.name} ({c.studentCount})
                                    </button>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 min-h-[40px] text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {saving
                    ? 'Menyimpan...'
                    : editingExam
                      ? 'Simpan Perubahan'
                      : createMode === 'single'
                        ? 'Buat Ujian Satuan'
                        : 'Buat Paket Serentak'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BROADCAST ANNOUNCEMENT MODAL */}
      {broadcastBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0F294D]">
              <Megaphone className="h-5 w-5 text-[#1D4ED8]" />
              <h3 className="text-base font-bold">Kirim Pengumuman Serentak</h3>
            </div>
            <p className="text-xs text-slate-600">
              Pesan ini akan muncul langsung di layar seluruh siswa yang sedang mengikuti paket{' '}
              <strong>{broadcastBatch.name}</strong> sekaligus masuk ke kotak notifikasi.
            </p>
            <textarea
              rows={3}
              value={broadcastText}
              onChange={(e) => setBroadcastText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBroadcastBatch(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyBatchId === broadcastBatch.id}
                onClick={() =>
                  void handleBulkAction(broadcastBatch.id, 'broadcast_announcement', {
                    message: broadcastText,
                  })
                }
                className="rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer disabled:opacity-50"
              >
                Kirim ke Semua Peserta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
