import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LayoutList,
  Plus,
  RefreshCw,
  RotateCcw,
  School,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  UNIVERSAL_GRADE_GROUPS,
  normalizeUniversalClassAndGrade,
} from '../lib/gradeLevels';
import {
  downloadClassTemplateExcel,
  downloadStudentTemplateExcel,
  parseClassSpreadsheet,
  parseStudentSpreadsheet,
} from '../lib/exportReports';
import type {
  Exam,
  SchoolClass,
  StudentExcelRow,
  StudentImportResult,
  TeacherPermissions,
  UserProfile,
} from '../types/cbt';

const DEFAULT_TEACHER_PERMISSIONS: TeacherPermissions = {
  allowedClasses: [],
  onlyOwnSubject: false,
  canManageStudents: false,
  canResetExamSessions: true,
  canManageQuestionBank: true,
  canManageExams: true,
  canMonitorLive: true,
  canGradeAndAnalytics: true,
  canAccessSimulation: true,
  canPrintDocuments: false,
};

interface AdminAcademicSetupProps {
  exams?: Exam[];
  currentUserId?: string;
  userRole?: 'admin' | 'teacher';
  onExamsChanged: () => void;
  onOpenQuestionBank: (examId: string) => void;
  onOpenExamManager?: () => void;
  onCurrentUserUpdated?: (updated: UserProfile) => void;
}

type SetupTab = 'students' | 'staff' | 'classes' | 'schedule';
type ScheduleViewMode = 'timeline' | 'list';

interface ScheduleConflict {
  otherExamId: string;
  otherTitle: string;
  reasons: string[];
}

const SESSION_PRESETS: Array<{ slot: string; label: string; time: string }> = [
  { slot: 'Sesi 1', label: 'Sesi 1 · 07:30', time: '07:30' },
  { slot: 'Sesi 2', label: 'Sesi 2 · 09:30', time: '09:30' },
  { slot: 'Sesi 3', label: 'Sesi 3 · 11:30', time: '11:30' },
  { slot: 'Sesi 4', label: 'Sesi 4 · 13:30', time: '13:30' },
];

