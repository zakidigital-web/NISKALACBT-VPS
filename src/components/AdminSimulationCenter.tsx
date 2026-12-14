import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Laptop,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserX,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { Exam, QuestionBank } from '../types/cbt';

interface SimulationItem extends Exam {
  completedCount: number;
  inProgressCount: number;
}

interface SimulationReport {
  exam: Exam;
  summary: {
    totalTargetStudents: number;
    completedCount: number;
    inProgressCount: number;
    notStartedCount: number;
    completionRate: number;
  };
  classSummary: Array<{
    className: string;
    totalStudents: number;
    completedCount: number;
    inProgressCount: number;
    notStartedCount: number;
    completionRate: number;
  }>;
  completedStudents: Array<{
    id: string;
    username: string;
    name: string;
    className: string;
    room: string;
    browserInfo: string;
    answeredCount: number;
    integrityScore: number;
    syncStatus: string;
    submittedAt: string;
    percentage: number;
  }>;
  inProgressStudents: Array<{
    id: string;
    username: string;
    name: string;
    className: string;
    room: string;
    browserInfo: string;
    status: string;
    answeredCount: number;
    startedAt: string;
  }>;
  notStartedStudents: Array<{
    id: string;
    username: string;
    name: string;
    className: string;
    room: string;
  }>;
}

interface AdminSimulationCenterProps {
  userRole: 'admin' | 'teacher';
  onSimulationsChanged?: () => void;
}

