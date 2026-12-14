import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { MathText } from './MathText';
import type { StudentReviewItem, StudentSubmissionReview } from '../types/cbt';

interface StudentReviewModalProps {
  submissionId: string;
  onClose: () => void;
}

function formatAnswerDisplay(item: StudentReviewItem, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Tidak dijawab';
  if (item.type === 'single_choice') {
    const opt = item.options?.find((o) => o.id === String(value));
    return opt ? `${opt.label}. ${opt.text}` : String(value);
  }
  if (item.type === 'complex_choice') {
    const arr = Array.isArray(value) ? value.map(String) : [String(value)];
    if (arr.length === 0) return 'Tidak dijawab';
    return arr
      .map((id) => {
        const opt = item.options?.find((o) => o.id === id);
        return opt ? `${opt.label}. ${opt.text}` : id;
      })
      .join(' · ');
  }
  if (item.type === 'true_false' && typeof value === 'object') {
    const map = value as Record<string, boolean>;
    return (item.statements || [])
      .map((s, idx) => `${idx + 1}) ${map[s.id] === true ? 'Benar' : map[s.id] === false ? 'Salah' : 'Kosong'}`)
      .join(' · ');
  }
  if (item.type === 'matching' && typeof value === 'object') {
    const map = value as Record<string, string>;
    return (item.matchingPairs || [])
      .map((p) => `${p.left} -> ${map[p.id] || 'Kosong'}`)
      .join(' · ');
  }
  return String(value);
}

export const StudentReviewModal: React.FC<StudentReviewModalProps> = ({
  submissionId,
  onClose,
}) => {
  const [review, setReview] = useState<StudentSubmissionReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    void apiFetch<{ review: StudentSubmissionReview }>(`/api/submissions/${submissionId}/review`)
      .then((res) => {
        if (active) setReview(res.review);
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Gagal memuat pembahasan hasil ujian.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [submissionId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[#0F294D]">
              <BookOpenCheck className="h-5 w-5 text-[#1D4ED8] shrink-0" />
              <h2 className="truncate font-display text-base sm:text-lg font-bold">
                {review ? `Pembahasan — ${review.examSubject}` : 'Memuat Pembahasan Ujian...'}
              </h2>
            </div>
            {review && (
              <p className="mt-1 text-xs text-slate-500">
                {review.examTitle} · Nilai Akhir{' '}
                <strong className="font-mono text-[#0F294D] tabular-nums">
                  {review.submission.percentage}/100
                </strong>{' '}
                · {review.submission.passedKkm ? 'Tuntas KKM' : `Di Bawah KKM (${review.examKkm})`}
                {review.submission.attemptType && review.submission.attemptType !== 'reguler' && (
                  <>
                    {' · '}
                    {review.submission.attemptType === 'remedial'
                      ? `Remedial #${review.submission.attemptNumber || 2}`
                      : 'Ujian Susulan'}
                  </>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
            aria-label="Tutup modal pembahasan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#F8FAFC]">
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-28 animate-pulse rounded-xl bg-slate-200/70" />
              ))}
            </div>
          ) : errorMsg ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-xs font-medium text-[#B91C1C] flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : review ? (
            <>
              {review.submission.teacherFeedback && (
                <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-xs text-[#0F294D]">
                  <p className="font-bold">Catatan Guru Pengampu</p>
                  <p className="mt-1 leading-relaxed text-slate-700">
                    {review.submission.teacherFeedback}
                  </p>
                </div>
              )}

              {review.items.map((item) => {
                const fullCredit = item.earnedPoints >= item.points && item.points > 0;
                const partialCredit = item.earnedPoints > 0 && item.earnedPoints < item.points;
                return (
                  <div
                    key={item.questionId}
                    className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#0F294D] tabular-nums">
                          Soal #{item.orderIndex}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>{item.topic}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-xs font-bold tabular-nums">
                        {fullCredit ? (
                          <span className="inline-flex items-center gap-1 text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Benar ({item.earnedPoints}/{item.points} poin)
                          </span>
                        ) : partialCredit ? (
                          <span className="text-[#B45309]">
                            Sebagian ({item.earnedPoints}/{item.points} poin)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#B91C1C]">
                            <XCircle className="h-3.5 w-3.5" />
                            Belum Tepat ({item.earnedPoints}/{item.points} poin)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-sm text-slate-900 leading-relaxed">
                      <MathText text={item.prompt} />
                    </div>

                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt={`Ilustrasi soal ${item.orderIndex}`}
                        referrerPolicy="no-referrer"
                        className="max-h-56 rounded-lg border border-slate-200 object-contain"
                      />
                    )}

                    <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                      <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs">
                        <p className="font-semibold text-slate-500">Jawaban Anda</p>
                        <p className="mt-1 text-slate-900 leading-relaxed">
                          <MathText text={formatAnswerDisplay(item, item.studentAnswer)} />
                        </p>
                      </div>

                      {review.showCorrectAnswers && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
                          <p className="font-semibold text-[#15803D]">
                            {item.type === 'essay' ? 'Rubrik / Acuan Jawaban' : 'Kunci Jawaban Benar'}
                          </p>
                          <p className="mt-1 text-slate-900 leading-relaxed">
                            {item.type === 'essay' ? (
                              item.rubric || 'Dinilai berdasarkan rubrik guru pengampu.'
                            ) : (
                              <MathText text={formatAnswerDisplay(item, item.correctAnswer)} />
                            )}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163867] cursor-pointer"
          >
            Tutup Pembahasan
          </button>
        </div>
      </div>
    </div>
  );
};
