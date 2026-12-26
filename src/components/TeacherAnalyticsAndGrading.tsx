import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  Sparkles,
  AlertCircle,
  Clock,
  ShieldCheck,
  BookOpenCheck,
  Eye,
  EyeOff,
  Pencil,
  Trophy,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { exportAnalyticsToExcel, exportAnalyticsToPdf } from '../lib/exportReports';
import { LegerDknPanel } from './LegerDknPanel';
import { StudentReviewModal } from './StudentReviewModal';
import type {
  Exam,
  ExamAnalyticsSummary,
  LeaderboardEntry,
  Question,
  SchoolBranding,
  SubmissionRecord,
  UserRole,
} from '../types/cbt';

interface TeacherAnalyticsAndGradingProps {
  exams: Exam[];
  selectedExamId: string;
  onSelectExam: (id: string) => void;
  branding?: SchoolBranding;
  userRole?: UserRole;
  onExamsChanged?: () => void;
}

export const TeacherAnalyticsAndGrading: React.FC<TeacherAnalyticsAndGradingProps> = ({
  exams,
  selectedExamId,
  onSelectExam,
  branding,
  userRole,
  onExamsChanged,
}) => {
  const [workspaceTab, setWorkspaceTab] = useState<'exam_analytics' | 'leger_dkn'>('exam_analytics');
  const [analytics, setAnalytics] = useState<ExamAnalyticsSummary | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'grades' | 'participation' | 'items'>('grades');
  const [participationFilter, setParticipationFilter] = useState<
    'all' | 'submitted' | 'not_submitted'
  >('all');
  const [participationSearch, setParticipationSearch] = useState('');
  const [savingReviewPolicy, setSavingReviewPolicy] = useState(false);

  // Essay grading modal & Student detail review & Score edit modal state
  const [gradingSub, setGradingSub] = useState<SubmissionRecord | null>(null);
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);
  const [editingScoreSub, setEditingScoreSub] = useState<SubmissionRecord | null>(null);
  const [editPercentage, setEditPercentage] = useState<number>(0);
  const [editFeedback, setEditFeedback] = useState<string>('');
  const [savingScoreEdit, setSavingScoreEdit] = useState(false);
  const [updatingNeutralId, setUpdatingNeutralId] = useState<string | null>(null);
  const [essayScores, setEssayScores] = useState<Record<string, number>>({});
  const [teacherFeedback, setTeacherFeedback] = useState('');
  const [savingGrade, setSavingGrade] = useState(false);
  const [aiAssistingId, setAiAssistingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [savingLeaderboardToggle, setSavingLeaderboardToggle] = useState(false);

  const activeExamId = selectedExamId || exams[0]?.id || '';

  const loadAnalytics = async (examId: string) => {
    if (!examId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [anaRes, qRes] = await Promise.all([
        apiFetch<ExamAnalyticsSummary>(`/api/analytics/exam/${examId}`),
        apiFetch<{ questions: Question[] }>(`/api/exams/${examId}/questions`),
      ]);
      setAnalytics(anaRes);
      setQuestions(qRes.questions);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat laporan analitik ujian.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeExamId) {
      void loadAnalytics(activeExamId);
    }
  }, [activeExamId]);

  const essayQuestions = questions.filter((q) => q.type === 'essay');

  const openEssayGrading = (sub: SubmissionRecord) => {
    const initial: Record<string, number> = {};
    for (const q of essayQuestions) {
      initial[q.id] = Number(sub.itemScores[q.id] || 0);
    }
    setEssayScores(initial);
    setTeacherFeedback(sub.teacherFeedback || '');
    setGradingSub(sub);
  };

  const handleAiSuggestEssay = async (q: Question) => {
    if (!gradingSub) return;
    setAiAssistingId(q.id);
    try {
      const studentAnswer = String(gradingSub.answers[q.id] || '');
      const res = await apiFetch<{ suggestedScore: number; feedback: string }>(
        '/api/ai/suggest-essay-grade',
        {
          method: 'POST',
          body: JSON.stringify({
            prompt: q.prompt,
            rubric: q.rubric || '',
            maxPoints: q.points,
            studentAnswer,
          }),
        }
      );
      setEssayScores((prev) => ({ ...prev, [q.id]: res.suggestedScore }));
      setTeacherFeedback((prev) => (prev ? `${prev} ${res.feedback}` : res.feedback));
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal meminta rekomendasi rubrik AI.');
    } finally {
      setAiAssistingId(null);
    }
  };

  const handleSaveEssayGrade = async () => {
    if (!gradingSub) return;
    setSavingGrade(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ percentage: number; passedKkm: boolean }>(
        `/api/submissions/${gradingSub.id}/grade-essay`,
        {
          method: 'POST',
          body: JSON.stringify({ essayScores, teacherFeedback }),
        }
      );
      setStatusMsg(
        `Nilai final ${gradingSub.studentName} (${res.percentage}/100) berhasil disimpan dan notifikasi otomatis telah dikirim ke siswa.`
      );
      setGradingSub(null);
      await loadAnalytics(activeExamId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan skor esai. Coba lagi.'
      );
    } finally {
      setSavingGrade(false);
    }
  };

  const handleOpenEditScore = (sub: SubmissionRecord) => {
    setEditingScoreSub(sub);
    setEditPercentage(sub.percentage);
    setEditFeedback(sub.teacherFeedback || '');
  };

  const handleSaveScoreEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScoreSub) return;
    setSavingScoreEdit(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/submissions/${editingScoreSub.id}/score`, {
        method: 'PUT',
        body: JSON.stringify({
          percentage: editPercentage,
          teacherFeedback: editFeedback,
        }),
      });
      setStatusMsg(
        `Nilai akhir ${editingScoreSub.studentName} berhasil diperbarui menjadi ${editPercentage}/100.`
      );
      setEditingScoreSub(null);
      await loadAnalytics(activeExamId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan perubahan nilai siswa.');
    } finally {
      setSavingScoreEdit(false);
    }
  };

  const handleChangeNeutralMode = async (
    questionId: string,
    neutralMode: 'normal' | 'bonus_all' | 'excluded'
  ) => {
    if (!activeExamId) return;
    setUpdatingNeutralId(questionId);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ regradedSubmissions: number }>(
        `/api/exams/${activeExamId}/questions/${questionId}/neutral-mode`,
        {
          method: 'PATCH',
          body: JSON.stringify({ neutralMode }),
        }
      );
      const label =
        neutralMode === 'bonus_all'
          ? 'Netral (Bonus Semua Siswa)'
          : neutralMode === 'excluded'
            ? 'Netral (Diabaikan dari Pembagi)'
            : 'Normal';
      setStatusMsg(
        `Status butir soal diubah ke ${label}. ${res.regradedSubmissions} nilai siswa telah dihitung ulang otomatis.`
      );
      await loadAnalytics(activeExamId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status soal netral.');
    } finally {
      setUpdatingNeutralId(null);
    }
  };

  const handleOpenLeaderboard = async () => {
    if (!activeExamId) return;
    setLeaderboardOpen(true);
    setLeaderboardLoading(true);
    try {
      const res = await apiFetch<{ entries: LeaderboardEntry[] }>(
        `/api/exams/${activeExamId}/leaderboard`
      );
      setLeaderboardEntries(res.entries || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat leaderboard tryout.'
      );
    } finally {
      setLeaderboardLoading(false);
    }
  };

  const handleToggleShowLeaderboard = async () => {
    if (!activeExamId || !analytics) return;
    setSavingLeaderboardToggle(true);
    setErrorMsg(null);
    try {
      const nextVal = !Boolean(analytics.exam.showLeaderboard);
      const res = await apiFetch<{ exam: Exam }>(`/api/exams/${activeExamId}`, {
        method: 'PATCH',
        body: JSON.stringify({ showLeaderboard: nextVal }),
      });
      setAnalytics((prev) => (prev ? { ...prev, exam: res.exam } : prev));
      setStatusMsg(
        `Leaderboard Tryout sekarang ${res.exam.showLeaderboard ? 'ditampilkan ke peserta' : 'disembunyikan dari peserta'}.`
      );
      onExamsChanged?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah visibilitas leaderboard.'
      );
    } finally {
      setSavingLeaderboardToggle(false);
    }
  };

  const handleToggleReviewPolicy = async (
    nextAllow: boolean,
    nextShowCorrect?: boolean,
    nextShowScore?: boolean
  ) => {
    if (!activeExamId) return;
    setSavingReviewPolicy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ exam: Exam }>(`/api/exams/${activeExamId}/review-policy`, {
        method: 'PATCH',
        body: JSON.stringify({
          allowStudentReview: nextAllow,
          showCorrectAnswers:
            nextShowCorrect !== undefined
              ? nextShowCorrect
              : analytics?.exam.showCorrectAnswers ?? true,
          showScoreToStudent:
            nextShowScore !== undefined
              ? nextShowScore
              : analytics?.exam.showScoreToStudent ?? true,
        }),
      });
      setAnalytics((prev) => (prev ? { ...prev, exam: res.exam } : prev));
      setStatusMsg(
        `Pengaturan visibilitas siswa diperbarui: Nilai ${res.exam.showScoreToStudent !== false ? 'Ditampilkan' : 'Disembunyikan'} · Pembahasan ${res.exam.allowStudentReview ? (res.exam.showCorrectAnswers ? 'Terbuka (dengan kunci)' : 'Terbuka (tanpa kunci)') : 'Tertutup'}.`
      );
      onExamsChanged?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memperbarui pengaturan pembahasan siswa.'
      );
    } finally {
      setSavingReviewPolicy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Workspace Switcher: Per-Exam Analytics vs Multi-Subject Leger (DKN) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setWorkspaceTab('exam_analytics')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceTab === 'exam_analytics'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Analitik & Koreksi per Ujian
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceTab('leger_dkn')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceTab === 'leger_dkn'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Leger Nilai Gabungan (DKN)
          </button>
        </div>

        <p className="text-xs text-slate-500">
          {workspaceTab === 'leger_dkn'
            ? 'Rekap nilai lintas mata pelajaran per kelas · Siap ekspor Excel e-Rapor & PDF Kop Sekolah'
            : 'Koreksi esai berbantuan AI, analisis butir soal, dan kontrol pembahasan siswa'}
        </p>
      </div>

      {workspaceTab === 'leger_dkn' ? (
        <LegerDknPanel branding={branding} />
      ) : (
        <>
          {/* Header Controls & Automated PDF/Excel Exports */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <label htmlFor="ana-exam" className="block text-xs font-semibold text-slate-500">
                  Laporan Analitik & Penilaian Ujian
                </label>
                <select
                  id="ana-exam"
                  value={activeExamId}
                  onChange={(e) => onSelectExam(e.target.value)}
                  className="mt-1 w-full max-w-full sm:max-w-md rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none"
                >
                  {exams
                    .filter((ex) => !ex.archived)
                    .map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} — KKM {ex.kkm}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={!analytics}
                  onClick={() => void handleOpenLeaderboard()}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Trophy className="h-4 w-4 text-amber-600" />
                  Leaderboard Tryout
                </button>
                <button
                  type="button"
                  disabled={!analytics}
                  onClick={() => analytics && exportAnalyticsToExcel(analytics)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#15803D]" />
                  Ekspor Excel (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={!analytics}
                  onClick={() => analytics && exportAnalyticsToPdf(analytics, branding)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <FileDown className="h-4 w-4" />
                  Ekspor Laporan PDF
                </button>
              </div>
            </div>

            {/* Controlled Student Review Disclosure Bar */}
            {analytics && (
              <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 text-xs">
                  <BookOpenCheck className="mt-0.5 h-4 w-4 text-[#1D4ED8] shrink-0" />
                  <div>
                    <p className="font-semibold text-[#0F294D]">
                      Akses Pembahasan Jawaban di Portal Siswa:{' '}
                      <span
                        className={
                          analytics.exam.allowStudentReview ? 'text-[#15803D]' : 'text-slate-500'
                        }
                      >
                        {analytics.exam.allowStudentReview ? 'Terbuka' : 'Tertutup (Aman)'}
                      </span>
                    </p>
                    <p className="text-slate-500">
                      Buka setelah seluruh sesi selesai agar siswa dapat meninjau hasil dan kunci jawaban secara mandiri.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {userRole === 'admin' && (
                    <button
                      type="button"
                      disabled={savingLeaderboardToggle}
                      onClick={() => void handleToggleShowLeaderboard()}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                        analytics.exam.showLeaderboard
                          ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      {analytics.exam.showLeaderboard
                        ? 'Leaderboard: Publik'
                        : 'Leaderboard: Privat'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingReviewPolicy}
                    onClick={() =>
                      void handleToggleReviewPolicy(
                        Boolean(analytics.exam.allowStudentReview),
                        analytics.exam.showCorrectAnswers ?? true,
                        !(analytics.exam.showScoreToStudent !== false)
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      analytics.exam.showScoreToStudent !== false
                        ? 'border-emerald-200 bg-emerald-50 text-[#15803D] hover:bg-emerald-100'
                        : 'border-amber-200 bg-amber-50 text-[#92400E] hover:bg-amber-100'
                    }`}
                  >
                    {analytics.exam.showScoreToStudent !== false ? (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Nilai: Ditampilkan
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        Nilai: Disembunyikan
                      </>
                    )}
                  </button>
                  {analytics.exam.allowStudentReview && (
                    <button
                      type="button"
                      disabled={savingReviewPolicy}
                      onClick={() =>
                        void handleToggleReviewPolicy(
                          true,
                          !(analytics.exam.showCorrectAnswers !== false)
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {analytics.exam.showCorrectAnswers !== false
                        ? 'Sembunyikan Kunci'
                        : 'Tampilkan Kunci'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingReviewPolicy}
                    onClick={() =>
                      void handleToggleReviewPolicy(!Boolean(analytics.exam.allowStudentReview))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      analytics.exam.allowStudentReview
                        ? 'border border-red-200 bg-red-50 text-[#B91C1C] hover:bg-red-100'
                        : 'border border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-blue-100'
                    }`}
                  >
                    {analytics.exam.allowStudentReview ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        Tutup Pembahasan
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        Buka Pembahasan Siswa
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {loading || !analytics ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* 4-Column KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Peserta Mengumpulkan</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0F294D] tabular-nums">
                {analytics.submittedCount}
                <span className="text-sm font-normal text-slate-400">
                  {' '}
                  / {analytics.totalParticipants}
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-500">Terenkripsi E2EE SHA-256</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Rata-Rata Nilai Kelas</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1D4ED8] tabular-nums">
                {analytics.averageScore}
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                Min {analytics.lowestScore} · Maks {analytics.highestScore}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Ketuntasan KKM ({analytics.exam.kkm})
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
                {analytics.kkmPassRate}%
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {analytics.passedKkmCount} tuntas ·{' '}
                {analytics.submittedCount - analytics.passedKkmCount} remedial
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Rata-Rata Integritas AI</p>
              <p className="mt-2 font-mono text-2xl font-bold text-[#0F294D] tabular-nums">
                {analytics.averageIntegrityScore}
                <span className="text-sm font-normal text-slate-400">/100</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">Pantauan kamera & anti-cheat</p>
            </div>
          </div>

          {/* Analytics Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold text-slate-900">Distribusi Rentang Nilai Peserta</h3>
              <p className="text-xs text-slate-500">Sebaran nilai akhir siswa pada skala 0–100</p>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.scoreDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="range" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Jumlah Siswa" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold text-slate-900">Performa & Ketuntasan per Kelas</h3>
              <p className="text-xs text-slate-500">Perbandingan rata-rata nilai dan persentase tuntas KKM</p>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.classBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="className" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="average" name="Rata-rata Nilai" fill="#0F294D" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="passRate" name="Ketuntasan KKM (%)" fill="#15803D" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Sub-Tabs for Grades / Participation / Item Analysis */}
          <div className="grid grid-cols-1 sm:inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-full sm:w-fit">
            <button
              type="button"
              onClick={() => setSubTab('grades')}
              className={`rounded-md px-3.5 py-2.5 sm:py-2 text-xs font-semibold cursor-pointer ${
                subTab === 'grades'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Nilai & Koreksi Esai ({analytics.submissions.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('participation')}
              className={`rounded-md px-3.5 py-2.5 sm:py-2 text-xs font-semibold cursor-pointer ${
                subTab === 'participation'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mengerjakan vs Tidak ({analytics.submittedCount}/
              {analytics.participantStatuses?.length ?? analytics.totalParticipants})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('items')}
              className={`rounded-md px-3.5 py-2.5 sm:py-2 text-xs font-semibold cursor-pointer ${
                subTab === 'items'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Analisis Butir Soal ({analytics.itemAnalysis.length})
            </button>
          </div>

          {subTab === 'participation' ? (
            (() => {
              const allParticipants = analytics.participantStatuses || [];
              const doneList = allParticipants.filter((p) => p.status === 'submitted');
              const notDoneList = allParticipants.filter((p) => p.status !== 'submitted');
              const q = participationSearch.trim().toLowerCase();
              const filteredParticipants = allParticipants.filter((p) => {
                if (participationFilter === 'submitted' && p.status !== 'submitted') return false;
                if (participationFilter === 'not_submitted' && p.status === 'submitted') return false;
                if (!q) return true;
                return (
                  p.studentName.toLowerCase().includes(q) ||
                  p.studentNisn.toLowerCase().includes(q) ||
                  p.studentClass.toLowerCase().includes(q)
                );
              });
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">Total Peserta Terdaftar</p>
                      <p className="mt-1 font-mono text-2xl font-bold text-[#0F294D]">
                        {allParticipants.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                      <p className="text-xs font-medium text-[#15803D]">Sudah Mengerjakan</p>
                      <p className="mt-1 font-mono text-2xl font-bold text-[#15803D]">
                        {doneList.length}
                      </p>
                    </div>
                    <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
                      <p className="text-xs font-medium text-[#B91C1C]">Tidak / Belum Mengerjakan</p>
                      <p className="mt-1 font-mono text-2xl font-bold text-[#B91C1C]">
                        {notDoneList.length}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `Semua (${allParticipants.length})` },
                          { id: 'submitted', label: `Mengerjakan (${doneList.length})` },
                          { id: 'not_submitted', label: `Tidak Mengerjakan (${notDoneList.length})` },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setParticipationFilter(f.id)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            participationFilter === f.id
                              ? 'bg-[#0F294D] text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={participationSearch}
                      onChange={(e) => setParticipationSearch(e.target.value)}
                      placeholder="Cari nama, NISN, atau kelas..."
                      className="w-full sm:w-64 rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3">No</th>
                          <th className="px-4 py-3">Peserta & NISN</th>
                          <th className="px-4 py-3">Kelas / Ruang</th>
                          <th className="px-4 py-3">Status Pengerjaan</th>
                          <th className="px-4 py-3 text-right">Nilai Akhir</th>
                          <th className="px-4 py-3">Waktu Kumpul</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredParticipants.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                              Tidak ada peserta yang sesuai filter.
                            </td>
                          </tr>
                        ) : (
                          filteredParticipants.map((p, idx) => (
                            <tr key={p.studentId} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 font-mono text-slate-500">{idx + 1}</td>
                              <td className="px-4 py-3">
                                <p className="font-semibold text-slate-900">{p.studentName}</p>
                                <p className="font-mono text-[11px] text-slate-500">
                                  {p.studentNisn}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-slate-700">
                                {p.studentClass}
                                {p.studentRoom ? ` · ${p.studentRoom}` : ''}
                              </td>
                              <td className="px-4 py-3">
                                {p.status === 'submitted' ? (
                                  <span className="inline-flex rounded-md bg-emerald-50 px-2 py-0.5 font-semibold text-[#15803D]">
                                    Sudah Mengerjakan
                                  </span>
                                ) : p.status === 'in_progress' ? (
                                  <span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-[#B45309]">
                                    Sedang Mengerjakan
                                  </span>
                                ) : (
                                  <span className="inline-flex rounded-md bg-red-50 px-2 py-0.5 font-semibold text-[#B91C1C]">
                                    Tidak Mengerjakan
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-bold text-[#0F294D]">
                                {p.finalScore !== null ? p.finalScore : '—'}
                              </td>
                              <td className="px-4 py-3 text-slate-500">
                                {p.submittedAt
                                  ? new Date(p.submittedAt).toLocaleString('id-ID')
                                  : '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()
          ) : subTab === 'grades' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Peserta & NISN</th>
                    <th className="px-4 py-3">Kelas</th>
                    <th className="px-4 py-3 text-right">Objektif</th>
                    <th className="px-4 py-3 text-right">Esai</th>
                    <th className="px-4 py-3 text-right">Nilai Akhir</th>
                    <th className="px-4 py-3">Status KKM</th>
                    <th className="px-4 py-3">Transmisi</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.submissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{sub.studentName}</p>
                        <p className="font-mono text-xs text-slate-500">{sub.studentNisn}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{sub.studentClass}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {sub.objectiveScore}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {sub.essayGraded ? (
                          sub.essayScore
                        ) : (
                          <span className="text-[#B45309] font-sans text-xs font-semibold">
                            Perlu Koreksi
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#0F294D] tabular-nums">
                        {sub.percentage}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {!sub.essayGraded ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#B45309]">
                            <Clock className="h-3.5 w-3.5" />
                            Menunggu Esai
                          </span>
                        ) : sub.passedKkm ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Tuntas
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#B91C1C]">
                            <AlertCircle className="h-3.5 w-3.5" />
                            Remedial
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 text-[#15803D]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          E2EE
                        </span>
                        {sub.syncedFromOffline && (
                          <span className="text-slate-400"> · Offline Sync</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReviewSubmissionId(sub.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Detail Jawaban
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditScore(sub)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit Nilai
                          </button>
                          {essayQuestions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => openEssayGrading(sub)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              {sub.essayGraded ? 'Tinjau Esai' : 'Koreksi Esai'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">No</th>
                    <th className="px-4 py-3">Topik & Cuplikan Soal</th>
                    <th className="px-4 py-3">Tipe</th>
                    <th className="px-4 py-3 text-right">Benar (%)</th>
                    <th className="px-4 py-3 text-right">Indeks P</th>
                    <th className="px-4 py-3">Kesukaran</th>
                    <th className="px-4 py-3 text-right">Daya Pembeda (D)</th>
                    <th className="px-4 py-3">Rekomendasi</th>
                    <th className="px-4 py-3">Antisipasi Soal Netral</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.itemAnalysis.map((row) => (
                    <tr key={row.questionId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-[#0F294D]">
                        {row.orderIndex}
                      </td>
                      <td className="px-4 py-3 max-w-md">
                        <p className="font-semibold text-slate-900">{row.topic}</p>
                        <p className="text-xs text-slate-500 truncate">{row.promptPreview}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{row.type}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.correctRate}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.difficultyIndex.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-700">
                        {row.difficultyLabel}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {row.discriminationIndex.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span
                          className={
                            row.qualityLabel === 'Baik'
                              ? 'text-[#15803D]'
                              : row.qualityLabel === 'Evaluasi'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                          }
                        >
                          {row.qualityLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <select
                          value={row.neutralMode || 'normal'}
                          disabled={updatingNeutralId === row.questionId}
                          onChange={(e) =>
                            void handleChangeNeutralMode(
                              row.questionId,
                              e.target.value as 'normal' | 'bonus_all' | 'excluded'
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                            row.neutralMode === 'bonus_all'
                              ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                              : row.neutralMode === 'excluded'
                                ? 'border-amber-200 bg-amber-50 text-[#92400E]'
                                : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <option value="normal">Normal</option>
                          <option value="bonus_all">Netral: Bonus Semua</option>
                          <option value="excluded">Netral: Abaikan Soal</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Essay Grading Modal with AI Rubric Suggestion & Auto-Notification */}
      {gradingSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div>
              <p className="text-xs font-medium text-[#1D4ED8]">
                Koreksi Esai & Publikasi Nilai Otomatis
              </p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">
                {gradingSub.studentName} · {gradingSub.studentClass}
              </h3>
            </div>

            {essayQuestions.map((q) => (
              <div key={q.id} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-900">
                    Soal #{q.orderIndex}: {q.prompt}
                  </p>
                  <span className="font-mono text-xs font-semibold text-slate-500 shrink-0">
                    Maks {q.points}
                  </span>
                </div>
                {q.rubric && (
                  <p className="text-xs text-slate-600">
                    <strong>Rubrik:</strong> {q.rubric}
                  </p>
                )}
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
                  <p className="text-xs font-semibold text-slate-500 mb-1">Jawaban Siswa:</p>
                  {String(gradingSub.answers[q.id] || '(Siswa tidak mengisi jawaban esai)')}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-slate-700">Skor Esai:</label>
                    <input
                      type="number"
                      min={0}
                      max={q.points}
                      step={0.5}
                      value={essayScores[q.id] ?? 0}
                      onChange={(e) =>
                        setEssayScores((prev) => ({ ...prev, [q.id]: Number(e.target.value) }))
                      }
                      className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-bold text-[#0F294D]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={aiAssistingId === q.id}
                    onClick={() => void handleAiSuggestEssay(q)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {aiAssistingId === q.id ? 'Menganalisis...' : 'Rekomendasi Skor AI'}
                  </button>
                </div>
              </div>
            ))}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Umpan Balik Guru (terkirim dalam notifikasi siswa)
              </label>
              <textarea
                rows={2}
                value={teacherFeedback}
                onChange={(e) => setTeacherFeedback(e.target.value)}
                placeholder="Catatan singkat untuk perkembangan belajar siswa..."
                className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setGradingSub(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEssayGrade()}
                disabled={savingGrade}
                className="rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
              >
                {savingGrade ? 'Menyimpan...' : 'Simpan Nilai & Kirim Notifikasi Siswa'}
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
      {reviewSubmissionId && (
        <StudentReviewModal
          submissionId={reviewSubmissionId}
          onClose={() => setReviewSubmissionId(null)}
        />
      )}

      {editingScoreSub && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSaveScoreEdit}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F294D]">
                Edit Nilai Akhir Siswa
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {editingScoreSub.studentName} ({editingScoreSub.studentClass})
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Nilai Akhir (0–100)
              </label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={100}
                required
                value={editPercentage}
                onChange={(e) => setEditPercentage(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Catatan Guru (Opsional)
              </label>
              <textarea
                rows={3}
                value={editFeedback}
                onChange={(e) => setEditFeedback(e.target.value)}
                placeholder="Tambahkan catatan penyesuaian nilai jika perlu..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingScoreSub(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingScoreEdit}
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                {savingScoreEdit ? 'Menyimpan...' : 'Simpan Nilai'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Leaderboard Tryout Modal */}
      {leaderboardOpen && analytics && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-gradient-to-r from-amber-50 to-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <Trophy className="h-5 w-5 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[#0F294D] truncate">
                    Leaderboard Tryout · {analytics.exam.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {analytics.exam.subject} · {analytics.exam.gradeLevel} · Visibilitas siswa:{' '}
                    <span className="font-semibold text-[#0F294D]">
                      {analytics.exam.showLeaderboard ? 'Ditampilkan' : 'Disembunyikan'}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {userRole === 'admin' && (
                  <button
                    type="button"
                    disabled={savingLeaderboardToggle}
                    onClick={() => void handleToggleShowLeaderboard()}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                      analytics.exam.showLeaderboard
                        ? 'border-amber-300 bg-amber-100 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {analytics.exam.showLeaderboard ? 'Sembunyikan dari Siswa' : 'Tampilkan ke Siswa'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLeaderboardOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {leaderboardLoading ? (
                <p className="py-8 text-center text-sm text-slate-500">Memuat peringkat...</p>
              ) : leaderboardEntries.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Belum ada peserta yang mengumpulkan ujian ini.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 w-14 text-center">Peringkat</th>
                        <th className="px-3 py-2.5">Nama Peserta</th>
                        <th className="px-3 py-2.5">Kelas / Asal</th>
                        <th className="px-3 py-2.5 text-right">Nilai</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboardEntries.map((entry) => (
                        <tr key={entry.studentId} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 text-center font-mono font-bold">
                            {entry.rank <= 3 ? (
                              <span
                                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                                  entry.rank === 1
                                    ? 'bg-amber-100 text-amber-800'
                                    : entry.rank === 2
                                      ? 'bg-slate-200 text-slate-800'
                                      : 'bg-orange-100 text-orange-800'
                                }`}
                              >
                                #{entry.rank}
                              </span>
                            ) : (
                              `#${entry.rank}`
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {entry.studentName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {entry.studentClass}
                            {entry.studentRoom ? ` · ${entry.studentRoom}` : ''}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-[#0F294D]">
                            {entry.finalScore}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded px-2 py-0.5 font-semibold ${
                                entry.passedKkm
                                  ? 'bg-emerald-50 text-[#15803D]'
                                  : 'bg-red-50 text-[#B91C1C]'
                              }`}
                            >
                              {entry.passedKkm ? 'Tuntas' : 'Di bawah KKM'}
                            </span>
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
