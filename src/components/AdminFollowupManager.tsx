import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Clock,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type {
  Exam,
  FollowupCandidate,
  RemedialPolicy,
} from '../types/cbt';

interface AdminFollowupManagerProps {
  exams: Exam[];
  initialExamId?: string;
  onFollowupAssigned?: () => void;
}

interface FollowupResponse {
  exam: Exam;
  summary: {
    totalEligible: number;
    passedCount: number;
    susulanCount: number;
    remedialCount: number;
    assignedActiveCount: number;
  };
  candidates: FollowupCandidate[];
}

export const AdminFollowupManager: React.FC<AdminFollowupManagerProps> = ({
  exams,
  initialExamId,
  onFollowupAssigned,
}) => {
  const nonArchivedExams = useMemo(() => exams.filter((e) => !e.archived), [exams]);
  const [selectedExamId, setSelectedExamId] = useState<string>(
    initialExamId || nonArchivedExams[0]?.id || ''
  );
  const [data, setData] = useState<FollowupResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Filters
  const [categoryTab, setCategoryTab] = useState<'all' | 'susulan' | 'remedial'>('all');
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Selection & Assignment config
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [attemptType, setAttemptType] = useState<'susulan' | 'remedial'>('remedial');
  const [remedialPolicy, setRemedialPolicy] = useState<RemedialPolicy>('best_score');
  const [extraMinutes, setExtraMinutes] = useState<number>(0);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!selectedExamId && nonArchivedExams.length > 0) {
      setSelectedExamId(nonArchivedExams[0].id);
    }
  }, [nonArchivedExams, selectedExamId]);

  const loadCandidates = async (examId: string) => {
    if (!examId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<FollowupResponse>(`/api/exams/${examId}/followup-candidates`);
      setData(res);
      setSelectedIds([]);
      setRoomFilter('all');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar susulan & remedial.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedExamId) {
      void loadCandidates(selectedExamId);
    }
  }, [selectedExamId]);

  const availableRooms = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.candidates.map((c) => c.room).filter(Boolean))).sort();
  }, [data]);

  const filteredCandidates = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.candidates.filter((c) => {
      if (categoryTab !== 'all' && c.category !== categoryTab) return false;
      if (roomFilter !== 'all' && c.room !== roomFilter) return false;
      if (
        q &&
        !c.studentName.toLowerCase().includes(q) &&
        !c.nisnOrNip.toLowerCase().includes(q) &&
        !c.className.toLowerCase().includes(q) &&
        !c.room.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, categoryTab, roomFilter, search]);

  const toggleSelect = (studentId: string) => {
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const selectByCategory = (cat: 'susulan' | 'remedial') => {
    if (!data) return;
    const ids = data.candidates.filter((c) => c.category === cat).map((c) => c.studentId);
    setSelectedIds(ids);
    setAttemptType(cat);
    setCategoryTab(cat);
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredCandidates.map((c) => c.studentId);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...visibleIds])));
    }
  };

  const handleAssignFollowup = async () => {
    if (!selectedExamId || selectedIds.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        assignedCount: number;
        attemptType: 'susulan' | 'remedial';
        remedialPolicy: RemedialPolicy;
      }>(`/api/exams/${selectedExamId}/assign-followup`, {
        method: 'POST',
        body: JSON.stringify({
          studentIds: selectedIds,
          attemptType,
          remedialPolicy,
          extraMinutes,
          note: note.trim() || undefined,
        }),
      });
      setStatusMsg(
        `Berhasil membuka akses ${res.attemptType === 'remedial' ? 'Remedial' : 'Ujian Susulan'} untuk ${res.assignedCount} siswa. Notifikasi otomatis telah dikirim ke portal siswa.`
      );
      setNote('');
      await loadCandidates(selectedExamId);
      onFollowupAssigned?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka akses susulan/remedial.');
    } finally {
      setSubmitting(false);
    }
  };

  const allVisibleSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((c) => selectedIds.includes(c.studentId));

  return (
    <div className="space-y-5">
      {/* Exam Selector & Quick Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1">
            <label htmlFor="followup-exam-select" className="block text-xs font-semibold text-slate-500">
              Pilih Paket Ujian untuk Deteksi Susulan & Remedial
            </label>
            <select
              id="followup-exam-select"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="mt-1.5 w-full max-w-xl rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none"
            >
              {nonArchivedExams.length === 0 && (
                <option value="">Belum ada jadwal ujian aktif</option>
              )}
              {nonArchivedExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} — {ex.subject} ({ex.gradeLevel} · KKM {ex.kkm})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => selectByCategory('susulan')}
              disabled={!data || data.summary.susulanCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pilih Semua Susulan ({data?.summary.susulanCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => selectByCategory('remedial')}
              disabled={!data || data.summary.remedialCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pilih Semua Remedial ({data?.summary.remedialCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => selectedExamId && void loadCandidates(selectedExamId)}
              disabled={loading || !selectedExamId}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
          </div>
        </div>

        {/* Clean 4-column KPI strip */}
        {data && (
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Total Target Siswa</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#0F294D] tabular-nums">
                {data.summary.totalEligible}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Sudah Tuntas KKM ({data.exam.kkm})</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#15803D] tabular-nums">
                {data.summary.passedCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Belum Mengikuti (Susulan)</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#B45309] tabular-nums">
                {data.summary.susulanCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Di Bawah KKM (Remedial)</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#B91C1C] tabular-nums">
                {data.summary.remedialCount}
              </p>
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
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
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {/* Assignment Policy Bar (active when candidates exist) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0F294D]">
              Pengaturan Pembukaan Akses Susulan / Remedial
            </h3>
            <p className="text-xs text-slate-500">
              Riwayat nilai sebelumnya tetap diarsipkan otomatis. Akses terbuka untuk siswa terpilih meskipun ujian reguler sudah ditutup.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums whitespace-nowrap">
            {selectedIds.length} peserta dipilih
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-600">Jenis Penugasan</label>
            <select
              value={attemptType}
              onChange={(e) => setAttemptType(e.target.value as 'susulan' | 'remedial')}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="remedial">Remedial (Nilai di bawah KKM)</option>
              <option value="susulan">Ujian Susulan (Belum mengikuti)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600">Kebijakan Nilai Akhir Remedial</label>
            <select
              value={remedialPolicy}
              onChange={(e) => setRemedialPolicy(e.target.value as RemedialPolicy)}
              disabled={attemptType !== 'remedial'}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="best_score">Ambil Nilai Terbaik (Disarankan)</option>
              <option value="kkm_cap">Maksimal Sebesar KKM ({data?.exam.kkm ?? 75})</option>
              <option value="latest_score">Gunakan Nilai Percobaan Terakhir</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600">Tambahan Waktu Khusus</label>
            <select
              value={extraMinutes}
              onChange={(e) => setExtraMinutes(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value={0}>Durasi Standar (+0 menit)</option>
              <option value={10}>+10 Menit</option>
              <option value={15}>+15 Menit</option>
              <option value={20}>+20 Menit</option>
              <option value={30}>+30 Menit</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600">Catatan Panitia (Opsional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Mis. Susulan izin sakit / Remedial Tahap 1"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              Batal Pilih
            </button>
          )}
          <button
            type="button"
            disabled={selectedIds.length === 0 || submitting}
            onClick={() => void handleAssignFollowup()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {submitting
              ? 'Memproses Penugasan...'
              : `Buka Akses ${attemptType === 'remedial' ? 'Remedial' : 'Susulan'} (${selectedIds.length} Siswa)`}
          </button>
        </div>
      </div>

      {/* Candidate List Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
            {(
              [
                { id: 'all', label: `Semua (${data?.candidates.length ?? 0})` },
                { id: 'susulan', label: `Susulan (${data?.summary.susulanCount ?? 0})` },
                { id: 'remedial', label: `Remedial (${data?.summary.remedialCount ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryTab(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryTab === tab.id
                    ? 'bg-white text-[#0F294D] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="all">Semua Ruang Ujian</option>
              {availableRooms.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari siswa / NISN..."
                className="w-48 rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="space-y-2 p-6">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-10 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : filteredCandidates.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <UserCheck className="h-8 w-8 text-[#15803D]" />
              <p className="mt-2.5 text-sm font-bold text-[#0F294D]">
                Tidak ada kandidat susulan atau remedial pada filter ini
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Seluruh siswa pada target ujian ini telah menyelesaikan ujian dan memenuhi nilai KKM, atau ubah filter pencarian di atas.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#F1F5F9] text-slate-600">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <button
                      type="button"
                      onClick={toggleSelectAllVisible}
                      className="inline-flex items-center text-slate-600 hover:text-[#0F294D] cursor-pointer"
                      aria-label="Pilih semua kandidat terlihat"
                    >
                      {allVisibleSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold">Peserta</th>
                  <th className="px-4 py-3 font-semibold">Kelas / Ruang Ujian</th>
                  <th className="px-4 py-3 font-semibold">Kategori</th>
                  <th className="px-4 py-3 text-right font-semibold">Nilai Terakhir</th>
                  <th className="px-4 py-3 font-semibold">Status Akses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCandidates.map((c) => {
                  const checked = selectedIds.includes(c.studentId);
                  return (
                    <tr
                      key={c.studentId}
                      onClick={() => toggleSelect(c.studentId)}
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        checked ? 'bg-[#EFF6FF]/60' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-[#1D4ED8]" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{c.studentName}</p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          NISN {c.nisnOrNip}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <span className="font-semibold">{c.className}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span>{c.room}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-semibold ${
                            c.category === 'remedial' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          {c.category === 'remedial' ? 'Remedial (< KKM)' : 'Susulan (Absen)'}
                        </span>
                        {c.attemptNumber > 0 && (
                          <span className="ml-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                            · Percobaan #{c.attemptNumber}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {c.currentScore !== null ? (
                          <span className="font-bold text-[#B91C1C]">
                            {c.currentScore} / {c.kkm}
                          </span>
                        ) : (
                          <span className="text-slate-400">Belum ada</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {c.alreadyAssignedFollowup ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                            <Clock className="h-3.5 w-3.5" />
                            Terbuka · Siap Dikerjakan
                          </span>
                        ) : (
                          <span className="text-slate-500">Belum dibuka</span>
                        )}
                        {c.followupNote && (
                          <p className="mt-0.5 text-[11px] text-slate-500 truncate max-w-[220px]">
                            {c.followupNote}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
