import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckSquare,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  Square,
  Trophy,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { exportLegerToExcel, exportLegerToPdf } from '../lib/exportReports';
import type { LegerReportData, SchoolBranding } from '../types/cbt';

interface LegerDknPanelProps {
  branding?: SchoolBranding;
}

export const LegerDknPanel: React.FC<LegerDknPanelProps> = ({ branding }) => {
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [selectedExamIds, setSelectedExamIds] = useState<string[]>([]);
  const [leger, setLeger] = useState<LegerReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLeger = async (
    nextGrade: string,
    nextClass: string,
    examIdsOverride?: string[]
  ) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams();
      params.set('gradeLevel', nextGrade);
      params.set('className', nextClass);
      const ids = examIdsOverride !== undefined ? examIdsOverride : selectedExamIds;
      if (ids.length > 0) {
        params.set('examIds', ids.join(','));
      }
      const res = await apiFetch<{ leger: LegerReportData }>(
        `/api/analytics/leger?${params.toString()}`
      );
      setLeger(res.leger);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Leger Nilai (DKN).');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLeger(gradeFilter, classFilter, []);
  }, [gradeFilter, classFilter]);

  const toggleExamColumn = (examId: string) => {
    if (!leger) return;
    const currentSet =
      selectedExamIds.length > 0
        ? new Set(selectedExamIds)
        : new Set(leger.availableExams.map((e) => e.examId));
    if (currentSet.has(examId)) {
      if (currentSet.size <= 1) return; // keep at least 1 exam visible
      currentSet.delete(examId);
    } else {
      currentSet.add(examId);
    }
    const next = Array.from(currentSet);
    setSelectedExamIds(next);
    void loadLeger(gradeFilter, classFilter, next);
  };

  return (
    <div className="space-y-5">
      {/* Filter & Export Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
            <div>
              <label htmlFor="dkn-grade" className="block text-xs font-semibold text-slate-500">
                Filter Jenjang
              </label>
              <select
                id="dkn-grade"
                value={gradeFilter}
                onChange={(e) => {
                  setGradeFilter(e.target.value);
                  setClassFilter('all');
                  setSelectedExamIds([]);
                }}
                className="mt-1 w-full sm:w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="all">Semua Jenjang</option>
                <option value="Kelas VII">Kelas VII</option>
                <option value="Kelas VIII">Kelas VIII</option>
                <option value="Kelas IX">Kelas IX</option>
              </select>
            </div>

            <div>
              <label htmlFor="dkn-class" className="block text-xs font-semibold text-slate-500">
                Filter Kelas / Rombel
              </label>
              <select
                id="dkn-class"
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setSelectedExamIds([]);
                }}
                className="mt-1 w-full sm:w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D] focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="all">Semua Kelas</option>
                {(leger?.availableClasses || []).map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadLeger(gradeFilter, classFilter)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </button>
            <button
              type="button"
              disabled={!leger || leger.rows.length === 0}
              onClick={() => leger && exportLegerToExcel(leger, branding)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-[#15803D]" />
              Ekspor Excel (e-Rapor)
            </button>
            <button
              type="button"
              disabled={!leger || leger.rows.length === 0}
              onClick={() => leger && exportLegerToPdf(leger, branding)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="h-4 w-4" />
              Ekspor Leger PDF
            </button>
          </div>
        </div>

        {/* Exam column selector */}
        {leger && leger.availableExams.length > 0 && (
          <div className="border-t border-slate-100 pt-3.5">
            <p className="text-xs font-semibold text-slate-600">
              Mata Pelajaran / Ujian yang Digabung ({leger.selectedExams.length} dari {leger.availableExams.length} aktif)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {leger.availableExams.map((ex) => {
                const active = leger.selectedExams.some((s) => s.examId === ex.examId);
                return (
                  <button
                    key={ex.examId}
                    type="button"
                    onClick={() => toggleExamColumn(ex.examId)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                        : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    {active ? (
                      <CheckSquare className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{ex.subject}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      ({ex.gradeLevel.replace('Kelas ', '')})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Summary KPI Strip */}
        {leger && (
          <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Jumlah Siswa</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#0F294D] tabular-nums">
                {leger.summary.totalStudents}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Rata-rata Gabungan</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#1D4ED8] tabular-nums">
                {leger.summary.classAverage}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Tertinggi / Terendah</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {leger.summary.highestAverage}{' '}
                <span className="text-sm font-normal text-slate-400">/ {leger.summary.lowestAverage}</span>
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Ketuntasan Lintas Mapel</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#15803D] tabular-nums">
                {leger.summary.overallPassRate}%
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

      {/* High-Density DKN Matrix Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-6">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 animate-pulse rounded-lg bg-slate-100" />
            ))}
          </div>
        ) : !leger || leger.rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Trophy className="h-8 w-8 text-slate-300" />
            <p className="mt-2.5 text-sm font-bold text-[#0F294D]">
              Belum ada data siswa pada filter Leger Nilai ini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pilih jenjang atau kelas lain untuk melihat rekap nilai gabungan lintas mata pelajaran.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-[#F1F5F9] text-slate-600">
                <tr>
                  <th className="px-3.5 py-3 text-center font-semibold">Rank</th>
                  <th className="px-3.5 py-3 font-semibold">Peserta Didik</th>
                  <th className="px-3.5 py-3 font-semibold">Kelas / Ruang</th>
                  {leger.selectedExams.map((ex) => (
                    <th key={ex.examId} className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">
                      <span className="block text-[#0F294D]">{ex.subject}</span>
                      <span className="font-mono text-[10px] font-normal text-slate-500 tabular-nums">
                        KKM {ex.kkm}
                      </span>
                    </th>
                  ))}
                  <th className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">Tuntas</th>
                  <th className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">Jumlah</th>
                  <th className="px-3.5 py-3 text-right font-semibold whitespace-nowrap">Rata-rata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leger.rows.map((row) => (
                  <tr key={row.studentId} className="hover:bg-slate-50/80">
                    <td className="px-3.5 py-3 text-center font-mono font-bold text-[#0F294D] tabular-nums">
                      {row.rank > 0 ? `#${row.rank}` : '—'}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <p className="font-semibold text-slate-900">{row.studentName}</p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {row.nisnOrNip}
                      </p>
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap text-slate-600">
                      <span className="font-semibold text-slate-800">{row.className}</span>
                      {row.room && (
                        <>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span>{row.room}</span>
                        </>
                      )}
                    </td>
                    {leger.selectedExams.map((ex) => {
                      const cell = row.scores[ex.examId];
                      if (!cell || cell.score === null) {
                        return (
                          <td
                            key={ex.examId}
                            className="px-3.5 py-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap"
                          >
                            Belum
                          </td>
                        );
                      }
                      return (
                        <td
                          key={ex.examId}
                          className="px-3.5 py-3 text-right font-mono tabular-nums whitespace-nowrap"
                        >
                          <span
                            className={`font-bold ${
                              cell.passedKkm ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {cell.score}
                          </span>
                          {!cell.passedKkm && (
                            <span className="ml-1 text-[10px] font-sans font-semibold text-[#B91C1C]">
                              Rem
                            </span>
                          )}
                          {cell.attemptType !== 'reguler' && (
                            <span className="block text-[10px] font-sans text-slate-500">
                              {cell.attemptType === 'remedial'
                                ? `Remedial #${cell.attemptNumber}`
                                : 'Susulan'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3.5 py-3 text-right font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                      {row.passedCount}/{leger.selectedExams.length}
                    </td>
                    <td className="px-3.5 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.completedExams > 0 ? row.totalScore : '—'}
                    </td>
                    <td className="px-3.5 py-3 text-right font-mono font-bold text-[#0F294D] tabular-nums whitespace-nowrap">
                      {row.completedExams > 0 ? row.averageScore : '—'}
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
};