export const AdminSimulationCenter: React.FC<AdminSimulationCenterProps> = ({
  userRole,
  onSimulationsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'schedule' | 'report'>('schedule');
  const [simulations, setSimulations] = useState<SimulationItem[]>([]);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Schedule form state
  const [title, setTitle] = useState('Simulasi & Uji Perangkat CBT');
  const [gradeLevel, setGradeLevel] = useState('Semua Jenjang');
  const [targetClasses, setTargetClasses] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [questionCount, setQuestionCount] = useState(3);
  const [sourceBankId, setSourceBankId] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [requireToken, setRequireToken] = useState(false);
  const [proctoringEnabled, setProctoringEnabled] = useState(false);
  const [creating, setCreating] = useState(false);

  // Report state
  const [selectedSimId, setSelectedSimId] = useState('');
  const [report, setReport] = useState<SimulationReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [classFilter, setClassFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadData = async (preferSimId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [simRes, bankRes] = await Promise.all([
        apiFetch<{ simulations: SimulationItem[] }>('/api/admin/simulations'),
        apiFetch<{ banks: QuestionBank[] }>('/api/question-banks'),
      ]);
      setSimulations(simRes.simulations);
      setBanks(bankRes.banks.filter((b) => !b.archived && b.questionCount > 0));

      const targetId = preferSimId || selectedSimId || simRes.simulations[0]?.id || '';
      setSelectedSimId(targetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data simulasi.');
    } finally {
      setLoading(false);
    }
  };

  const loadReport = async (simId: string) => {
    if (!simId) {
      setReport(null);
      return;
    }
    setLoadingReport(true);
    try {
      const data = await apiFetch<SimulationReport>(`/api/admin/simulations/${simId}/report`);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan simulasi.');
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (activeTab === 'report' && selectedSimId) {
      void loadReport(selectedSimId);
    }
  }, [activeTab, selectedSimId]);

  const handleCreateSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Judul simulasi wajib diisi.');
      return;
    }
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ simulation: SimulationItem }>('/api/admin/simulations', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          gradeLevel,
          targetClasses: targetClasses.trim(),
          durationMinutes,
          questionCount,
          sourceBankId: sourceBankId || undefined,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString(),
          requireToken,
          proctoringEnabled,
          status: 'active',
        }),
      });
      setFeedback(
        `Simulasi "${res.simulation.title}" (${questionCount} soal) berhasil dijadwalkan & diaktifkan.`
      );
      await loadData(res.simulation.id);
      onSimulationsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjadwalkan simulasi.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async (sim: SimulationItem) => {
    const nextStatus = sim.status === 'active' ? 'closed' : 'active';
    try {
      await apiFetch(`/api/exams/${sim.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadData(sim.id);
      onSimulationsChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status simulasi.');
    }
  };

  const handleExportNotStartedCsv = () => {
    if (!report) return;
    const rows = [
      ['No', 'NISN / Username', 'Nama Siswa', 'Kelas', 'Ruang', 'Status Simulasi'],
      ...report.notStartedStudents.map((s, idx) => [
        String(idx + 1),
        s.username,
        s.name,
        s.className,
        s.room,
        'Belum Melakukan Simulasi',
      ]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `belum-simulasi-${report.exam.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredNotStarted = (report?.notStartedStudents || []).filter((s) => {
    if (classFilter !== 'all' && s.className !== classFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const availableClasses = Array.from(
    new Set((report?.classSummary || []).map((c) => c.className))
  ).sort();

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-[#0F294D]">
            Simulasi Ujian & Uji Kesiapan Perangkat
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600">
            Jadwalkan simulasi soal sesungguhnya (1–5 soal) untuk menguji perangkat siswa, status aktif akun, dan pantau siapa saja yang belum mengikuti uji coba.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'schedule'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Jadwal Simulasi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'report'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            Laporan & Belum Simulasi
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {activeTab === 'schedule' && (
        <div className="space-y-6">
          {userRole === 'admin' && (
            <form
              onSubmit={handleCreateSimulation}
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Sparkles className="h-4.5 w-4.5 text-[#1D4ED8]" />
                <h2 className="font-display text-base font-bold text-[#0F294D]">
                  Buat & Jadwalkan Simulasi Baru (1–5 Soal)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Judul Simulasi
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Simulasi & Uji Perangkat CBT"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Target Jenjang
                  </label>
                  <select
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="Semua Jenjang">Semua Jenjang (VII, VIII, IX)</option>
                    <option value="Kelas VII">Kelas VII</option>
                    <option value="Kelas VIII">Kelas VIII</option>
                    <option value="Kelas IX">Kelas IX</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Filter Kelas Spesifik (Opsional)
                  </label>
                  <input
                    type="text"
                    value={targetClasses}
                    onChange={(e) => setTargetClasses(e.target.value)}
                    placeholder="Kosong = semua kelas; contoh: IX-A, IX-B"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Sumber Soal Simulasi
                  </label>
                  <select
                    value={sourceBankId}
                    onChange={(e) => setSourceBankId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">Otomatis 1–5 Soal Contoh CBT (PG, PGK, BS, Jodohkan, Esai)</option>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        Ambil dari Bank: {b.title} ({b.questionCount} soal)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Jumlah Soal
                    </label>
                    <select
                      value={questionCount}
                      onChange={(e) => setQuestionCount(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n} soal
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Durasi (Menit)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value) || 15)}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Jadwal Mulai
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireToken}
                      onChange={(e) => setRequireToken(e.target.checked)}
                    />
                    Wajibkan Token saat Siswa Mulai
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={proctoringEnabled}
                      onChange={(e) => setProctoringEnabled(e.target.checked)}
                    />
                    Uji Kamera / Proctoring Perangkat
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  {creating ? 'Menjadwalkan...' : 'Jadwalkan & Aktifkan Simulasi'}
                </button>
              </div>
            </form>
          )}

          {/* Scheduled Simulations List */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0F294D]">
                Daftar Simulasi Terjadwal ({simulations.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
            </div>

            {simulations.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                Belum ada simulasi terjadwal. Gunakan formulir di atas untuk membuat jadwal simulasi pertama.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {simulations.map((sim) => (
                  <div
                    key={sim.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            sim.status === 'active'
                              ? 'bg-emerald-50 text-[#15803D]'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {sim.status === 'active' ? 'Aktif' : 'Ditutup'}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">{sim.title}</h3>
                      </div>
                      <p className="text-xs text-slate-600">
                        Target: <strong className="text-slate-800">{sim.gradeLevel}</strong>
                        {sim.targetClasses ? ` (${sim.targetClasses})` : ''} ·{' '}
                        <span className="font-mono">{sim.questionCount || 0} soal</span> ·{' '}
                        <span className="font-mono">{sim.durationMinutes} mnt</span> · Token:{' '}
                        <code className="font-mono font-bold text-[#1D4ED8]">{sim.token}</code>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Selesai: <strong className="text-[#15803D]">{sim.completedCount}</strong> siswa ·
                        Sedang mengerjakan:{' '}
                        <strong className="text-[#B45309]">{sim.inProgressCount}</strong> siswa
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSimId(sim.id);
                          setActiveTab('report');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer"
                      >
                        <ClipboardList className="h-3.5 w-3.5" />
                        Laporan & Belum Uji
                      </button>
                      {userRole === 'admin' && (
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(sim)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {sim.status === 'active' ? 'Tutup' : 'Aktifkan'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'report' && (
        <div className="space-y-6">
          {/* Selector */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1">
              <label className="text-xs font-semibold text-slate-700 shrink-0">
                Pilih Simulasi:
              </label>
              <select
                value={selectedSimId}
                onChange={(e) => setSelectedSimId(e.target.value)}
                className="flex-1 max-w-md rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium"
              >
                {simulations.length === 0 ? (
                  <option value="">Belum ada simulasi</option>
                ) : (
                  simulations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.gradeLevel})
                    </option>
                  ))
                )}
              </select>
            </div>

            {selectedSimId && (
              <button
                type="button"
                onClick={() => void loadReport(selectedSimId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`} />
                Perbarui Laporan
              </button>
            )}
          </div>

          {report && (
            <>
              {/* KPI Summary */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Total Target Siswa</span>
                    <Users className="h-4 w-4 text-slate-400" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#0F294D]">
                    {report.summary.totalTargetStudents}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <div className="flex items-center justify-between text-xs text-[#15803D]">
                    <span>Sudah Selesai Simulasi</span>
                    <CheckCircle2 className="h-4 w-4" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#15803D]">
                    {report.summary.completedCount}{' '}
                    <span className="text-xs font-normal">({report.summary.completionRate}%)</span>
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                  <div className="flex items-center justify-between text-xs text-[#B45309]">
                    <span>Sedang Mengerjakan</span>
                    <Laptop className="h-4 w-4" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#B45309]">
                    {report.summary.inProgressCount}
                  </p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
                  <div className="flex items-center justify-between text-xs text-[#B91C1C]">
                    <span>Belum Melakukan Simulasi</span>
                    <UserX className="h-4 w-4" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#B91C1C]">
                    {report.summary.notStartedCount}
                  </p>
                </div>
              </div>

              {/* Class Breakdown */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#0F294D]">
                  Rekapitulasi Simulasi Per Kelas
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 uppercase text-[11px]">
                      <tr>
                        <th className="px-3 py-2.5">Kelas</th>
                        <th className="px-3 py-2.5 text-right">Total Siswa</th>
                        <th className="px-3 py-2.5 text-right">Sudah Selesai</th>
                        <th className="px-3 py-2.5 text-right">Sedang Uji</th>
                        <th className="px-3 py-2.5 text-right">Belum Simulasi</th>
                        <th className="px-3 py-2.5 text-right">Kesiapan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.classSummary.map((c) => (
                        <tr key={c.className} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {c.className}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">{c.totalStudents}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-[#15803D] font-semibold">
                            {c.completedCount}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-[#B45309]">
                            {c.inProgressCount}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-[#B91C1C] font-semibold">
                            {c.notStartedCount}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold">
                            {c.completionRate}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Students Who Have NOT Done Simulation */}
              <div className="rounded-xl border border-red-200 bg-white p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#B91C1C]">
                      Daftar Siswa Belum Melakukan Simulasi ({filteredNotStarted.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Siswa berikut belum login atau belum memulai uji coba perangkat pada simulasi ini.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama / NISN..."
                        className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs"
                      />
                    </div>
                    <select
                      value={classFilter}
                      onChange={(e) => setClassFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    >
                      <option value="all">Semua Kelas</option>
                      {availableClasses.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleExportNotStartedCsv}
                      disabled={report.notStartedStudents.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh CSV
                    </button>
                  </div>
                </div>

                {filteredNotStarted.length === 0 ? (
                  <p className="text-xs text-[#15803D] font-medium py-4 text-center">
                    Seluruh siswa pada filter ini sudah mengikuti simulasi!
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-red-50/70 text-[#B91C1C] uppercase text-[11px] sticky top-0">
                        <tr>
                          <th className="px-3 py-2">No</th>
                          <th className="px-3 py-2">NISN / Akun</th>
                          <th className="px-3 py-2">Nama Siswa</th>
                          <th className="px-3 py-2">Kelas</th>
                          <th className="px-3 py-2">Ruang</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredNotStarted.map((s, idx) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2 font-mono text-slate-700">{s.username}</td>
                            <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                            <td className="px-3 py-2 font-semibold text-[#0F294D]">{s.className}</td>
                            <td className="px-3 py-2 text-slate-600">{s.room}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Active / Completed Devices Report */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#0F294D]">
                  Laporan Perangkat & Akun Aktif ({report.completedStudents.length + report.inProgressStudents.length})
                </h3>
                {report.completedStudents.length === 0 && report.inProgressStudents.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Belum ada siswa yang masuk ke simulasi ini.
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Nama Siswa</th>
                          <th className="px-3 py-2">Kelas</th>
                          <th className="px-3 py-2">Perangkat / Browser</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2 text-right">Terjawab</th>
                          <th className="px-3 py-2 text-right">Skor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.inProgressStudents.map((s) => (
                          <tr key={s.id} className="bg-amber-50/30">
                            <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                            <td className="px-3 py-2">{s.className}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                              {s.browserInfo}
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#B45309]">Sedang Uji</td>
                            <td className="px-3 py-2 text-right font-mono">{s.answeredCount}</td>
                            <td className="px-3 py-2 text-right font-mono text-slate-400">-</td>
                          </tr>
                        ))}
                        {report.completedStudents.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                            <td className="px-3 py-2">{s.className}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                              {s.browserInfo}
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#15803D]">
                              Selesai ({s.syncStatus})
                            </td>
                            <td className="px-3 py-2 text-right font-mono">{s.answeredCount}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#0F294D]">
                              {s.percentage}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
