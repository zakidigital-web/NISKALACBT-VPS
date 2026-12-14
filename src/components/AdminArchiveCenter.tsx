import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Layers,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { Exam, QuestionBank } from '../types/cbt';

interface AdminArchiveCenterProps {
  exams: Exam[];
  currentUserId?: string;
  userRole?: 'admin' | 'teacher' | 'student';
  onExamsChanged: () => void;
  onRestoreBankNavigate?: (bankId: string) => void;
}

export const AdminArchiveCenter: React.FC<AdminArchiveCenterProps> = ({
  exams,
  currentUserId,
  userRole = 'admin',
  onExamsChanged,
  onRestoreBankNavigate,
}) => {
  const canManageItem = (createdBy?: string | null) =>
    userRole === 'admin' || Boolean(currentUserId && createdBy && createdBy === currentUserId);
  const [activeTab, setActiveTab] = useState<'banks' | 'exams'>('banks');
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(true);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadBanks = useCallback(async () => {
    setLoadingBanks(true);
    try {
      const res = await apiFetch<{ banks: QuestionBank[] }>('/api/question-banks');
      setBanks(res.banks || []);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat arsip bank soal.',
      });
    } finally {
      setLoadingBanks(false);
    }
  }, []);

  useEffect(() => {
    void loadBanks();
  }, [loadBanks]);

  const archivedBanks = banks.filter((b) => Boolean(b.archived));
  const archivedExams = exams.filter((e) => Boolean(e.archived));

  const q = search.trim().toLowerCase();
  const filteredBanks = archivedBanks.filter(
    (b) =>
      !q ||
      b.title.toLowerCase().includes(q) ||
      b.subject.toLowerCase().includes(q) ||
      b.gradeLevel.toLowerCase().includes(q)
  );
  const filteredExams = archivedExams.filter(
    (e) =>
      !q ||
      e.title.toLowerCase().includes(q) ||
      e.subject.toLowerCase().includes(q) ||
      e.gradeLevel.toLowerCase().includes(q)
  );

  const handleRestoreBank = async (bank: QuestionBank) => {
    setBusyId(bank.id);
    setNotice(null);
    try {
      await apiFetch(`/api/question-banks/${bank.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: false }),
      });
      await loadBanks();
      setNotice({
        type: 'success',
        text: `Paket bank soal "${bank.title}" dipulihkan dan kini tampil kembali di menu Bank Soal.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memulihkan paket bank soal.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteBank = async (bank: QuestionBank) => {
    if (!window.confirm(`Hapus permanen paket soal "${bank.title}" beserta seluruh butir soalnya?`)) {
      return;
    }
    setBusyId(bank.id);
    setNotice(null);
    try {
      await apiFetch(`/api/question-banks/${bank.id}`, { method: 'DELETE' });
      await loadBanks();
      setNotice({
        type: 'success',
        text: `Paket bank soal "${bank.title}" dihapus permanen.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus paket bank soal.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreExam = async (exam: Exam) => {
    setBusyId(exam.id);
    setNotice(null);
    try {
      await apiFetch(`/api/exams/${exam.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: false }),
      });
      onExamsChanged();
      setNotice({
        type: 'success',
        text: `Jadwal ujian "${exam.title}" dipulihkan dan kini tampil kembali di Manajemen Ujian.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memulihkan jadwal ujian.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteExam = async (exam: Exam) => {
    if (!window.confirm(`Hapus permanen jadwal ujian "${exam.title}"? Riwayat nilai terkait juga akan terpengaruh.`)) {
      return;
    }
    setBusyId(exam.id);
    setNotice(null);
    try {
      await apiFetch(`/api/exams/${exam.id}`, { method: 'DELETE' });
      onExamsChanged();
      setNotice({
        type: 'success',
        text: `Jadwal ujian "${exam.title}" dihapus permanen.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus jadwal ujian.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700">
              <Archive className="h-4 w-4" />
              <span>Pusat Arsip Bank Soal & Jadwal Ujian</span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-[#0F294D]">
              Arsip Bank Soal & Ujian
            </h1>
            <p className="text-xs text-slate-600">
              Item yang diarsipkan tidak akan tampil di menu aktif, siswa, maupun penjadwalan kecuali Anda memulihkannya di halaman ini.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadBanks();
              onExamsChanged();
            }}
            disabled={loadingBanks}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingBanks ? 'animate-spin' : ''}`} />
            Segarkan Arsip
          </button>
        </div>

        {notice && (
          <div
            className={`mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice.text}</span>
          </div>
        )}
      </section>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('banks')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              activeTab === 'banks'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Arsip Bank Soal ({archivedBanks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('exams')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              activeTab === 'exams'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Arsip Jadwal Ujian ({archivedExams.length})
          </button>
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul, mapel, atau kelas..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
          />
        </div>
      </div>

      {/* Tab 1: Archived Question Banks */}
      {activeTab === 'banks' && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {loadingBanks ? (
            <div className="p-8 text-center text-xs text-slate-500">Memuat arsip bank soal...</div>
          ) : filteredBanks.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              {archivedBanks.length === 0
                ? 'Belum ada paket bank soal yang diarsipkan.'
                : 'Tidak ada arsip bank soal yang cocok dengan pencarian.'}
            </div>
          ) : (
            filteredBanks.map((bank) => (
              <div
                key={bank.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      ARSIP
                    </span>
                    <p className="text-sm font-bold text-[#0F294D] truncate">{bank.title}</p>
                  </div>
                  <p className="text-xs text-slate-500">
                    {bank.subject} · {bank.gradeLevel} ·{' '}
                    <strong className="font-mono text-slate-700">{bank.questionCount}</strong> butir
                    soal · Diarsipkan: {formatDate(bank.archivedAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canManageItem(bank.createdBy) ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === bank.id}
                        onClick={() => void handleRestoreBank(bank)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Pulihkan
                      </button>
                      {onRestoreBankNavigate && (
                        <button
                          type="button"
                          disabled={busyId === bank.id}
                          onClick={async () => {
                            await handleRestoreBank(bank);
                            onRestoreBankNavigate(bank.id);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                        >
                          Pulihkan &amp; Buka
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === bank.id}
                        onClick={() => void handleDeleteBank(bank)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus Permanen
                      </button>
                    </>
                  ) : (
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-500">
                      Milik Admin / Guru Lain
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Archived Exams */}
      {activeTab === 'exams' && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
          {filteredExams.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              {archivedExams.length === 0
                ? 'Belum ada jadwal ujian yang diarsipkan.'
                : 'Tidak ada arsip jadwal ujian yang cocok dengan pencarian.'}
            </div>
          ) : (
            filteredExams.map((exam) => (
              <div
                key={exam.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      ARSIP
                    </span>
                    <p className="text-sm font-bold text-[#0F294D] truncate">{exam.title}</p>
                  </div>
                  <p className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>
                      {exam.subject} · {exam.gradeLevel} · {exam.questionCount} soal
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="h-3 w-3" />
                      {formatDate(exam.scheduledAt)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canManageItem(exam.createdBy) ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === exam.id}
                        onClick={() => void handleRestoreExam(exam)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Pulihkan Ujian
                      </button>
                      {userRole === 'admin' && (
                        <button
                          type="button"
                          disabled={busyId === exam.id}
                          onClick={() => void handleDeleteExam(exam)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus Permanen
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-medium text-slate-500">
                      Milik Admin / Guru Lain
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