function toLocalDateTimeInput(iso?: string): string {
  const date = iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function inferGradeLabelFromClass(className: string): string {
  return normalizeUniversalClassAndGrade(className).gradeLevel;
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

export const AdminAcademicSetup: React.FC<AdminAcademicSetupProps> = ({
  exams = [],
  currentUserId,
  userRole = 'admin',
  onExamsChanged,
  onOpenQuestionBank,
  onOpenExamManager,
  onCurrentUserUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<SetupTab>('students');
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [admins, setAdmins] = useState<UserProfile[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Filters
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('all');
  const [studentRoomFilter, setStudentRoomFilter] = useState('all');
  const [staffSearch, setStaffSearch] = useState('');
  const [classGradeFilter, setClassGradeFilter] = useState('all');
  const [scheduleGradeFilter, setScheduleGradeFilter] = useState('all');
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | 'active' | 'draft' | 'closed'>('all');
  const [scheduleArchiveTab, setScheduleArchiveTab] = useState<'active' | 'archived'>('active');
  const [scheduleSearch, setScheduleSearch] = useState('');
  const [scheduleView, setScheduleView] = useState<ScheduleViewMode>('timeline');

  // Student Modal state
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<UserProfile | null>(null);
  const [stuName, setStuName] = useState('');
  const [stuNisn, setStuNisn] = useState('');
  const [stuClass, setStuClass] = useState('IX-A');
  const [stuRoom, setStuRoom] = useState('Ruang Ujian 01');
  const [stuPassword, setStuPassword] = useState('');
  const [savingStudent, setSavingStudent] = useState(false);

  // Bulk Excel Student Import Modal state (Exam Room configured independently from Class)
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importRows, setImportRows] = useState<StudentExcelRow[]>([]);
  const [importFileName, setImportFileName] = useState<string>('');
  const [upsertExisting, setUpsertExisting] = useState(true);
  const [importRoomFallbackMode, setImportRoomFallbackMode] = useState<'fixed' | 'auto_capacity'>(
    'fixed'
  );
  const [importDefaultRoom, setImportDefaultRoom] = useState('Ruang Ujian 01');
  const [importAutoRoomPrefix, setImportAutoRoomPrefix] = useState('Ruang Ujian');
  const [importAutoRoomCapacity, setImportAutoRoomCapacity] = useState(20);
  const [importingStudents, setImportingStudents] = useState(false);
  const [importingClasses, setImportingClasses] = useState(false);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    student: UserProfile;
    history: {
      sessionsCount: number;
      submissionsCount: number;
      attemptsCount: number;
      logsCount: number;
    };
  } | null>(null);
  const [deletingWithHistory, setDeletingWithHistory] = useState(false);

  // Admin Student Progress & History Modal state
  interface StudentProgressItem {
    sessionId: string;
    examId: string;
    examTitle: string;
    examSubject: string;
    examGradeLevel: string;
    examKkm: number;
    status: string;
    answeredCount: number;
    totalQuestions: number;
    violationsCount: number;
    maxViolations: number;
    integrityScore: number;
    extraMinutes: number;
    lockCount: number;
    followupNote: string;
    startedAt: string | null;
    submittedAt: string | null;
    lastHeartbeatAt: string;
    submission: {
      id: string;
      totalScore: number;
      maxScore: number;
      percentage: number;
      passedKkm: boolean;
      teacherFeedback: string;
      submittedAt: string;
    } | null;
  }

  const [progressModalStudent, setProgressModalStudent] = useState<UserProfile | null>(null);
  const [progressItems, setProgressItems] = useState<StudentProgressItem[]>([]);
  const [loadingProgress, setLoadingProgress] = useState(false);
  const [editingProgressSessionId, setEditingProgressSessionId] = useState<string | null>(null);
  const [editProgressForm, setEditProgressForm] = useState<{
    status: string;
    answeredCount: number;
    violationsCount: number;
    integrityScore: number;
    extraMinutes: number;
    followupNote: string;
    submissionPercentage: string;
  }>({
    status: 'in_progress',
    answeredCount: 0,
    violationsCount: 0,
    integrityScore: 100,
    extraMinutes: 0,
    followupNote: '',
    submissionPercentage: '',
  });
  const [savingProgress, setSavingProgress] = useState(false);
  const [deletingProgressId, setDeletingProgressId] = useState<string | null>(null);

  // Bulk Reset Progress Siswa Modal
  const todayStr = new Date().toISOString().slice(0, 10);
  const [bulkResetModalOpen, setBulkResetModalOpen] = useState(false);
  const [bulkResetScope, setBulkResetScope] = useState<'exam' | 'date_range' | 'all'>('exam');
  const [bulkResetExamId, setBulkResetExamId] = useState('');
  const [bulkResetStartDate, setBulkResetStartDate] = useState(todayStr);
  const [bulkResetEndDate, setBulkResetEndDate] = useState(todayStr);
  const [bulkResetPreview, setBulkResetPreview] = useState<{
    sessionsCount: number;
    submissionsCount: number;
    attemptsCount: number;
  } | null>(null);
  const [loadingBulkPreview, setLoadingBulkPreview] = useState(false);
  const [executingBulkReset, setExecutingBulkReset] = useState(false);
  const [bulkResetConfirmAll, setBulkResetConfirmAll] = useState(false);

  const openBulkResetModal = () => {
    const firstExamId = exams[0]?.id || '';
    setBulkResetScope(firstExamId ? 'exam' : 'date_range');
    setBulkResetExamId(firstExamId);
    setBulkResetStartDate(todayStr);
    setBulkResetEndDate(todayStr);
    setBulkResetConfirmAll(false);
    setBulkResetPreview(null);
    setBulkResetModalOpen(true);
  };

  useEffect(() => {
    if (!bulkResetModalOpen) return;
    if (bulkResetScope === 'exam' && !bulkResetExamId) {
      setBulkResetPreview({ sessionsCount: 0, submissionsCount: 0, attemptsCount: 0 });
      return;
    }
    if (bulkResetScope === 'date_range' && (!bulkResetStartDate || !bulkResetEndDate)) {
      setBulkResetPreview(null);
      return;
    }
    let cancelled = false;
    setLoadingBulkPreview(true);
    void apiFetch<{ sessionsCount: number; submissionsCount: number; attemptsCount: number }>(
      '/api/admin/progress/bulk-reset',
      {
        method: 'POST',
        body: JSON.stringify({
          scope: bulkResetScope,
          examId: bulkResetScope === 'exam' || bulkResetScope === 'date_range' ? bulkResetExamId : undefined,
          startDate: bulkResetScope === 'date_range' ? bulkResetStartDate : undefined,
          endDate: bulkResetScope === 'date_range' ? bulkResetEndDate : undefined,
          dryRun: true,
        }),
      }
    )
      .then((res) => {
        if (!cancelled) setBulkResetPreview(res);
      })
      .catch(() => {
        if (!cancelled) setBulkResetPreview(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingBulkPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    bulkResetModalOpen,
    bulkResetScope,
    bulkResetExamId,
    bulkResetStartDate,
    bulkResetEndDate,
  ]);

  const handleExecuteBulkReset = async () => {
    if (bulkResetScope === 'exam' && !bulkResetExamId) {
      setErrorMsg('Pilih proses ujian yang akan direset.');
      return;
    }
    if (bulkResetScope === 'all' && !bulkResetConfirmAll) {
      setErrorMsg('Centang persetujuan untuk mereset seluruh progress siswa.');
      return;
    }
    setExecutingBulkReset(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        deletedSessions: number;
        deletedSubmissions: number;
        deletedAttempts: number;
      }>('/api/admin/progress/bulk-reset', {
        method: 'POST',
        body: JSON.stringify({
          scope: bulkResetScope,
          examId:
            bulkResetScope === 'exam' || bulkResetScope === 'date_range'
              ? bulkResetExamId
              : undefined,
          startDate: bulkResetScope === 'date_range' ? bulkResetStartDate : undefined,
          endDate: bulkResetScope === 'date_range' ? bulkResetEndDate : undefined,
        }),
      });
      setBulkResetModalOpen(false);
      setStatusMsg(
        `Reset progress selesai: ${res.deletedSessions} sesi ujian dan ${res.deletedSubmissions} riwayat nilai siswa berhasil dihapus.`
      );
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal melakukan reset progress massal.');
    } finally {
      setExecutingBulkReset(false);
    }
  };

  const openStudentProgressModal = async (stu: UserProfile) => {
    setProgressModalStudent(stu);
    setProgressItems([]);
    setEditingProgressSessionId(null);
    setLoadingProgress(true);
    try {
      const res = await apiFetch<{ items: StudentProgressItem[] }>(
        `/api/admin/students/${stu.id}/progress`
      );
      setProgressItems(res.items || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat progress ujian siswa.');
    } finally {
      setLoadingProgress(false);
    }
  };

  const startEditProgress = (item: StudentProgressItem) => {
    setEditingProgressSessionId(item.sessionId);
    setEditProgressForm({
      status: item.status,
      answeredCount: item.answeredCount,
      violationsCount: item.violationsCount,
      integrityScore: item.integrityScore,
      extraMinutes: item.extraMinutes,
      followupNote: item.followupNote || '',
      submissionPercentage: item.submission ? String(item.submission.percentage) : '',
    });
  };

  const handleSaveProgressEdit = async (item: StudentProgressItem) => {
    setSavingProgress(true);
    setErrorMsg(null);
    try {
      const payload: Record<string, unknown> = {
        status: editProgressForm.status,
        answeredCount: editProgressForm.answeredCount,
        violationsCount: editProgressForm.violationsCount,
        integrityScore: editProgressForm.integrityScore,
        extraMinutes: editProgressForm.extraMinutes,
        followupNote: editProgressForm.followupNote,
      };
      if (item.submission && editProgressForm.submissionPercentage.trim() !== '') {
        payload.submissionPercentage = Number(editProgressForm.submissionPercentage);
      }
      await apiFetch(`/api/admin/sessions/${item.sessionId}/progress`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditingProgressSessionId(null);
      if (progressModalStudent) {
        const res = await apiFetch<{ items: StudentProgressItem[] }>(
          `/api/admin/students/${progressModalStudent.id}/progress`
        );
        setProgressItems(res.items || []);
      }
      setStatusMsg(`Progress ujian "${item.examTitle}" milik ${progressModalStudent?.name} diperbarui.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui progress siswa.');
    } finally {
      setSavingProgress(false);
    }
  };

  const handleDeleteProgressItem = async (item: StudentProgressItem) => {
    if (
      !window.confirm(
        `Hapus seluruh progress & nilai ujian "${item.examTitle}" milik ${progressModalStudent?.name}? Siswa dapat mengerjakan ulang dari awal setelah dihapus.`
      )
    ) {
      return;
    }
    setDeletingProgressId(item.sessionId);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/admin/sessions/${item.sessionId}/progress`, {
        method: 'DELETE',
      });
      setProgressItems((prev) => prev.filter((p) => p.sessionId !== item.sessionId));
      setStatusMsg(`Progress ujian "${item.examTitle}" milik ${progressModalStudent?.name} dihapus.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus progress siswa.');
    } finally {
      setDeletingProgressId(null);
    }
  };

  const handleImportClassesExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingClasses(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = await parseClassSpreadsheet(file);
      if (parsed.length === 0) {
        setErrorMsg('Tidak ditemukan data kelas valid pada berkas Excel/CSV.');
        return;
      }
      const res = await apiFetch<{ createdCount: number; updatedCount: number }>(
        '/api/classes/import',
        {
          method: 'POST',
          body: JSON.stringify({ items: parsed }),
        }
      );
      setStatusMsg(
        `Impor kelas selesai: ${res.createdCount} kelas baru ditambahkan, ${res.updatedCount} kelas diperbarui.`
      );
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengimpor data kelas.');
    } finally {
      setImportingClasses(false);
    }
  };
  const [importParseError, setImportParseError] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState<{
    active: boolean;
    processed: number;
    total: number;
    created: number;
    updated: number;
    skipped: number;
    currentBatch: number;
    totalBatches: number;
    failedAtIndex: number | null;
  } | null>(null);

  // Class Modal state
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [clsName, setClsName] = useState('');
  const [clsGrade, setClsGrade] = useState('Kelas VII');
  const [clsHomeroom, setClsHomeroom] = useState('');
  const [clsRoom, setClsRoom] = useState('Lab Komputer 01');
  const [clsCapacity, setClsCapacity] = useState(32);
  const [savingClass, setSavingClass] = useState(false);

  // Exam Schedule Modal state
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [exTitle, setExTitle] = useState('');
  const [exSubject, setExSubject] = useState('Matematika');
  const [exGrade, setExGrade] = useState('Kelas IX');
  const [exTargetClasses, setExTargetClasses] = useState('');
  const [exScheduledAt, setExScheduledAt] = useState(toLocalDateTimeInput());
  const [exSessionSlot, setExSessionSlot] = useState('Sesi 1');
  const [exRoom, setExRoom] = useState('Lab Komputer 01 & 02');
  const [exDuration, setExDuration] = useState(60);
  const [exKkm, setExKkm] = useState(75);
  const [exMaxViolations, setExMaxViolations] = useState(3);
  const [exStatus, setExStatus] = useState<'active' | 'draft' | 'closed'>('active');
  const [exShuffle, setExShuffle] = useState(false);
  const [exProctoring, setExProctoring] = useState(true);
  const [exAiProctoring, setExAiProctoring] = useState(true);
  const [exRequireToken, setExRequireToken] = useState(true);
  const [savingExam, setSavingExam] = useState(false);

  // Teacher Modal state
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<UserProfile | null>(null);
  const [tchName, setTchName] = useState('');
  const [tchUsername, setTchUsername] = useState('');
  const [tchNip, setTchNip] = useState('');
  const [tchSubject, setTchSubject] = useState('Matematika');
  const [tchSubject2, setTchSubject2] = useState('');
  const [tchRoom, setTchRoom] = useState('Ruang Guru');
  const [tchPassword, setTchPassword] = useState('');
  const [tchPermissions, setTchPermissions] = useState<TeacherPermissions>({
    ...DEFAULT_TEACHER_PERMISSIONS,
  });
  const [savingTeacher, setSavingTeacher] = useState(false);

  // Admin Profile / Name Edit Modal
  const [editingAdmin, setEditingAdmin] = useState<UserProfile | null>(null);
  const [admName, setAdmName] = useState('');
  const [admUsername, setAdmUsername] = useState('');
  const [admNip, setAdmNip] = useState('');
  const [admRoom, setAdmRoom] = useState('');
  const [savingAdminProfile, setSavingAdminProfile] = useState(false);

  // Unified Password Reset Modal (Students, Teachers & Admins)
  const [passwordTarget, setPasswordTarget] = useState<UserProfile | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState<string | null>(null);

  const loadRoster = async () => {
    try {
      setErrorMsg(null);
      if (userRole === 'teacher') {
        const [stuRes, clsRes] = await Promise.all([
          apiFetch<{ students: UserProfile[] }>('/api/users/students'),
          apiFetch<{ classes: SchoolClass[] }>('/api/classes'),
        ]);
        setStudents(stuRes.students);
        setClasses(clsRes.classes);
      } else {
        const [accountsRes, clsRes] = await Promise.all([
          apiFetch<{
            students: UserProfile[];
            teachers: UserProfile[];
            admins: UserProfile[];
          }>('/api/users/accounts'),
          apiFetch<{ classes: SchoolClass[] }>('/api/classes'),
        ]);
        setStudents(accountsRes.students);
        setTeachers(accountsRes.teachers);
        setAdmins(accountsRes.admins);
        setClasses(clsRes.classes);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data akun, siswa, dan kelas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRoster();
  }, []);

  const existingClassNames = useMemo(
    () => new Set(classes.map((c) => c.name.trim().toUpperCase())),
    [classes]
  );
  const existingNisnSet = useMemo(
    () => new Set(students.map((s) => s.nisnOrNip.trim())),
    [students]
  );

  // Auto-created classes preview for Excel student import
  const pendingAutoClasses = useMemo(() => {
    const newSet = new Set<string>();
    for (const row of importRows) {
      const normalized = row.className.trim().toUpperCase();
      if (normalized && !existingClassNames.has(normalized)) {
        newSet.add(normalized);
      }
    }
    return Array.from(newSet).sort();
  }, [importRows, existingClassNames]);

  // --- Student Excel Import Handlers ---
  const openStudentImportModal = () => {
    setImportRows([]);
    setImportFileName('');
    setImportParseError(null);
    setImportProgress(null);
    setUpsertExisting(true);
    setImportModalOpen(true);
  };

  const handleStudentExcelSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportParseError(null);
    setImportProgress(null);
    setImportFileName(file.name);
    try {
      const parsed = await parseStudentSpreadsheet(file);
      if (parsed.length === 0) {
        setImportParseError(
          'Tidak ditemukan baris siswa yang valid. Pastikan kolom memakai nama_lengkap, nisn, dan kelas sesuai template.'
        );
        setImportRows([]);
      } else {
        setImportRows(parsed);
      }
    } catch {
      setImportParseError(
        'Gagal membaca file Excel/CSV. Gunakan file .xlsx, .xls, atau .csv yang valid.'
      );
      setImportRows([]);
    }
  };

  const handleCommitStudentImport = async (startIndex = 0) => {
    if (importRows.length === 0) return;
    setImportingStudents(true);
    setImportParseError(null);
    setErrorMsg(null);
    setStatusMsg(null);

    const CHUNK_SIZE = 50;
    const total = importRows.length;
    const totalBatches = Math.max(1, Math.ceil(total / CHUNK_SIZE));
    let totalCreated = startIndex > 0 && importProgress ? importProgress.created : 0;
    let totalUpdated = startIndex > 0 && importProgress ? importProgress.updated : 0;
    let totalSkipped = startIndex > 0 && importProgress ? importProgress.skipped : 0;
    let processedSoFar = startIndex;
    const allAutoClasses = new Set<string>();
    const roomMap = new Map<string, number>();
    const allErrors: string[] = [];

    const autoCap =
      importRoomFallbackMode === 'auto_capacity'
        ? Math.max(1, Number(importAutoRoomCapacity) || 20)
        : 0;
    const roomPrefix = importAutoRoomPrefix.trim() || 'Ruang Ujian';
    const defaultRoomVal = importDefaultRoom.trim() || 'Ruang Ujian 01';

    setImportProgress({
      active: true,
      processed: processedSoFar,
      total,
      created: totalCreated,
      updated: totalUpdated,
      skipped: totalSkipped,
      currentBatch: Math.min(totalBatches, Math.floor(startIndex / CHUNK_SIZE) + 1),
      totalBatches,
      failedAtIndex: null,
    });

    try {
      for (let i = startIndex; i < total; i += CHUNK_SIZE) {
        const currentBatch = Math.floor(i / CHUNK_SIZE) + 1;
        setImportProgress((prev) =>
          prev
            ? {
                ...prev,
                active: true,
                currentBatch,
                failedAtIndex: null,
              }
            : null
        );

        const rawChunk = importRows.slice(i, i + CHUNK_SIZE);
        const chunkWithRooms =
          autoCap > 0
            ? rawChunk.map((row, localIdx) => {
                if (row.room && row.room.trim()) return row;
                const globalIdx = i + localIdx;
                const roomIdx = Math.floor(globalIdx / autoCap) + 1;
                return {
                  ...row,
                  room: `${roomPrefix} ${String(roomIdx).padStart(2, '0')}`,
                };
              })
            : rawChunk;

        try {
          const result = await apiFetch<StudentImportResult>('/api/users/students/import', {
            method: 'POST',
            body: JSON.stringify({
              items: chunkWithRooms,
              upsertExisting,
              defaultRoom: defaultRoomVal,
              autoRoomCapacity: 0,
              autoRoomPrefix: roomPrefix,
            }),
          });
          totalCreated += result.createdCount;
          totalUpdated += result.updatedCount;
          totalSkipped += result.skippedCount;
          processedSoFar = Math.min(total, i + rawChunk.length);
          result.autoCreatedClasses.forEach((c) => allAutoClasses.add(c));
          result.assignedRooms?.forEach((r) =>
            roomMap.set(r.room, (roomMap.get(r.room) || 0) + r.count)
          );
          if (result.errors.length > 0) {
            allErrors.push(...result.errors);
          }

          setImportProgress({
            active: true,
            processed: processedSoFar,
            total,
            created: totalCreated,
            updated: totalUpdated,
            skipped: totalSkipped,
            currentBatch,
            totalBatches,
            failedAtIndex: null,
          });
        } catch (chunkErr) {
          setImportProgress({
            active: false,
            processed: processedSoFar,
            total,
            created: totalCreated,
            updated: totalUpdated,
            skipped: totalSkipped,
            currentBatch,
            totalBatches,
            failedAtIndex: i,
          });
          await loadRoster();
          const reason =
            chunkErr instanceof Error ? chunkErr.message : 'Koneksi terputus saat impor.';
          setImportParseError(
            `Impor terhenti di batch ${currentBatch}/${totalBatches} (${processedSoFar} dari ${total} data sudah tersimpan aman). Detail: ${reason}`
          );
          return;
        }
      }

      setImportProgress(null);
      setImportModalOpen(false);
      await loadRoster();

      const parts: string[] = [];
      if (totalCreated > 0) parts.push(`${totalCreated} siswa baru ditambahkan`);
      if (totalUpdated > 0) parts.push(`${totalUpdated} siswa diperbarui`);
      if (roomMap.size > 0) {
        const roomSummary = Array.from(roomMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(0, 8)
          .map(([room, count]) => `${room} (${count})`)
          .join(', ');
        parts.push(`ruang ujian: ${roomSummary}${roomMap.size > 8 ? ', ...' : ''}`);
      }
      if (allAutoClasses.size > 0) {
        parts.push(`kelas baru dibuat: ${Array.from(allAutoClasses).join(', ')}`);
      }
      if (totalSkipped > 0) parts.push(`${totalSkipped} baris dilewati`);
      setStatusMsg(
        `Impor Excel selesai (${total} baris diproses) — ${parts.join(' · ') || 'tidak ada perubahan data'}.`
      );
      if (allErrors.length > 0) {
        setErrorMsg(`Catatan validasi impor: ${allErrors.slice(0, 3).join(' | ')}`);
      }
    } finally {
      setImportingStudents(false);
    }
  };

  // --- Student CRUD Handlers ---
  const openCreateStudent = () => {
    setEditingStudent(null);
    setStuName('');
    setStuNisn('');
    const defaultCls = classes[0];
    setStuClass(defaultCls?.name || 'VII-A');
    setStuRoom('Ruang Ujian 01');
    setStuPassword('');
    setStudentModalOpen(true);
  };

  const openEditStudent = (stu: UserProfile) => {
    setEditingStudent(stu);
    setStuName(stu.name);
    setStuNisn(stu.nisnOrNip);
    setStuClass(stu.className);
    setStuRoom(stu.room || 'Ruang Ujian 01');
    setStuPassword('');
    setStudentModalOpen(true);
  };

  const handleStudentClassSelect = (nextClassName: string) => {
    // Keep Ruang Ujian independent from Kelas (Rombel)
    setStuClass(nextClassName);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStudent(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (editingStudent) {
        await apiFetch(`/api/users/students/${editingStudent.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: stuName.trim(),
            nisnOrNip: stuNisn.trim(),
            className: stuClass,
            room: stuRoom.trim(),
            password: stuPassword.trim() || undefined,
          }),
        });
        setStatusMsg(`Data siswa ${stuName.trim()} (${stuClass}) berhasil diperbarui.`);
      } else {
        const res = await apiFetch<{ student: UserProfile }>('/api/users/students', {
          method: 'POST',
          body: JSON.stringify({
            name: stuName.trim(),
            nisnOrNip: stuNisn.trim(),
            className: stuClass,
            room: stuRoom.trim(),
            password: stuPassword.trim() || stuNisn.trim(),
          }),
        });
        setStatusMsg(
          `Siswa ${res.student.name} berhasil ditambahkan dengan Kode QR ${res.student.qrCodeToken}.`
        );
      }
      setStudentModalOpen(false);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data siswa.');
    } finally {
      setSavingStudent(false);
    }
  };

  const handleDeleteStudent = async (stu: UserProfile) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const check = await apiFetch<{
        history: {
          sessionsCount: number;
          submissionsCount: number;
          attemptsCount: number;
          logsCount: number;
          hasHistory: boolean;
        };
      }>(`/api/users/students/${stu.id}/history-summary`);

      if (check.history.hasHistory) {
        setDeleteConfirmTarget({ student: stu, history: check.history });
        return;
      }

      await apiFetch(`/api/users/students/${stu.id}`, { method: 'DELETE' });
      setStatusMsg(`Data siswa ${stu.name} telah dihapus dari sistem.`);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus data siswa.');
    }
  };

  const handleConfirmDeleteWithHistory = async () => {
    if (!deleteConfirmTarget) return;
    setDeletingWithHistory(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/users/students/${deleteConfirmTarget.student.id}?force=true`, {
        method: 'DELETE',
      });
      setStatusMsg(
        `Data siswa ${deleteConfirmTarget.student.name} beserta seluruh riwayat ujiannya telah dihapus.`
      );
      setDeleteConfirmTarget(null);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus data siswa.');
    } finally {
      setDeletingWithHistory(false);
    }
  };

  // --- Teacher CRUD Handlers ---
  const openCreateTeacher = () => {
    setEditingTeacher(null);
    setTchName('');
    setTchUsername('');
    setTchNip('');
    setTchSubject('Matematika');
    setTchSubject2('');
    setTchRoom('Ruang Guru');
    setTchPassword('');
    setTchPermissions({ ...DEFAULT_TEACHER_PERMISSIONS });
    setTeacherModalOpen(true);
  };

  const openEditTeacher = (tch: UserProfile) => {
    setEditingTeacher(tch);
    setTchName(tch.name);
    setTchUsername(tch.username);
    setTchNip(tch.nisnOrNip);
    const parsedSubs = (
      tch.subjects && tch.subjects.length > 0
        ? tch.subjects
        : String(tch.subject || '')
            .split(/[,;|]+/)
            .map((s) => s.trim())
            .filter(Boolean)
    ).slice(0, 2);
    setTchSubject(parsedSubs[0] || '');
    setTchSubject2(parsedSubs[1] || '');
    setTchRoom(tch.room || 'Ruang Guru');
    setTchPassword('');
    setTchPermissions({
      ...DEFAULT_TEACHER_PERMISSIONS,
      ...(tch.permissions || {}),
    });
    setTeacherModalOpen(true);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTeacher(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const combinedSubjects = Array.from(
      new Set([tchSubject.trim(), tchSubject2.trim()].filter(Boolean))
    ).slice(0, 2);
    const combinedSubjectLabel = combinedSubjects.join(', ');
    try {
      if (editingTeacher) {
        await apiFetch(`/api/users/teachers/${editingTeacher.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: tchName.trim(),
            username: tchUsername.trim(),
            nisnOrNip: tchNip.trim() || tchUsername.trim(),
            subject: combinedSubjectLabel,
            subjects: combinedSubjects,
            room: tchRoom.trim() || 'Ruang Guru',
            password: tchPassword.trim() || undefined,
            permissions: { ...tchPermissions, canPrintDocuments: false },
          }),
        });
        setStatusMsg(`Data guru ${tchName.trim()} (${combinedSubjectLabel}) berhasil diperbarui.`);
      } else {
        const res = await apiFetch<{ teacher: UserProfile }>('/api/users/teachers', {
          method: 'POST',
          body: JSON.stringify({
            name: tchName.trim(),
            username: tchUsername.trim(),
            nisnOrNip: tchNip.trim() || tchUsername.trim(),
            subject: combinedSubjectLabel,
            subjects: combinedSubjects,
            room: tchRoom.trim() || 'Ruang Guru',
            password: tchPassword.trim() || 'guru123',
            permissions: { ...tchPermissions, canPrintDocuments: false },
          }),
        });
        setStatusMsg(
          `Akun guru ${res.teacher.name} (username: ${res.teacher.username}) berhasil ditambahkan.`
        );
      }
      setTeacherModalOpen(false);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan data guru.');
    } finally {
      setSavingTeacher(false);
    }
  };

  const handleDeleteTeacher = async (tch: UserProfile) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/users/teachers/${tch.id}`, { method: 'DELETE' });
      setStatusMsg(`Akun guru ${tch.name} telah dihapus.`);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus akun guru.');
    }
  };

  // --- Admin Profile / Name Edit Handlers ---
  const openEditAdmin = (adm: UserProfile) => {
    setEditingAdmin(adm);
    setAdmName(adm.name);
    setAdmUsername(adm.username);
    setAdmNip(adm.nisnOrNip || '');
    setAdmRoom(adm.room || 'Ruang Server Utama');
  };

  const handleSaveAdminProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    setSavingAdminProfile(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ admin: UserProfile }>(`/api/users/admins/${editingAdmin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: admName.trim(),
          username: admUsername.trim(),
          nisnOrNip: admNip.trim(),
          room: admRoom.trim(),
        }),
      });
      if (editingAdmin.id === currentUserId) {
        onCurrentUserUpdated?.(res.admin);
      }
      setEditingAdmin(null);
      setStatusMsg(`Profil administrator berhasil diperbarui menjadi "${res.admin.name}".`);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui profil administrator.');
    } finally {
      setSavingAdminProfile(false);
    }
  };

  // --- Unified Password Change Handler (All Roles: Siswa, Guru, Admin) ---
  const openPasswordModal = (account: UserProfile) => {
    setPasswordTarget(account);
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setShowNewPassword(false);
    setPasswordModalError(null);
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    const clean = newPasswordInput.trim();
    if (clean.length < 6) {
      setPasswordModalError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (clean !== confirmPasswordInput.trim()) {
      setPasswordModalError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setSavingPassword(true);
    setPasswordModalError(null);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/users/${passwordTarget.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ newPassword: clean }),
      });
      const roleLabel =
        passwordTarget.role === 'admin'
          ? 'Admin'
          : passwordTarget.role === 'teacher'
            ? 'Guru'
            : 'Siswa';
      setStatusMsg(
        `Kata sandi akun ${roleLabel} "${passwordTarget.name}" (${passwordTarget.username}) berhasil diperbarui.`
      );
      setPasswordTarget(null);
    } catch (err) {
      setPasswordModalError(
        err instanceof Error ? err.message : 'Gagal memperbarui kata sandi akun.'
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const handleResetPasswordToNisn = async () => {
    if (!passwordTarget) return;
    setSavingPassword(true);
    setPasswordModalError(null);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/users/${passwordTarget.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ resetToNisn: true }),
      });
      setStatusMsg(
        `Kata sandi siswa "${passwordTarget.name}" berhasil direset ke NISN (${passwordTarget.nisnOrNip || passwordTarget.username}).`
      );
      setPasswordTarget(null);
    } catch (err) {
      setPasswordModalError(
        err instanceof Error ? err.message : 'Gagal mereset kata sandi ke NISN.'
      );
    } finally {
      setSavingPassword(false);
    }
  };

  // --- Class CRUD Handlers ---
  const openCreateClass = () => {
    setEditingClass(null);
    setClsName('');
    setClsGrade('Kelas VII');
    setClsHomeroom('');
    setClsRoom('Lab Komputer 01');
    setClsCapacity(32);
    setClassModalOpen(true);
  };

  const openEditClass = (cls: SchoolClass) => {
    setEditingClass(cls);
    setClsName(cls.name);
    setClsGrade(cls.gradeLevel);
    setClsHomeroom(cls.homeroomTeacher);
    setClsRoom(cls.defaultRoom);
    setClsCapacity(cls.capacity);
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingClass(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (editingClass) {
        await apiFetch(`/api/classes/${editingClass.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: clsName.trim(),
            gradeLevel: clsGrade,
            homeroomTeacher: clsHomeroom.trim(),
            defaultRoom: clsRoom.trim(),
            capacity: clsCapacity,
          }),
        });
        setStatusMsg(`Pengaturan kelas ${clsName.trim().toUpperCase()} berhasil diperbarui.`);
      } else {
        await apiFetch('/api/classes', {
          method: 'POST',
          body: JSON.stringify({
            name: clsName.trim(),
            gradeLevel: clsGrade,
            homeroomTeacher: clsHomeroom.trim(),
            defaultRoom: clsRoom.trim(),
            capacity: clsCapacity,
          }),
        });
        setStatusMsg(`Kelas baru ${clsName.trim().toUpperCase()} berhasil dibuat.`);
      }
      setClassModalOpen(false);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan kelas.');
    } finally {
      setSavingClass(false);
    }
  };

  const handleDeleteClass = async (cls: SchoolClass) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/classes/${cls.id}`, { method: 'DELETE' });
      setStatusMsg(`Kelas ${cls.name} berhasil dihapus.`);
      await loadRoster();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus kelas.');
    }
  };

  // --- Exam Scheduling CRUD Handlers ---
  const applySessionPreset = (preset: { slot: string; time: string }) => {
    setExSessionSlot(preset.slot);
    const datePart = exScheduledAt.includes('T')
      ? exScheduledAt.split('T')[0]
      : toLocalDateTimeInput().split('T')[0];
    setExScheduledAt(`${datePart}T${preset.time}`);
  };

  const openEditExam = (ex: Exam) => {
    setEditingExam(ex);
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
    setExProctoring(ex.proctoringEnabled);
    setExAiProctoring(ex.aiProctoringEnabled !== false);
    setExRequireToken(ex.requireToken !== false);
    setExamModalOpen(true);
  };

  const openDuplicateExam = (ex: Exam) => {
    setEditingExam(null);
    setExTitle(`${ex.title} (Sesi Berikutnya)`);
    setExSubject(ex.subject);
    setExGrade(ex.gradeLevel);
    setExTargetClasses(ex.targetClasses || '');

    const baseDate = new Date(ex.scheduledAt);
    const validBase = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;
    const currentPresetIdx = SESSION_PRESETS.findIndex((p) => p.slot === ex.sessionSlot);
    if (currentPresetIdx >= 0 && currentPresetIdx < SESSION_PRESETS.length - 1) {
      const nextPreset = SESSION_PRESETS[currentPresetIdx + 1];
      const datePart = toLocalDateTimeInput(validBase.toISOString()).split('T')[0];
      setExScheduledAt(`${datePart}T${nextPreset.time}`);
      setExSessionSlot(nextPreset.slot);
    } else {
      const tomorrow = new Date(validBase.getTime() + 24 * 60 * 60 * 1000);
      const datePart = toLocalDateTimeInput(tomorrow.toISOString()).split('T')[0];
      setExScheduledAt(`${datePart}T07:30`);
      setExSessionSlot('Sesi 1');
    }

    setExRoom(ex.roomAssignment || 'Lab Komputer 01');
    setExDuration(ex.durationMinutes);
    setExKkm(ex.kkm);
    setExMaxViolations(ex.maxViolations);
    setExStatus('draft');
    setExShuffle(ex.shuffleQuestions);
    setExProctoring(ex.proctoringEnabled);
    setExAiProctoring(ex.aiProctoringEnabled !== false);
    setExRequireToken(ex.requireToken !== false);
    setExamModalOpen(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExam(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const payload = {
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
        proctoringEnabled: exProctoring,
        aiProctoringEnabled: exProctoring ? exAiProctoring : false,
        requireToken: exRequireToken,
      };
      if (editingExam) {
        await apiFetch(`/api/exams/${editingExam.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatusMsg(`Jadwal ujian "${exTitle.trim()}" berhasil diperbarui.`);
      } else {
        const res = await apiFetch<{ exam: Exam }>('/api/exams', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatusMsg(
          exRequireToken
            ? `Jadwal ujian "${res.exam.title}" berhasil dibuat dengan token ${res.exam.token}.`
            : `Jadwal ujian "${res.exam.title}" berhasil dibuat (Mode Tanpa Token — siswa masuk langsung sesuai jadwal kelas).`
        );
      }
      setExamModalOpen(false);
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan jadwal ujian.');
    } finally {
      setSavingExam(false);
    }
  };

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
              ? 'Aktif'
              : patch.status === 'draft'
                ? 'Terjadwal'
                : 'Ditutup'
          }.`
        );
      }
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
          ? `Ujian "${exam.title}" berhasil diarsipkan dan dinonaktifkan dari penentuan ujian aktif.`
          : `Ujian "${exam.title}" dipulihkan dari arsip (status Terjadwal/Draft).`
      );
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
      setStatusMsg(`Jadwal ujian "${exam.title}" telah dihapus.`);
      onExamsChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus jadwal ujian.');
    }
  };

  const distinctStudentRooms = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      const rm = (s.room || 'Belum diatur').trim() || 'Belum diatur';
      map.set(rm, (map.get(rm) || 0) + 1);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [students]);

  const [studentPage, setStudentPage] = useState(1);
  const [studentPageSize, setStudentPageSize] = useState(25);

  useEffect(() => {
    setStudentPage(1);
  }, [studentSearch, studentClassFilter, studentRoomFilter, studentPageSize]);

  // Filtered lists
  const filteredStudents = students.filter((s) => {
    if (studentClassFilter !== 'all' && s.className !== studentClassFilter) return false;
    if (studentRoomFilter !== 'all' && (s.room || 'Belum diatur') !== studentRoomFilter) return false;
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.nisnOrNip.toLowerCase().includes(q) ||
      s.className.toLowerCase().includes(q) ||
      (s.room || '').toLowerCase().includes(q) ||
      s.qrCodeToken.toLowerCase().includes(q)
    );
  });

  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / studentPageSize));
  const safeStudentPage = Math.min(studentPage, totalStudentPages);
  const studentStartIdx = (safeStudentPage - 1) * studentPageSize;
  const paginatedStudents = filteredStudents.slice(
    studentStartIdx,
    studentStartIdx + studentPageSize
  );

  const filteredTeachers = teachers.filter((t) => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.username.toLowerCase().includes(q) ||
      t.nisnOrNip.toLowerCase().includes(q) ||
      (t.subject || '').toLowerCase().includes(q) ||
      t.room.toLowerCase().includes(q)
    );
  });

  const filteredAdmins = admins.filter((a) => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.username.toLowerCase().includes(q) ||
      a.nisnOrNip.toLowerCase().includes(q)
    );
  });

  const filteredClasses =
    classGradeFilter === 'all'
      ? classes
      : classes.filter((c) => c.gradeLevel === classGradeFilter);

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
    if (!examModalOpen || !exScheduledAt) return [];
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
    examModalOpen,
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
    const q = scheduleSearch.trim().toLowerCase();
    const pool = scheduleArchiveTab === 'archived' ? archivedPoolExams : activePoolExams;
    return pool
      .filter((ex) => {
        if (scheduleGradeFilter !== 'all' && ex.gradeLevel !== scheduleGradeFilter) return false;
        if (
          scheduleArchiveTab === 'active' &&
          scheduleStatusFilter !== 'all' &&
          ex.status !== scheduleStatusFilter
        ) {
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
  }, [
    activePoolExams,
    archivedPoolExams,
    scheduleArchiveTab,
    scheduleGradeFilter,
    scheduleStatusFilter,
    scheduleSearch,
  ]);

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

  const activeExamCount = activePoolExams.filter((e) => e.status === 'active').length;
  const draftExamCount = activePoolExams.filter((e) => e.status === 'draft').length;
  const conflictingExamCount = conflictMap.size;

  const classesForSelectedExamGrade = classes.filter((c) => c.gradeLevel === exGrade);

  const toggleTargetClass = (clsNameItem: string) => {
    const current = exTargetClasses
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = current.includes(clsNameItem);
    const next = exists
      ? current.filter((c) => c !== clsNameItem)
      : [...current, clsNameItem];
    setExTargetClasses(next.join(', '));
  };

  const renderExamCard = (ex: Exam) => {
    const conflicts = conflictMap.get(ex.id) || [];
    const proctoringModeText =
      ex.proctoringEnabled === false
        ? 'Tanpa Kamera (Anti-Cheat Browser)'
        : ex.aiProctoringEnabled === false
          ? 'Kamera Pengawas (Non-AI)'
          : 'Kamera + AI Proctoring';

    return (
      <div
        key={ex.id}
        className={`rounded-xl border bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          conflicts.length > 0 ? 'border-amber-300' : 'border-slate-200'
        }`}
      >
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-bold text-[#1D4ED8] tabular-nums">
              {formatTimeWindow(ex.scheduledAt, ex.durationMinutes)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-[#0F294D]">{ex.gradeLevel}</span>
            <span aria-hidden="true">·</span>
            <span>{ex.subject}</span>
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
                ? 'Diarsipkan (Nonaktif)'
                : ex.status === 'active'
                  ? 'Aktif (Dibuka)'
                  : ex.status === 'draft'
                    ? 'Terjadwal (Draft)'
                    : 'Ditutup'}
            </span>
          </div>

          <h3 className="text-base font-bold text-slate-900">{ex.title}</h3>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              Tanggal:{' '}
              {new Date(ex.scheduledAt).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </span>
            <span>
              Kelas Target:{' '}
              <strong className="text-slate-800">
                {ex.targetClasses || `Semua ${ex.gradeLevel}`}
              </strong>
            </span>
            <span>Ruang: {ex.roomAssignment || 'Lab Komputer'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              {ex.requireToken === false ? (
                <strong className="text-[#15803D]">Tanpa Token (Opsional)</strong>
              ) : (
                <>
                  Token Wajib: <strong className="text-[#1D4ED8] tracking-wider">{ex.token}</strong>
                </>
              )}
            </span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <Camera className="h-3.5 w-3.5 text-[#1D4ED8]" />
              {proctoringModeText}
            </span>
            <span className="font-mono tabular-nums">{ex.questionCount || 0} soal</span>
            <span className="font-mono tabular-nums">{ex.durationMinutes} menit</span>
            <span className="font-mono tabular-nums">KKM {ex.kkm}</span>
          </div>

          {conflicts.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-[#92400E] flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
              <div>
                <span className="font-semibold">Bentrok Jadwal Terdeteksi:</span>{' '}
                {conflicts
                  .map((c) => `"${c.otherTitle}" (${c.reasons.join(', ')})`)
                  .join('; ')}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {ex.archived ? (
            <button
              type="button"
              onClick={() => void handleArchiveExam(ex, false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap cursor-pointer min-h-[38px]"
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
              Pulihkan dari Arsip
            </button>
          ) : (
            <>
              {ex.status !== 'active' ? (
                <button
                  type="button"
                  onClick={() => void handleQuickExamPatch(ex, { status: 'active' })}
                  className="rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap cursor-pointer min-h-[38px]"
                >
                  Aktifkan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleQuickExamPatch(ex, { status: 'closed' })}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-[#B45309] hover:bg-amber-100 whitespace-nowrap cursor-pointer min-h-[38px]"
                >
                  Tutup Sesi
                </button>
              )}

              {ex.requireToken !== false && (
                <button
                  type="button"
                  onClick={() => void handleQuickExamPatch(ex, { rotateToken: true })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[38px]"
                  title="Putar Token Baru"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Token
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleArchiveExam(ex, true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:border-amber-200 hover:bg-amber-50 hover:text-[#B45309] whitespace-nowrap cursor-pointer min-h-[38px]"
                title="Arsipkan ujian yang sudah selesai diujikan agar tidak aktif"
              >
                <Archive className="h-3.5 w-3.5" />
                Arsipkan
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onOpenQuestionBank(ex.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[38px]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Soal
          </button>

          {!ex.archived && (
            <button
              type="button"
              onClick={() => openDuplicateExam(ex)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[38px]"
              title="Duplikat Jadwal ke Sesi Berikutnya"
            >
              <Copy className="h-3.5 w-3.5" />
              Duplikat
            </button>
          )}

          <button
            type="button"
            onClick={() => openEditExam(ex)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[38px]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Ubah
          </button>

          <button
            type="button"
            onClick={() => void handleDeleteExam(ex)}
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer min-h-[38px]"
            title="Hapus Jadwal Ujian"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Header & Primary Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#1D4ED8]">
              Data Akun & Rombel Sekolah
            </p>
            <h1 className="mt-1 text-lg sm:text-xl font-bold text-slate-900">
              Data Siswa, Guru, Admin & Pengaturan Kelas
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Impor massal siswa via Excel, kelola akun guru & admin, ubah kata sandi seluruh akun, dan atur rombel kelas VII–IX.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenExamManager && (
              <button
                type="button"
                onClick={onOpenExamManager}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F294D] hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap cursor-pointer min-h-[40px]"
              >
                <CalendarClock className="h-4 w-4 text-[#1D4ED8]" />
                Manajemen Ujian ({exams.filter((e) => !e.archived).length})
              </button>
            )}
            {activeTab === 'students' && (
              <>
                <button
                  type="button"
                  onClick={downloadStudentTemplateExcel}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[40px]"
                >
                  <Download className="h-4 w-4" />
                  Template Excel
                </button>
                {userRole === 'admin' && (
                  <>
                    <button
                      type="button"
                      onClick={openBulkResetModal}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-100 whitespace-nowrap cursor-pointer min-h-[40px]"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Reset Progress Massal
                    </button>
                    <button
                      type="button"
                      onClick={openStudentImportModal}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3.5 py-2.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer min-h-[40px]"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      Impor Excel Siswa
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={openCreateStudent}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer min-h-[40px]"
                >
                  <UserPlus className="h-4 w-4" />
                  Tambah Siswa
                </button>
              </>
            )}
            {activeTab === 'staff' && (
              <button
                type="button"
                onClick={openCreateTeacher}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer min-h-[40px] w-full sm:w-auto"
              >
                <UserPlus className="h-4 w-4" />
                Tambah Guru Baru
              </button>
            )}
            {activeTab === 'classes' && (
              <button
                type="button"
                onClick={openCreateClass}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer min-h-[40px] w-full sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                Tambah Kelas Baru
              </button>
            )}
          </div>
        </div>

        {/* Segmented Sub-Tab Navigation */}
        {userRole === 'admin' && (
          <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('students')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                activeTab === 'students'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-4 w-4 text-[#1D4ED8] shrink-0" />
              <span>Siswa ({students.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('staff')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                activeTab === 'staff'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="h-4 w-4 text-[#1D4ED8] shrink-0" />
              <span>Guru & Admin ({teachers.length + admins.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('classes')}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                activeTab === 'classes'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <School className="h-4 w-4 text-[#1D4ED8] shrink-0" />
              <span>Kelas ({classes.length})</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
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
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* TAB 1: DATA SISWA */}
      {activeTab === 'students' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Cari nama siswa, NISN, kelas, atau kode QR..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="stu-class-filter" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                Kelas:
              </label>
              <select
                id="stu-class-filter"
                value={studentClassFilter}
                onChange={(e) => setStudentClassFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
              >
                <option value="all">Semua Kelas ({students.length})</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.studentCount})
                  </option>
                ))}
              </select>

              <label htmlFor="stu-room-filter" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                Ruang Ujian:
              </label>
              <select
                id="stu-room-filter"
                value={studentRoomFilter}
                onChange={(e) => setStudentRoomFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
              >
                <option value="all">Semua Ruang ({distinctStudentRooms.length})</option>
                {distinctStudentRooms.map(([roomName, count]) => (
                  <option key={roomName} value={roomName}>
                    {roomName} ({count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ) : filteredStudents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Tidak ada data siswa yang cocok. Klik <strong>Impor Excel Siswa</strong> atau{' '}
              <strong>Tambah Siswa</strong> untuk mendaftarkan peserta ujian baru.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3">NISN (Username)</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Ruang Ujian</th>
                      <th className="px-4 py-3">Kode Kartu QR</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedStudents.map((stu) => (
                      <tr key={stu.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5 font-semibold text-slate-900">{stu.name}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums">
                          {stu.nisnOrNip}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold text-[#0F294D]">
                          {stu.className}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">{stu.room}</td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#1D4ED8]">
                          {stu.qrCodeToken}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            {userRole === 'admin' && (
                              <button
                                type="button"
                                onClick={() => void openStudentProgressModal(stu)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer whitespace-nowrap"
                                title="Lihat, Ubah, atau Hapus Progress Ujian Siswa"
                              >
                                <Activity className="h-3.5 w-3.5" />
                                Progress
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openPasswordModal(stu)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer whitespace-nowrap"
                              title="Ubah Kata Sandi Siswa"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Sandi
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditStudent(stu)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteStudent(stu)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                              title="Hapus Siswa"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-3">
                {paginatedStudents.map((stu) => (
                  <div
                    key={stu.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 truncate">{stu.name}</p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          NISN {stu.nisnOrNip} · {stu.className}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-[#1D4ED8] shrink-0">
                        {stu.qrCodeToken}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">Ruang: {stu.room}</p>
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                      {userRole === 'admin' && (
                        <button
                          type="button"
                          onClick={() => void openStudentProgressModal(stu)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 py-2 text-xs font-semibold text-emerald-700 min-h-[40px] cursor-pointer"
                        >
                          <Activity className="h-3.5 w-3.5" />
                          Progress
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openPasswordModal(stu)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-[#EFF6FF] py-2 text-xs font-semibold text-[#1D4ED8] min-h-[40px] cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Ubah Sandi
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditStudent(stu)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-[#0F294D] min-h-[40px] cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Ubah Data
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteStudent(stu)}
                        className="inline-flex items-center justify-center rounded-lg border border-red-200 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] min-h-[40px] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    Menampilkan{' '}
                    <strong className="text-slate-900">
                      {studentStartIdx + 1}–
                      {Math.min(studentStartIdx + studentPageSize, filteredStudents.length)}
                    </strong>{' '}
                    dari <strong className="text-slate-900">{filteredStudents.length}</strong> siswa
                  </span>
                  <select
                    value={studentPageSize}
                    onChange={(e) => setStudentPageSize(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <option value={20}>20 / hal</option>
                    <option value={25}>25 / hal</option>
                    <option value={50}>50 / hal</option>
                    <option value={100}>100 / hal</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeStudentPage <= 1}
                    onClick={() => setStudentPage(1)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                  >
                    Awal
                  </button>
                  <button
                    type="button"
                    disabled={safeStudentPage <= 1}
                    onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <span className="px-2 font-mono font-semibold text-slate-900 tabular-nums">
                    {safeStudentPage} / {totalStudentPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeStudentPage >= totalStudentPages}
                    onClick={() => setStudentPage((p) => Math.min(totalStudentPages, p + 1))}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                  <button
                    type="button"
                    disabled={safeStudentPage >= totalStudentPages}
                    onClick={() => setStudentPage(totalStudentPages)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                  >
                    Akhir
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: GURU & ADMIN (ACCOUNT & PASSWORD MANAGEMENT) */}
      {activeTab === 'staff' && (
        <section className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder="Cari nama guru, admin, username, NIP, atau mapel..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <p className="text-xs text-slate-500">
              Total <strong className="font-mono text-slate-800">{teachers.length}</strong> guru ·{' '}
              <strong className="font-mono text-slate-800">{admins.length}</strong> administrator
            </p>
          </div>

          {/* Section A: Guru Mata Pelajaran */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F294D] flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-[#1D4ED8]" />
                Akun Guru Mata Pelajaran ({filteredTeachers.length})
              </h2>
            </div>

            {filteredTeachers.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Belum ada akun guru yang cocok. Klik <strong>Tambah Guru Baru</strong> untuk mendaftarkan guru.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3">Nama Guru</th>
                        <th className="px-4 py-3">Username / NIP</th>
                        <th className="px-4 py-3">Mata Pelajaran</th>
                        <th className="px-4 py-3">Ruang</th>
                        <th className="px-4 py-3 text-right">Aksi & Keamanan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTeachers.map((tch) => (
                        <tr key={tch.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3.5 font-semibold text-slate-900">{tch.name}</td>
                          <td className="px-4 py-3.5 text-xs">
                            <p className="font-mono font-semibold text-[#0F294D]">{tch.username}</p>
                            {tch.nisnOrNip && tch.nisnOrNip !== tch.username && (
                              <p className="font-mono text-[11px] text-slate-500">NIP {tch.nisnOrNip}</p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs font-medium text-slate-800">
                            {tch.subject || '-'}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600">{tch.room || 'Ruang Guru'}</td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openPasswordModal(tch)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer whitespace-nowrap"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Ubah Sandi
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditTeacher(tch)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Ubah
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteTeacher(tch)}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                                title="Hapus Guru"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-3">
                  {filteredTeachers.map((tch) => (
                    <div
                      key={tch.id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 truncate">{tch.name}</p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono text-[#0F294D] font-semibold">{tch.username}</span> ·{' '}
                          {tch.subject || 'Guru Mapel'} · {tch.room || 'Ruang Guru'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                        <button
                          type="button"
                          onClick={() => openPasswordModal(tch)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-[#EFF6FF] py-2 text-xs font-semibold text-[#1D4ED8] min-h-[40px] cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Ubah Sandi
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditTeacher(tch)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-[#0F294D] min-h-[40px] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteTeacher(tch)}
                          className="inline-flex items-center justify-center rounded-lg border border-red-200 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] min-h-[40px] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Section B: Akun Administrator & Proktor */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-[#0F294D] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#15803D]" />
              Akun Administrator & Proktor Utama ({filteredAdmins.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredAdmins.map((adm) => (
                <div
                  key={adm.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900 truncate">
                      {adm.name}
                      {adm.id === currentUserId && (
                        <span className="ml-2 text-xs font-semibold text-[#15803D]">
                          (Akun Anda)
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Username: <span className="font-mono font-semibold text-[#0F294D]">{adm.username}</span> ·{' '}
                      {adm.room || 'Ruang Server Utama'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditAdmin(adm)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 min-h-[40px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Ubah Nama
                    </button>
                    <button
                      type="button"
                      onClick={() => openPasswordModal(adm)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3.5 min-h-[40px] text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Ubah Sandi
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TAB 2: PENGATURAN KELAS (ROMBEL) */}
      {activeTab === 'classes' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit overflow-x-auto max-w-full">
              {Array.from(
                new Set([
                  'all',
                  'Kelas VII',
                  'Kelas VIII',
                  'Kelas IX',
                  ...classes.map((c) => c.gradeLevel).filter(Boolean),
                ])
              ).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setClassGradeFilter(g)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    classGradeFilter === g
                      ? 'bg-white text-[#0F294D] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g === 'all' ? 'Semua Jenjang' : g}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadClassTemplateExcel}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Template Kelas
              </button>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                {importingClasses ? 'Mengimpor...' : 'Impor Kelas Excel'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  disabled={importingClasses}
                  onChange={handleImportClassesExcel}
                  className="hidden"
                />
              </label>
              <p className="text-xs text-slate-500">
                Menampilkan <strong className="font-mono text-slate-800">{filteredClasses.length}</strong> rombongan belajar aktif
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredClasses.map((cls) => {
              const fillPct = Math.min(100, Math.round((cls.studentCount / Math.max(1, cls.capacity)) * 100));
              return (
                <div
                  key={cls.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-[#1D4ED8]">{cls.gradeLevel}</span>
                      <span className="font-mono tabular-nums">
                        {cls.studentCount} / {cls.capacity} siswa
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[#0F294D]">Kelas {cls.name}</h3>
                    <div className="text-xs text-slate-600 space-y-1">
                      <p>
                        Wali Kelas:{' '}
                        <span className="font-medium text-slate-900">
                          {cls.homeroomTeacher || 'Belum ditetapkan'}
                        </span>
                      </p>
                      <p>
                        Ruang Lab Utama:{' '}
                        <span className="font-medium text-slate-900">{cls.defaultRoom}</span>
                      </p>
                    </div>

                    <div className="pt-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#1D4ED8]"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setStudentClassFilter(cls.name);
                        setActiveTab('students');
                      }}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Lihat Siswa ({cls.studentCount})
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditClass(cls)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteClass(cls)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                        title="Hapus Kelas"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: PENJADWALAN UJIAN */}
      {activeTab === 'schedule' && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Jadwal Aktif & Terjadwal</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0F294D] tabular-nums">
                {activePoolExams.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Sesi Dibuka ({draftExamCount} Draft)</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
                {activeExamCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Diarsipkan (Nonaktif)</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#B45309] tabular-nums">
                {archivedPoolExams.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Deteksi Bentrok Ruang/Kelas</p>
              <p
                className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                  conflictingExamCount > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                }`}
              >
                {conflictingExamCount === 0 ? '0 Aman' : `${conflictingExamCount} Jadwal`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setScheduleArchiveTab('active')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      scheduleArchiveTab === 'active'
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Penentuan Ujian Aktif ({activePoolExams.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleArchiveTab('archived')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      scheduleArchiveTab === 'archived'
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Arsip Ujian ({archivedPoolExams.length})
                  </button>
                </div>

                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={scheduleSearch}
                    onChange={(e) => setScheduleSearch(e.target.value)}
                    placeholder="Cari judul ujian, mapel, ruang lab, kelas, atau token..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {scheduleArchiveTab === 'active' && (
                  <select
                    aria-label="Filter status ujian"
                    value={scheduleStatusFilter}
                    onChange={(e) =>
                      setScheduleStatusFilter(
                        e.target.value as 'all' | 'active' | 'draft' | 'closed'
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
                  >
                    <option value="all">Semua Status</option>
                    <option value="active">Aktif (Dibuka)</option>
                    <option value="draft">Terjadwal (Draft)</option>
                    <option value="closed">Ditutup</option>
                  </select>
                )}

                <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setScheduleView('timeline')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      scheduleView === 'timeline'
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    Linimasa Harian
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleView('list')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      scheduleView === 'list'
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <LayoutList className="h-3.5 w-3.5" />
                    Daftar Ringkas
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit overflow-x-auto max-w-full">
                {Array.from(
                  new Set([
                    'all',
                    'Kelas VII',
                    'Kelas VIII',
                    'Kelas IX',
                    ...exams.map((e) => e.gradeLevel).filter(Boolean),
                  ])
                ).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setScheduleGradeFilter(g)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      scheduleGradeFilter === g
                        ? 'bg-white text-[#0F294D] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {g === 'all' ? 'Semua Jenjang' : g}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Menampilkan <strong className="font-mono text-slate-800">{filteredExams.length}</strong>{' '}
                {scheduleArchiveTab === 'archived' ? 'ujian diarsipkan' : 'jadwal aktif'}
              </p>
            </div>
          </div>

          {filteredExams.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Tidak ada jadwal ujian yang sesuai filter. Klik <strong>Jadwalkan Ujian Baru</strong> untuk menambahkan sesi CBT.
            </div>
          ) : scheduleView === 'timeline' ? (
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
                      {dayExams.length} sesi terjadwal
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

      {/* MODAL: BULK EXCEL STUDENT IMPORT */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  Impor Massal Peserta Didik & Penyesuaian Kelas Otomatis
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Unggah Data Siswa dari Excel (.xlsx / .csv)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
              <div className="text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-900">
                  Belum punya format berkasnya? Unduh template Excel resmi dulu.
                </p>
                <p>
                  Kolom <code className="font-mono text-[#0F294D]">kelas</code> menerima format seperti{' '}
                  <code className="font-mono">VII-C</code> atau <code className="font-mono">7C</code> dan otomatis membuat rombel baru jika belum ada.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadStudentTemplateExcel}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Unduh Template .xlsx
              </button>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-7 text-center cursor-pointer hover:border-[#1D4ED8] transition-colors">
              <FileSpreadsheet className="h-8 w-8 text-[#1D4ED8]" />
              <span className="mt-2 text-sm font-semibold text-slate-900">
                {importFileName ? `Berkas dipilih: ${importFileName}` : 'Pilih File Excel (.xlsx, .xls) atau CSV'}
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Hingga 500 siswa per unggahan · Kartu QR dibuat otomatis untuk setiap peserta baru
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleStudentExcelSelect(e)}
                className="hidden"
              />
            </label>

            {importParseError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
                {importParseError}
              </div>
            )}

            {importRows.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900">
                    Pratinjau {importRows.length} baris siswa siap diimpor
                  </p>
                  {pendingAutoClasses.length > 0 && (
                    <p className="text-xs font-semibold text-[#1D4ED8]">
                      Kelas baru otomatis dibuat: {pendingAutoClasses.join(', ')}
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Pengaturan Ruang Ujian Siswa (Terpisah dari Kelas)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Kolom <code className="font-mono">ruang_ujian</code> dari Excel langsung dipakai per siswa. Anda juga bisa mengubah langsung di tabel pratinjau atau atur fallback untuk baris yang kosong.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700">
                        Jika kolom ruang_ujian kosong:
                      </label>
                      <select
                        value={importRoomFallbackMode}
                        onChange={(e) =>
                          setImportRoomFallbackMode(e.target.value as 'fixed' | 'auto_capacity')
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-[#0F294D]"
                      >
                        <option value="fixed">Isi Ruang Default</option>
                        <option value="auto_capacity">Bagi Otomatis per Kapasitas</option>
                      </select>
                    </div>
                    {importRoomFallbackMode === 'fixed' ? (
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700">
                          Nama Ruang Ujian Default
                        </label>
                        <input
                          type="text"
                          value={importDefaultRoom}
                          onChange={(e) => setImportDefaultRoom(e.target.value)}
                          placeholder="Contoh: Ruang Ujian 01"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block font-semibold text-slate-700">
                            Awalan Nama Ruang
                          </label>
                          <input
                            type="text"
                            value={importAutoRoomPrefix}
                            onChange={(e) => setImportAutoRoomPrefix(e.target.value)}
                            placeholder="Ruang Ujian"
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700">
                            Kapasitas / Ruang
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={importAutoRoomCapacity}
                            onChange={(e) =>
                              setImportAutoRoomCapacity(Math.max(1, Number(e.target.value) || 20))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs font-bold text-[#0F294D]"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={upsertExisting}
                    onChange={(e) => setUpsertExisting(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Perbarui data, kelas & ruang ujian jika NISN sudah terdaftar
                    </strong>{' '}
                    — cocok untuk pembaruan ruang ujian atau kenaikan kelas massal tanpa menghapus riwayat akun.
                  </span>
                </label>

                <div className="max-h-60 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-[#F8FAFC] text-slate-600">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Nama Siswa</th>
                        <th className="px-3 py-2">NISN</th>
                        <th className="px-3 py-2">Kelas (Rombel)</th>
                        <th className="px-3 py-2">Ruang Ujian (Dapat Diubah)</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importRows.slice(0, 60).map((r, idx) => {
                        const clsUpper = r.className.trim().toUpperCase();
                        const isNewClass = Boolean(clsUpper && !existingClassNames.has(clsUpper));
                        const isExistingStu = existingNisnSet.has(r.nisnOrNip.trim());
                        return (
                          <tr key={`${r.nisnOrNip}-${idx}`}>
                            <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                            <td className="px-3 py-2 font-semibold text-slate-900">
                              {r.name || <span className="text-[#B91C1C]">Kosong</span>}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {r.nisnOrNip || <span className="text-[#B91C1C]">Kosong</span>}
                            </td>
                            <td className="px-3 py-2">
                              <span className="font-semibold text-[#0F294D]">{clsUpper || '-'}</span>
                              {isNewClass && (
                                <span className="ml-1.5 text-[11px] font-semibold text-[#1D4ED8]">
                                  (Baru · {inferGradeLabelFromClass(clsUpper)})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-1.5">
                              <input
                                type="text"
                                value={r.room}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setImportRows((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, room: nextVal } : item
                                    )
                                  );
                                }}
                                placeholder={
                                  importRoomFallbackMode === 'auto_capacity'
                                    ? `${importAutoRoomPrefix} (otomatis)`
                                    : importDefaultRoom || 'Ruang Ujian 01'
                                }
                                className="w-36 rounded border border-slate-200 px-2 py-1 text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
                              />
                            </td>
                            <td className="px-3 py-2 font-semibold">
                              {isExistingStu ? (
                                <span className="text-[#B45309]">
                                  {upsertExisting ? 'Perbarui Data' : 'Akan Dilewati'}
                                </span>
                              ) : (
                                <span className="text-[#15803D]">Siswa Baru</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {importRows.length > 60 && (
                  <p className="text-[11px] text-slate-500">
                    Menampilkan 60 baris pertama dari total {importRows.length} siswa yang akan diproses.
                  </p>
                )}
              </div>
            )}

            {importProgress && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#0F294D]">
                    <RefreshCw
                      className={`h-4 w-4 text-[#1D4ED8] ${
                        importProgress.active ? 'animate-spin' : ''
                      }`}
                    />
                    <span>
                      {importProgress.active
                        ? `Memproses Batch ${importProgress.currentBatch} dari ${importProgress.totalBatches}...`
                        : `Terhenti di Batch ${importProgress.currentBatch} dari ${importProgress.totalBatches}`}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-[#1D4ED8] tabular-nums">
                    {importProgress.processed} / {importProgress.total} (
                    {Math.round((importProgress.processed / Math.max(1, importProgress.total)) * 100)}
                    %)
                  </span>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      importProgress.failedAtIndex !== null ? 'bg-amber-500' : 'bg-[#1D4ED8]'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (importProgress.processed / Math.max(1, importProgress.total)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600 tabular-nums">
                  <span className="text-emerald-700">Baru: {importProgress.created}</span>
                  <span className="text-blue-700">Diperbarui: {importProgress.updated}</span>
                  <span className="text-amber-700">Dilewati: {importProgress.skipped}</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={importingStudents}
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              {importProgress?.failedAtIndex !== null && importProgress?.failedAtIndex !== undefined && (
                <button
                  type="button"
                  disabled={importingStudents}
                  onClick={() => void handleCommitStudentImport(importProgress.failedAtIndex ?? 0)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Lanjutkan Sisa Data (#{(importProgress.failedAtIndex ?? 0) + 1}–{importProgress.total})
                </button>
              )}
              <button
                type="button"
                disabled={importRows.length === 0 || importingStudents}
                onClick={() => void handleCommitStudentImport(0)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-50"
              >
                {importingStudents ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {importingStudents
                  ? `Mengimpor (${importProgress?.processed ?? 0}/${importRows.length})...`
                  : `Impor ${importRows.length} Siswa & Sesuaikan Kelas`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT STUDENT */}
      {studentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingStudent ? 'Ubah Data Siswa' : 'Tambah Siswa Peserta CBT'}
              </h3>
              <button
                type="button"
                onClick={() => setStudentModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="space-y-3.5">
              {!editingStudent && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-xs space-y-1.5">
                  <p className="font-semibold text-[#0F294D]">
                    Preset Cepat Jenjang (SD · SMP · SMA/SMK · Kuliah):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'SD (6-A)', cls: '6-A', room: 'Ruang SD' },
                      { label: 'Tryout SD', cls: 'SD-TRYOUT', room: 'Ruang Tryout SD' },
                      { label: 'SMP (VII-A)', cls: 'VII-A', room: 'Lab Komputer 01' },
                      { label: 'SMA/SMK (X-A)', cls: 'X-A', room: 'Lab Komputer 01' },
                      { label: 'Kuliah (MHS-S1)', cls: 'MHS-S1', room: 'Ruang Kuliah 01' },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setStuClass(preset.cls);
                          setStuRoom(preset.room);
                        }}
                        className="rounded-md border border-blue-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F294D] hover:bg-[#1D4ED8] hover:text-white cursor-pointer transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Lengkap Siswa
                </label>
                <input
                  type="text"
                  value={stuName}
                  onChange={(e) => setStuName(e.target.value)}
                  placeholder="Contoh: Nabila Azzahra Putri"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  NISN / NIM / ID Peserta (Digunakan untuk Login)
                </label>
                <input
                  type="text"
                  value={stuNisn}
                  onChange={(e) => setStuNisn(e.target.value)}
                  placeholder="Contoh: 0091234599"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kelas / Rombel / Prodi
                  </label>
                  <input
                    type="text"
                    list="universal-class-suggestions"
                    value={stuClass}
                    onChange={(e) => handleStudentClassSelect(e.target.value.toUpperCase())}
                    placeholder="Contoh: 6-A, VII-A, XII-IPA-1, MHS-S1"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium text-[#0F294D] uppercase"
                  />
                  <datalist id="universal-class-suggestions">
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({c.gradeLevel})
                      </option>
                    ))}
                    <option value="SD-TRYOUT">SD-TRYOUT (Tryout SD)</option>
                    <option value="6-A">6-A (Kelas VI SD)</option>
                    <option value="X-A">X-A (Kelas X SMA/SMK)</option>
                    <option value="XII-IPA-1">XII-IPA-1 (Kelas XII SMA)</option>
                    <option value="MHS-S1">MHS-S1 (Mahasiswa / Kuliah)</option>
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Ruang Ujian</label>
                  <input
                    type="text"
                    value={stuRoom}
                    onChange={(e) => setStuRoom(e.target.value)}
                    placeholder="Lab Komputer 01"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {editingStudent ? 'Kata Sandi Baru (Kosongkan jika tidak diubah)' : 'Kata Sandi Awal'}
                </label>
                <input
                  type="text"
                  value={stuPassword}
                  onChange={(e) => setStuPassword(e.target.value)}
                  placeholder={editingStudent ? 'Biarkan kosong untuk mempertahankan sandi' : 'Default: sama dengan NISN'}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
                {!editingStudent && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Kode Kartu QR akan dibuat otomatis dan siap dicetak di menu Kartu QR.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setStudentModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingStudent}
                  className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  {savingStudent ? 'Menyimpan...' : editingStudent ? 'Simpan Perubahan' : 'Tambah Siswa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT CLASS */}
      {classModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingClass ? `Ubah Kelas ${editingClass.name}` : 'Tambah Rombel / Kelas Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nama Kelas</label>
                  <input
                    type="text"
                    value={clsName}
                    onChange={(e) => setClsName(e.target.value.toUpperCase())}
                    placeholder="Contoh: 6-A, VII-C, XII-IPA-1, TI-SEMESTER-3"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Jenjang / Program</label>
                  <select
                    value={clsGrade}
                    onChange={(e) => setClsGrade(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  >
                    {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                      <optgroup key={grp.category} label={grp.category}>
                        {grp.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Wali Kelas</label>
                <input
                  type="text"
                  value={clsHomeroom}
                  onChange={(e) => setClsHomeroom(e.target.value)}
                  placeholder="Contoh: Dra. Sri Rahayu"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Ruang Lab Utama
                  </label>
                  <input
                    type="text"
                    value={clsRoom}
                    onChange={(e) => setClsRoom(e.target.value)}
                    placeholder="Lab Komputer 02"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Kapasitas</label>
                  <input
                    type="number"
                    min={5}
                    max={5000}
                    value={clsCapacity}
                    onChange={(e) => setClsCapacity(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingClass}
                  className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  {savingClass ? 'Menyimpan...' : editingClass ? 'Simpan Kelas' : 'Buat Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SCHEDULE / EDIT EXAM */}
      {examModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  Penjadwalan Sesi CBT · Deteksi Bentrok Otomatis
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  {editingExam ? 'Ubah Jadwal Ujian' : 'Jadwalkan Ujian CBT Baru'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setExamModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modalConflicts.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-[#92400E] flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
                <div className="space-y-1">
                  <p className="font-bold">Peringatan Bentrok Jadwal Terdeteksi</p>
                  {modalConflicts.map((c) => (
                    <p key={c.otherExamId}>
                      Beririsan dengan <strong>{c.otherTitle}</strong> — {c.reasons.join(' & ')}. Pertimbangkan mengganti slot sesi, ruang lab, atau kelas target.
                    </p>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveExam} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label className="block text-xs font-semibold text-slate-700">Judul Ujian</label>
                  <input
                    type="text"
                    value={exTitle}
                    onChange={(e) => setExTitle(e.target.value)}
                    placeholder="Contoh: Penilaian Harian — Matematika Bab Aljabar"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mata Pelajaran
                  </label>
                  <input
                    type="text"
                    value={exSubject}
                    onChange={(e) => setExSubject(e.target.value)}
                    placeholder="Matematika / IPA / Bahasa Inggris"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    Preset Cepat Slot Waktu Sesi Sekolah
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    Estimasi selesai:{' '}
                    {formatTimeWindow(
                      new Date(exScheduledAt || Date.now()).toISOString(),
                      exDuration
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SESSION_PRESETS.map((p) => {
                    const active = exSessionSlot === p.slot;
                    return (
                      <button
                        key={p.slot}
                        type="button"
                        onClick={() => applySessionPreset(p)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          active
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Jenjang SMP</label>
                  <select
                    value={exGrade}
                    onChange={(e) => {
                      setExGrade(e.target.value);
                      setExTargetClasses('');
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                      <optgroup key={grp.category} label={grp.category}>
                        {grp.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value="Semua Jenjang">Semua Jenjang</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Tanggal & Jam Mulai
                  </label>
                  <input
                    type="datetime-local"
                    value={exScheduledAt}
                    onChange={(e) => setExScheduledAt(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Slot Sesi</label>
                  <select
                    value={exSessionSlot}
                    onChange={(e) => setExSessionSlot(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="Sesi 1">Sesi 1 (07.30–09.00)</option>
                    <option value="Sesi 2">Sesi 2 (09.30–11.00)</option>
                    <option value="Sesi 3">Sesi 3 (11.30–13.00)</option>
                    <option value="Sesi 4">Sesi 4 (13.30–15.00)</option>
                  </select>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  Target Kelas Peserta ({exGrade}) — kosongkan untuk semua kelas di jenjang ini:
                </p>
                <div className="flex flex-wrap gap-2">
                  {classesForSelectedExamGrade.map((c) => {
                    const selected = exTargetClasses
                      .split(',')
                      .map((s) => s.trim())
                      .includes(c.name);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleTargetClass(c.name)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          selected
                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {c.name} ({c.studentCount} siswa)
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Ruang Ujian</label>
                  <input
                    type="text"
                    value={exRoom}
                    onChange={(e) => setExRoom(e.target.value)}
                    placeholder="Lab Komputer 01 & 02"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Durasi (mnt)</label>
                  <input
                    type="number"
                    min={10}
                    max={240}
                    value={exDuration}
                    onChange={(e) => setExDuration(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">KKM</label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={exKkm}
                    onChange={(e) => setExKkm(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Status Jadwal</label>
                  <select
                    value={exStatus}
                    onChange={(e) => setExStatus(e.target.value as 'active' | 'draft' | 'closed')}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="active">Aktif (Langsung Terbuka di Portal Siswa)</option>
                    <option value="draft">Terjadwal / Draft (Belum Dibuka)</option>
                    <option value="closed">Ditutup</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Batas Pelanggaran Kunci Otomatis
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={exMaxViolations}
                    onChange={(e) => setExMaxViolations(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              {/* Pengawasan Kamera & AI Proctoring Selector */}
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
                <label className="block text-xs font-semibold text-[#0F294D]">
                  Mode Pengawasan Kamera & AI Proctoring
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'ai',
                      title: 'Kamera + AI Proctoring',
                      desc: 'Deteksi wajah & kecurangan otomatis via AI Vision',
                      active: exProctoring && exAiProctoring,
                      onSelect: () => {
                        setExProctoring(true);
                        setExAiProctoring(true);
                      },
                    },
                    {
                      id: 'camera_only',
                      title: 'Kamera Pengawas (Non-AI)',
                      desc: 'Snapshot kamera dipantau proktor tanpa analisis AI',
                      active: exProctoring && !exAiProctoring,
                      onSelect: () => {
                        setExProctoring(true);
                        setExAiProctoring(false);
                      },
                    },
                    {
                      id: 'none',
                      title: 'Tanpa Kamera',
                      desc: 'Hanya anti-cheat browser (pindah tab / salin soal)',
                      active: !exProctoring,
                      onSelect: () => {
                        setExProctoring(false);
                        setExAiProctoring(false);
                      },
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={opt.onSelect}
                      className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                        opt.active
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-xs font-bold">{opt.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">{opt.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Token Policy & Question Shuffle */}
              <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3.5 text-xs text-slate-700">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exRequireToken}
                    onChange={(e) => setExRequireToken(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                  />
                  <span>
                    <strong className="text-slate-900">Wajibkan Token Ujian (6 Karakter)</strong> — Jika dimatikan (opsional), siswa tetap dapat langsung masuk ujian sesuai jadwal menggunakan akun kelas masing-masing tanpa memasukkan token.
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer border-t border-slate-100 pt-2.5">
                  <input
                    type="checkbox"
                    checked={exShuffle}
                    onChange={(e) => setExShuffle(e.target.checked)}
                    className="h-4 w-4 accent-[#1D4ED8]"
                  />
                  <span>Acak urutan soal secara otomatis per siswa</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setExamModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingExam}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {savingExam
                    ? 'Menyimpan...'
                    : editingExam
                      ? 'Simpan Perubahan Jadwal'
                      : 'Terbitkan Jadwal Ujian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT TEACHER */}
      {teacherModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingTeacher ? 'Ubah Data Akun Guru' : 'Tambah Akun Guru Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setTeacherModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTeacher} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Lengkap & Gelar Guru
                </label>
                <input
                  type="text"
                  value={tchName}
                  onChange={(e) => setTchName(e.target.value)}
                  placeholder="Contoh: Siti Nurhaliza, S.Pd."
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Username Login
                  </label>
                  <input
                    type="text"
                    value={tchUsername}
                    onChange={(e) => setTchUsername(e.target.value)}
                    placeholder="Contoh: guru03"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    NIP (Opsional)
                  </label>
                  <input
                    type="text"
                    value={tchNip}
                    onChange={(e) => setTchNip(e.target.value)}
                    placeholder="198901012019032001"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Mata Pelajaran 1 (Wajib)
                  </label>
                  <input
                    type="text"
                    value={tchSubject}
                    onChange={(e) => setTchSubject(e.target.value)}
                    placeholder="Contoh: Matematika"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Mata Pelajaran 2 (Opsional · Maks. 2 Mapel)
                  </label>
                  <input
                    type="text"
                    value={tchSubject2}
                    onChange={(e) => setTchSubject2(e.target.value)}
                    placeholder="Contoh: IPA Terpadu (kosongkan jika 1 mapel)"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ruang / Lab
                </label>
                <input
                  type="text"
                  value={tchRoom}
                  onChange={(e) => setTchRoom(e.target.value)}
                  placeholder="Ruang Guru"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {editingTeacher
                    ? 'Kata Sandi Baru (Kosongkan jika tidak diubah)'
                    : 'Kata Sandi Awal (Minimal 6 karakter)'}
                </label>
                <input
                  type="text"
                  value={tchPassword}
                  onChange={(e) => setTchPassword(e.target.value)}
                  placeholder={editingTeacher ? 'Biarkan kosong untuk mempertahankan sandi' : 'Default: guru123'}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm"
                />
              </div>

              {/* Per-Teacher Feature Permissions & Class/Subject Scoping */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
                <p className="text-xs font-bold text-[#0F294D]">
                  Pengaturan Hak Akses & Pembatasan Fitur Guru
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                  {[
                    { key: 'canManageQuestionBank', label: 'Akses Bank Soal' },
                    { key: 'canManageExams', label: 'Akses Manajemen Ujian' },
                    { key: 'canMonitorLive', label: 'Akses Pemantauan Live' },
                    { key: 'canGradeAndAnalytics', label: 'Akses Nilai & Koreksi' },
                    { key: 'canAccessSimulation', label: 'Akses Simulasi & Laporan' },
                    { key: 'canResetExamSessions', label: 'Reset / Buka Kunci Sesi Ujian' },
                    { key: 'canManageStudents', label: 'Kelola & Reset Sandi Siswa' },
                  ].map((perm) => (
                    <label key={perm.key} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(tchPermissions[perm.key as keyof TeacherPermissions])}
                        onChange={(e) =>
                          setTchPermissions((prev) => ({
                            ...prev,
                            [perm.key]: e.target.checked,
                          }))
                        }
                        className="accent-[#1D4ED8]"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>

                <div className="border-t border-slate-200 pt-2.5 space-y-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F294D] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tchPermissions.onlyOwnSubject}
                      onChange={(e) =>
                        setTchPermissions((prev) => ({
                          ...prev,
                          onlyOwnSubject: e.target.checked,
                        }))
                      }
                      className="accent-[#1D4ED8]"
                    />
                    Batasi hanya mata pelajaran sendiri ({tchSubject || 'sesuai mapel guru'})
                  </label>

                  <div>
                    <p className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      Batasi Kelas yang Dapat Diakses/Dikelola (kosong = semua kelas):
                    </p>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {classes.map((c) => {
                        const selected = tchPermissions.allowedClasses.includes(c.name);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              setTchPermissions((prev) => ({
                                ...prev,
                                allowedClasses: selected
                                  ? prev.allowedClasses.filter((x) => x !== c.name)
                                  : [...prev.allowedClasses, c.name],
                              }))
                            }
                            className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                              selected
                                ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setTeacherModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 min-h-[40px] text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTeacher}
                  className="rounded-lg bg-[#1D4ED8] px-5 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  {savingTeacher ? 'Menyimpan...' : editingTeacher ? 'Simpan Perubahan' : 'Tambah Guru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: UNIFIED PASSWORD CHANGE (STUDENTS, TEACHERS, ADMINS) */}
      {passwordTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  Pengaturan Keamanan Akun ·{' '}
                  {passwordTarget.role === 'admin'
                    ? 'Administrator'
                    : passwordTarget.role === 'teacher'
                      ? 'Guru'
                      : 'Siswa'}
                </p>
                <h3 className="text-base font-bold text-slate-900 truncate">
                  Ubah Kata Sandi — {passwordTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
              Username / NISN / NIP:{' '}
              <strong className="font-mono text-[#0F294D]">{passwordTarget.username}</strong>
              {passwordTarget.className && ` · ${passwordTarget.className}`}
            </div>

            <form onSubmit={handleSavePassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Kata Sandi Baru (Minimal 6 karakter)
                </label>
                <div className="relative mt-1">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPasswordInput}
                    onChange={(e) => setNewPasswordInput(e.target.value)}
                    placeholder="Masukkan kata sandi baru..."
                    minLength={6}
                    required
                    className="w-full rounded-lg border border-slate-200 px-3 py-2.5 pr-10 text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showNewPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ulangi Kata Sandi Baru
                </label>
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Ketik ulang kata sandi baru..."
                  minLength={6}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              {passwordModalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#B91C1C]">
                  {passwordModalError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 border-t border-slate-100 pt-4">
                {passwordTarget.role === 'student' && (
                  <button
                    type="button"
                    disabled={savingPassword}
                    onClick={() => void handleResetPasswordToNisn()}
                    className="sm:mr-auto rounded-lg border border-amber-200 bg-amber-50 px-3.5 min-h-[40px] text-xs font-semibold text-[#92400E] hover:bg-amber-100 cursor-pointer disabled:opacity-60"
                  >
                    Reset ke NISN ({passwordTarget.nisnOrNip || passwordTarget.username})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPasswordTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 min-h-[40px] text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {savingPassword ? 'Menyimpan Sandi...' : 'Simpan Kata Sandi Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL: EDIT ADMIN NAME & PROFILE */}
      {editingAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8]">Profil Administrator</p>
                <h3 className="text-base font-bold text-slate-900">Ubah Nama & Profil Admin</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminProfile} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Lengkap Admin / Proktor
                </label>
                <input
                  type="text"
                  value={admName}
                  onChange={(e) => setAdmName(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Username Login</label>
                  <input
                    type="text"
                    value={admUsername}
                    onChange={(e) => setAdmUsername(e.target.value)}
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">NIP / ID</label>
                  <input
                    type="text"
                    value={admNip}
                    onChange={(e) => setAdmNip(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ruang Tugas / Unit Kerja
                </label>
                <input
                  type="text"
                  value={admRoom}
                  onChange={(e) => setAdmRoom(e.target.value)}
                  placeholder="Contoh: Ruang Server Utama"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setEditingAdmin(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingAdminProfile}
                  className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  {savingAdminProfile ? 'Menyimpan...' : 'Simpan Profil Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL: WARNING HAPUS SISWA YANG MEMILIKI RIWAYAT UJIAN */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-red-50 p-2.5 text-red-600 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-red-700">
                  Peringatan: Siswa Memiliki Riwayat Ujian!
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Siswa <strong className="text-slate-900">{deleteConfirmTarget.student.name}</strong>{' '}
                  (<span className="font-mono">{deleteConfirmTarget.student.nisnOrNip}</span>) tercatat memiliki riwayat ujian aktif/tersimpan. Menghapus akun ini akan ikut menghapus permanen:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-red-100 bg-red-50/60 p-3 text-xs">
              <div>
                <p className="text-slate-500">Sesi Ujian</p>
                <p className="font-mono font-bold text-red-700">
                  {deleteConfirmTarget.history.sessionsCount} sesi
                </p>
              </div>
              <div>
                <p className="text-slate-500">Hasil Nilai</p>
                <p className="font-mono font-bold text-red-700">
                  {deleteConfirmTarget.history.submissionsCount} nilai
                </p>
              </div>
              <div>
                <p className="text-slate-500">Arsip Remedial</p>
                <p className="font-mono font-bold text-red-700">
                  {deleteConfirmTarget.history.attemptsCount} percobaan
                </p>
              </div>
              <div>
                <p className="text-slate-500">Log Pengawasan</p>
                <p className="font-mono font-bold text-red-700">
                  {deleteConfirmTarget.history.logsCount} log
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingWithHistory}
                onClick={() => void handleConfirmDeleteWithHistory()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deletingWithHistory ? 'Menghapus...' : 'Ya, Hapus Siswa & Riwayatnya'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Student Progress & History Modal (Admin View/Modify/Delete) */}
      {progressModalStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F294D]">
                  Progress &amp; Riwayat Ujian: {progressModalStudent.name}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  NISN {progressModalStudent.nisnOrNip} · {progressModalStudent.className} ·{' '}
                  {progressModalStudent.room}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProgressModalStudent(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            {loadingProgress ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Memuat progress ujian siswa...
              </div>
            ) : progressItems.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-8 text-center text-xs text-slate-500">
                Siswa ini belum memiliki sesi atau riwayat pengerjaan ujian.
              </div>
            ) : (
              <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                {progressItems.map((item) => {
                  const isEditingThis = editingProgressSessionId === item.sessionId;
                  return (
                    <div
                      key={item.sessionId}
                      className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F294D] truncate">
                            {item.examTitle}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.examSubject} · Status:{' '}
                            <strong className="uppercase text-slate-800">{item.status}</strong> ·{' '}
                            Terjawab {item.answeredCount}/{item.totalQuestions} · Pelanggaran{' '}
                            {item.violationsCount}/{item.maxViolations} · Integritas{' '}
                            {item.integrityScore}
                            {item.extraMinutes > 0 ? ` · +${item.extraMinutes} mnt` : ''}
                          </p>
                          {item.submission && (
                            <p className="mt-1 text-xs font-semibold text-emerald-700">
                              Nilai Akhir: {item.submission.percentage}/100 (
                              {item.submission.passedKkm ? 'Tuntas KKM' : 'Belum Tuntas'})
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              isEditingThis
                                ? setEditingProgressSessionId(null)
                                : startEditProgress(item)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            {isEditingThis ? 'Batal Edit' : 'Ubah Progress'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingProgressId === item.sessionId}
                            onClick={() => void handleDeleteProgressItem(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 border-t border-slate-200 pt-3 text-xs bg-white rounded-lg p-3">
                          <div>
                            <label className="block font-semibold text-slate-700">Status Sesi</label>
                            <select
                              value={editProgressForm.status}
                              onChange={(e) =>
                                setEditProgressForm((p) => ({ ...p, status: e.target.value }))
                              }
                              className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5"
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
                              Terjawab (/{item.totalQuestions})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={item.totalQuestions || 999}
                              value={editProgressForm.answeredCount}
                              onChange={(e) =>
                                setEditProgressForm((p) => ({
                                  ...p,
                                  answeredCount: Number(e.target.value),
                                }))
                              }
                              className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700">
                              Pelanggaran (/{item.maxViolations})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={item.maxViolations}
                              value={editProgressForm.violationsCount}
                              onChange={(e) =>
                                setEditProgressForm((p) => ({
                                  ...p,
                                  violationsCount: Number(e.target.value),
                                }))
                              }
                              className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700">
                              Skor Integritas
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editProgressForm.integrityScore}
                              onChange={(e) =>
                                setEditProgressForm((p) => ({
                                  ...p,
                                  integrityScore: Number(e.target.value),
                                }))
                              }
                              className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700">
                              Tambahan Waktu (mnt)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={240}
                              value={editProgressForm.extraMinutes}
                              onChange={(e) =>
                                setEditProgressForm((p) => ({
                                  ...p,
                                  extraMinutes: Number(e.target.value),
                                }))
                              }
                              className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
                            />
                          </div>
                          {item.submission && (
                            <div>
                              <label className="block font-semibold text-slate-700">
                                Nilai Akhir (0–100)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.1"
                                value={editProgressForm.submissionPercentage}
                                onChange={(e) =>
                                  setEditProgressForm((p) => ({
                                    ...p,
                                    submissionPercentage: e.target.value,
                                  }))
                                }
                                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono"
                              />
                            </div>
                          )}
                          <div className="col-span-2 sm:col-span-3 flex items-end justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={savingProgress}
                              onClick={() => void handleSaveProgressEdit(item)}
                              className="rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-50"
                            >
                              {savingProgress ? 'Menyimpan...' : 'Simpan Perubahan Progress'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Bulk Reset Progress Siswa */}
      {bulkResetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F294D]">
                  Reset Progress Siswa Massal
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Hapus sesi pengerjaan, log pelanggaran, dan riwayat nilai agar siswa dapat mengulang ujian sesuai cakupan yang dipilih.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkResetModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup modal reset progress"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Cakupan Reset */}
              <div>
                <label className="block text-xs font-semibold text-[#0F294D]">
                  Pilih Cakupan Reset
                </label>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'exam' as const, label: 'Per Proses Ujian', desc: 'Pilih 1 jadwal ujian' },
                    { id: 'date_range' as const, label: 'Rentang Waktu', desc: 'Filter tanggal ujian' },
                    { id: 'all' as const, label: 'Semua Progress', desc: 'Seluruh siswa & ujian' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setBulkResetScope(opt.id);
                        setBulkResetConfirmAll(false);
                      }}
                      className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                        bulkResetScope === opt.id
                          ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.label}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {(bulkResetScope === 'exam' || bulkResetScope === 'date_range') && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F294D]">
                    {bulkResetScope === 'exam'
                      ? 'Pilih Proses Ujian'
                      : 'Filter Proses Ujian (Opsional)'}
                  </label>
                  <select
                    value={bulkResetExamId}
                    onChange={(e) => setBulkResetExamId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
                  >
                    {bulkResetScope === 'date_range' && (
                      <option value="">Semua Proses Ujian dalam Rentang Tanggal</option>
                    )}
                    {exams.length === 0 && <option value="">Belum ada jadwal ujian</option>}
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.subject} · {ex.gradeLevel})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {bulkResetScope === 'date_range' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F294D]">
                      Dari Tanggal
                    </label>
                    <input
                      type="date"
                      value={bulkResetStartDate}
                      onChange={(e) => setBulkResetStartDate(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F294D]">
                      Sampai Tanggal
                    </label>
                    <input
                      type="date"
                      value={bulkResetEndDate}
                      onChange={(e) => setBulkResetEndDate(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Live Preview */}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-[#92400E]">
                <div className="font-bold">Pratinjau Data yang Akan Direset:</div>
                {loadingBulkPreview ? (
                  <p className="mt-1 text-[11px]">Menghitung jumlah progress terdampak...</p>
                ) : bulkResetPreview ? (
                  <ul className="mt-1.5 space-y-0.5 text-[11px] font-medium">
                    <li>
                      • Sesi Pengerjaan Siswa (Aktif / Terkunci / Selesai):{' '}
                      <strong className="font-mono">{bulkResetPreview.sessionsCount}</strong>
                    </li>
                    <li>
                      • Riwayat Nilai / Submissions:{' '}
                      <strong className="font-mono">{bulkResetPreview.submissionsCount}</strong>
                    </li>
                    <li>
                      • Riwayat Percobaan (Attempts):{' '}
                      <strong className="font-mono">{bulkResetPreview.attemptsCount}</strong>
                    </li>
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px]">
                    Lengkapi filter untuk melihat jumlah progress yang akan dihapus.
                  </p>
                )}
              </div>

              {bulkResetScope === 'all' && (
                <label className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#991B1B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkResetConfirmAll}
                    onChange={(e) => setBulkResetConfirmAll(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#B91C1C]"
                  />
                  <span>
                    Saya yakin ingin menghapus <strong>seluruh progress ujian &amp; riwayat nilai semua siswa</strong>. Tindakan ini tidak dapat dibatalkan.
                  </span>
                </label>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setBulkResetModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  executingBulkReset ||
                  loadingBulkPreview ||
                  (bulkResetScope === 'all' && !bulkResetConfirmAll) ||
                  (bulkResetPreview !== null &&
                    bulkResetPreview.sessionsCount === 0 &&
                    bulkResetPreview.submissionsCount === 0 &&
                    bulkResetPreview.attemptsCount === 0)
                }
                onClick={() => void handleExecuteBulkReset()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {executingBulkReset ? 'Mereset Progress...' : 'Reset Progress Sekarang'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
