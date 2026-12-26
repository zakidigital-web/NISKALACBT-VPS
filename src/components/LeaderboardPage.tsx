import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Medal,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { getBrandingBackgroundStyle } from '../lib/brandingDefaults';
import type { Exam, LeaderboardEntry, SchoolBranding, UserRole } from '../types/cbt';

interface PublicLeaderboardExam {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  kkm: number;
  status: string;
}

interface PublicLeaderboardResponse {
  enabled: boolean;
  exams: PublicLeaderboardExam[];
  selectedExamId: string | null;
  exam: {
    id: string;
    title: string;
    subject: string;
    gradeLevel: string;
    kkm: number;
  } | null;
  entries: LeaderboardEntry[];
}

interface LeaderboardPageProps {
  mode: 'dashboard' | 'public';
  branding: SchoolBranding;
  userRole?: UserRole;
  exams?: Exam[];
  onBrandingUpdated?: (next: SchoolBranding) => void;
  onExamsChanged?: () => void;
  onExitPublic?: () => void;
}

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({
  mode,
  branding,
  userRole,
  exams = [],
  onBrandingUpdated,
  onExamsChanged,
  onExitPublic,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [publicEnabled, setPublicEnabled] = useState<boolean>(
    branding.leaderboardPageEnabled !== false
  );
  const [publicExams, setPublicExams] = useState<PublicLeaderboardExam[]>([]);
  const [activeExamMeta, setActiveExamMeta] = useState<{
    id: string;
    title: string;
    subject: string;
    gradeLevel: string;
    showLeaderboard?: boolean;
  } | null>(null);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [togglingGlobal, setTogglingGlobal] = useState<boolean>(false);
  const [togglingExam, setTogglingExam] = useState<boolean>(false);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const availableDashboardExams = useMemo(
    () => exams.filter((e) => !e.archived),
    [exams]
  );

  // Sync default selected exam in dashboard mode
  useEffect(() => {
    if (mode !== 'dashboard') return;
    if (selectedExamId && availableDashboardExams.some((e) => e.id === selectedExamId)) {
      return;
    }
    const tryoutFirst =
      availableDashboardExams.find(
        (e) => e.gradeLevel === 'Tryout SD' || e.showLeaderboard
      ) || availableDashboardExams[0];
    if (tryoutFirst) {
      setSelectedExamId(tryoutFirst.id);
    }
  }, [mode, availableDashboardExams, selectedExamId]);

  useEffect(() => {
    setPublicEnabled(branding.leaderboardPageEnabled !== false);
  }, [branding.leaderboardPageEnabled]);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (mode === 'public') {
        const query = selectedExamId ? `?examId=${encodeURIComponent(selectedExamId)}` : '';
        const res = await apiFetch<PublicLeaderboardResponse>(`/api/leaderboard/public${query}`);
        setPublicEnabled(res.enabled);
        setPublicExams(res.exams || []);
        setEntries(res.entries || []);
        if (res.exam) {
          setActiveExamMeta(res.exam);
          if (!selectedExamId && res.selectedExamId) {
            setSelectedExamId(res.selectedExamId);
          }
        } else {
          setActiveExamMeta(null);
        }
      } else {
        if (!selectedExamId) {
          setEntries([]);
          setActiveExamMeta(null);
          setLoading(false);
          return;
        }
        const res = await apiFetch<{
          examId: string;
          examTitle: string;
          examSubject: string;
          gradeLevel: string;
          showLeaderboard: boolean;
          entries: LeaderboardEntry[];
        }>(`/api/exams/${selectedExamId}/leaderboard`);
        setActiveExamMeta({
          id: res.examId,
          title: res.examTitle,
          subject: res.examSubject,
          gradeLevel: res.gradeLevel,
          showLeaderboard: res.showLeaderboard,
        });
        setEntries(res.entries || []);
      }
      setLastUpdated(new Date().toLocaleTimeString('id-ID'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [mode, selectedExamId]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadLeaderboard();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadLeaderboard]);

  const handleToggleGlobalPage = async () => {
    if (userRole !== 'admin') return;
    setTogglingGlobal(true);
    setErrorMsg(null);
    try {
      const nextEnabled = !publicEnabled;
      const res = await apiFetch<{ branding: SchoolBranding }>('/api/admin/leaderboard-page', {
        method: 'POST',
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      setPublicEnabled(res.branding.leaderboardPageEnabled !== false);
      onBrandingUpdated?.(res.branding);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mengubah status halaman leaderboard.'
      );
    } finally {
      setTogglingGlobal(false);
    }
  };

  const handleToggleExamVisibility = async () => {
    if (!activeExamMeta) return;
    setTogglingExam(true);
    setErrorMsg(null);
    try {
      const nextVal = !Boolean(activeExamMeta.showLeaderboard);
      await apiFetch<{ exam: Exam }>(`/api/exams/${activeExamMeta.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ showLeaderboard: nextVal }),
      });
      setActiveExamMeta((prev) => (prev ? { ...prev, showLeaderboard: nextVal } : prev));
      onExamsChanged?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memperbarui visibilitas ujian di leaderboard.'
      );
    } finally {
      setTogglingExam(false);
    }
  };

  const publicUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/leaderboard` : '/leaderboard';

  const handleCopyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(publicUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.studentName.toLowerCase().includes(q) ||
        e.studentClass.toLowerCase().includes(q) ||
        (e.studentRoom || '').toLowerCase().includes(q)
    );
  }, [entries, searchQuery]);

  const topThree = entries.slice(0, 3);

  // Public disabled state
  if (mode === 'public' && (!publicEnabled || branding.leaderboardPageEnabled === false) && !loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-4"
        style={getBrandingBackgroundStyle(branding)}
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="text-lg font-bold text-[#0F294D]">
            Halaman Leaderboard Dinonaktifkan
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Panitia / Admin saat ini menonaktifkan tampilan halaman Leaderboard Tryout publik.
            Silakan hubungi panitia atau kembali ke halaman utama CBT.
          </p>
          <button
            type="button"
            onClick={() => {
              if (onExitPublic) onExitPublic();
              else window.location.href = '/';
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Halaman Login
          </button>
        </div>
      </div>
    );
  }

  const content = (
    <div className="space-y-5">
      {/* Header & Admin Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Trophy className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0F294D]">
                Papan Peringkat (Leaderboard) · {branding.schoolName}
              </h1>
              <p className="text-xs text-slate-500">
                Papan peringkat langsung peserta ujian &amp; tryout · Diperbarui {lastUpdated || '-'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'public' && (
              <button
                type="button"
                onClick={() => {
                  if (onExitPublic) onExitPublic();
                  else window.location.href = '/';
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Portal CBT
              </button>
            )}

            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                autoRefresh
                  ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${autoRefresh ? 'animate-spin' : ''}`} />
              Auto-Refresh 10d: {autoRefresh ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => void loadLeaderboard()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Muat Ulang
            </button>

            {mode === 'dashboard' && (
              <>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {copiedUrl ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedUrl ? 'Link Disalin' : 'Salin Link Publik'}
                </button>
                <a
                  href="/leaderboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Buka Layar Penuh
                </a>
              </>
            )}
          </div>
        </div>

        {/* Admin On/Off Control Bar (Dashboard Mode) */}
        {mode === 'dashboard' && (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[#0F294D]">
                Status Halaman Leaderboard Publik (<code className="font-mono">/leaderboard</code>):{' '}
                <span className={publicEnabled ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                  {publicEnabled ? 'AKTIF (Dapat Diakses)' : 'NONAKTIF (Ditutup Admin)'}
                </span>
              </p>
              <p className="text-slate-500">
                Hanya ujian yang diaktifkan opsi leaderboard-nya yang muncul di halaman publik.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {userRole === 'admin' && activeExamMeta && (
                <button
                  type="button"
                  disabled={togglingExam}
                  onClick={() => void handleToggleExamVisibility()}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    activeExamMeta.showLeaderboard
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {activeExamMeta.showLeaderboard ? (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Ujian Ini: Tampil Umum
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      Ujian Ini: Nonaktif
                    </>
                  )}
                </button>
              )}
              {userRole === 'admin' && (
                <button
                  type="button"
                  disabled={togglingGlobal}
                  onClick={() => void handleToggleGlobalPage()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                    publicEnabled
                      ? 'bg-[#B91C1C] hover:bg-red-800'
                      : 'bg-[#15803D] hover:bg-emerald-800'
                  }`}
                >
                  {publicEnabled ? 'Nonaktifkan Halaman' : 'Aktifkan Halaman'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Exam Selector & Search */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-7">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Pilih Paket Ujian / Tryout
            </label>
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
            >
              {mode === 'dashboard' ? (
                availableDashboardExams.length === 0 ? (
                  <option value="">Belum ada ujian aktif</option>
                ) : (
                  availableDashboardExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      [{ex.gradeLevel}] {ex.title} — {ex.subject}
                      {ex.showLeaderboard ? ' (Publik)' : ' (Privat)'}
                    </option>
                  ))
                )
              ) : publicExams.length === 0 ? (
                <option value="">Belum ada Tryout yang dibuka leaderboard-nya</option>
              ) : (
                publicExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    [{ex.gradeLevel}] {ex.title} — {ex.subject}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Cari Peserta / Kelas / Asal Sekolah
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama atau kelas..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      {/* Top 3 Podium Cards */}
      {topThree.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {topThree.map((entry) => {
            const badgeStyle =
              entry.rank === 1
                ? 'border-amber-300 bg-gradient-to-br from-amber-50 to-white'
                : entry.rank === 2
                  ? 'border-slate-300 bg-gradient-to-br from-slate-50 to-white'
                  : 'border-orange-200 bg-gradient-to-br from-orange-50 to-white';
            const medalColor =
              entry.rank === 1
                ? 'text-amber-600'
                : entry.rank === 2
                  ? 'text-slate-600'
                  : 'text-orange-600';
            return (
              <div
                key={entry.studentId}
                className={`rounded-2xl border p-4 shadow-xs flex items-center justify-between gap-3 ${badgeStyle}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-slate-200">
                    <Medal className={`h-5 w-5 ${medalColor}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Peringkat #{entry.rank}
                    </p>
                    <p className="text-sm font-bold text-[#0F294D] truncate">
                      {entry.studentName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {entry.studentClass}
                      {entry.studentRoom ? ` · ${entry.studentRoom}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-2xl font-extrabold text-[#0F294D] tabular-nums">
                    {entry.finalScore}
                  </p>
                  <p className="text-[10px] font-semibold text-slate-500">Nilai Akhir</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Leaderboard Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        {loading && entries.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">Memuat peringkat leaderboard...</p>
        ) : filteredEntries.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            {entries.length === 0
              ? 'Belum ada peserta yang mengumpulkan ujian ini.'
              : 'Tidak ada peserta yang cocok dengan kata kunci pencarian.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#F8FAFC] font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3 w-20 text-center">Peringkat</th>
                  <th className="px-4 py-3">Nama Peserta</th>
                  <th className="px-4 py-3">Kelas / Asal</th>
                  <th className="px-4 py-3 text-right">Nilai</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => (
                  <tr key={entry.studentId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-center font-mono font-bold text-[#0F294D]">
                      #{entry.rank}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{entry.studentName}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {entry.studentClass}
                      {entry.studentRoom ? ` · ${entry.studentRoom}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-bold text-[#0F294D] tabular-nums">
                      {entry.finalScore}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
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
  );

  if (mode === 'public') {
    return (
      <div className="min-h-screen p-4 sm:p-6 lg:p-8" style={getBrandingBackgroundStyle(branding)}>
        <div className="mx-auto max-w-[1200px]">{content}</div>
      </div>
    );
  }

  return content;
};

export default LeaderboardPage;
