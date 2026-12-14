import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Globe,
  GraduationCap,
  Layers,
  MonitorCheck,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
  Wifi,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { SchoolBranding, UserProfile, UserRole } from '../types/cbt';

type AdminNavTarget =
  | 'overview'
  | 'academic'
  | 'branding'
  | 'orchestrator'
  | 'monitor'
  | 'analytics'
  | 'bank'
  | 'simulation'
  | 'qr_cards'
  | 'documents'
  | 'ai_integration'
  | 'backup_audit'
  | 'guide';

interface OverviewResponse {
  counts: {
    students: number;
    teachers: number;
    admins: number;
    classes: number;
    examsTotal: number;
    examsActive: number;
    examsDraft: number;
    questionBanks: number;
    bankQuestions: number;
    examQuestions: number;
    sessionsInProgress: number;
    sessionsLocked: number;
    sessionsSubmitted: number;
    minutesArchived: number;
  };
  examStats: {
    averagePercentage: number;
    passedCount: number;
    needEssayGrading: number;
  };
  networkUrls: string[];
  recentExams: Array<{
    id: string;
    title: string;
    subject: string;
    gradeLevel: string;
    durationMinutes: number;
    token: string;
    status: string;
    scheduledAt: string;
    questionCount: number;
    submissionCount: number;
  }>;
  recentAuditLogs: Array<{
    id: string;
    actorName: string;
    actorRole: UserRole;
    category: string;
    action: string;
    targetLabel: string;
    createdAt: string;
  }>;
  serverTime: string;
}

interface Props {
  user: UserProfile;
  branding: SchoolBranding;
  wsConnected: boolean;
  liveEventCounter: number;
  onNavigate: (section: AdminNavTarget) => void;
  onOpenExamMonitor?: (examId: string) => void;
}

export const AdminOverviewDashboard: React.FC<Props> = ({
  user,
  branding,
  wsConnected,
  liveEventCounter,
  onNavigate,
  onOpenExamMonitor,
}) => {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<OverviewResponse>('/api/admin/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, liveEventCounter]);

  const handleCopyUrl = async (url: string) => {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(null), 2000);
    }
  };

  const accessEndpoints = React.useMemo(() => {
    const items: Array<{ label: string; url: string; kind: 'web' | 'lan' | 'local' }> = [];
    const seen = new Set<string>();
    const add = (label: string, url: string, kind: 'web' | 'lan' | 'local') => {
      const clean = url.replace(/\/+$/, '');
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      items.push({ label, url: clean, kind });
    };

    if (typeof window !== 'undefined') {
      const origin = window.location.origin;
      const host = window.location.hostname;
      const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
      const isPrivateIp =
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

      if (isLocal) {
        add('Akses Lokal', origin, 'local');
      } else if (isPrivateIp) {
        add('Alamat LAN', origin, 'lan');
      } else {
        add('Alamat Web', origin, 'web');
      }
    }

    for (const lanUrl of data?.networkUrls || []) {
      if (/^https?:\/\/169\.254\./.test(lanUrl)) continue;
      add('IP LAN', lanUrl, 'lan');
    }

    return items;
  }, [data?.networkUrls]);

  const quickActions: Array<{
    id: AdminNavTarget;
    title: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'orchestrator',
      title: 'Pengatur Ujian & Token',
      desc: 'Atur jadwal, token rilis, dan status ujian aktif.',
      icon: CalendarClock,
    },
    {
      id: 'monitor',
      title: 'Monitor Live & Proktor',
      desc: 'Pantau peserta aktif, kunci, dan tambah waktu.',
      icon: MonitorCheck,
    },
    {
      id: 'bank',
      title: 'Bank Soal & AI',
      desc: 'Kelola butir soal, impor Excel, atau buat via AI.',
      icon: BookOpen,
    },
    {
      id: 'academic',
      title: 'Akun, Siswa & Kelas',
      desc: 'Atur siswa, kelas, serta hak akses tiap guru.',
      icon: Users,
    },
    {
      id: 'qr_cards',
      title: 'Cetak Kartu QR',
      desc: 'Cetak kartu login NISN & QR ukuran A4 atau F4.',
      icon: QrCode,
    },
    {
      id: 'branding',
      title: 'Identitas & White Label',
      desc: 'Ubah logo sekolah, tema warna, dan kop cetak.',
      icon: Building2,
    },
  ];

  const statusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-100 text-emerald-800';
      case 'draft':
        return 'bg-amber-100 text-amber-800';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'active':
        return 'Aktif';
      case 'draft':
        return 'Draf';
      default:
        return 'Selesai';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Welcome Card */}
      <section
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs"
        style={{ borderTopWidth: '4px', borderTopColor: branding.primaryColor }}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-white"
                style={{ backgroundColor: branding.primaryColor }}
              >
                <Sparkles className="h-3 w-3" />
                Dashboard Admin
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 ${
                  wsConnected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsConnected ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                />
                {wsConnected ? 'Real-Time Terhubung' : 'Menghubungkan WS...'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                  branding.showDemoAccounts
                    ? 'bg-blue-50 text-blue-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                One-Click Demo: {branding.showDemoAccounts ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Selamat datang, {user.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Ringkasan operasional {branding.appName} · {branding.schoolName || 'Sekolah'} (TA{' '}
              {branding.academicYear})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {accessEndpoints.map((ep) => (
              <button
                key={ep.url}
                type="button"
                onClick={() => void handleCopyUrl(ep.url)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                title={`Klik untuk menyalin ${ep.label} (${ep.url})`}
              >
                {ep.kind === 'web' ? (
                  <Globe className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
                ) : (
                  <Wifi
                    className={`h-3.5 w-3.5 shrink-0 ${
                      ep.kind === 'lan' ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  />
                )}
                <span className="text-[11px] font-semibold text-slate-500">{ep.label}:</span>
                <span className="font-mono">{ep.url}</span>
                {copiedUrl === ep.url ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}
      </section>

      {/* 4 KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Peserta & Kelas</span>
            <GraduationCap className="h-4 w-4 text-[#1D4ED8]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data ? data.counts.students : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {data ? `${data.counts.classes} kelas · ${data.counts.teachers} guru` : 'Memuat data...'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Ujian & Jadwal</span>
            <CalendarClock className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data ? data.counts.examsActive : '—'}
            <span className="ml-1 text-xs font-medium text-slate-500">aktif</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {data
              ? `${data.counts.examsTotal} total jadwal · ${data.counts.examsDraft} draf`
              : 'Memuat data...'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Bank & Butir Soal</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data ? data.counts.bankQuestions : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {data
              ? `${data.counts.questionBanks} bank soal · ${data.counts.examQuestions} terpasang`
              : 'Memuat data...'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Sesi & Nilai Masuk</span>
            <Activity className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data ? data.counts.sessionsInProgress : '—'}
            <span className="ml-1 text-xs font-medium text-slate-500">live</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {data
              ? `${data.counts.sessionsSubmitted} selesai · rata-rata ${data.examStats.averagePercentage}%`
              : 'Memuat data...'}
          </p>
        </div>
      </section>

      {/* Quick Actions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Akses Cepat Modul Admin</h2>
          <button
            type="button"
            onClick={() => onNavigate('guide')}
            className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Buka Panduan CBT →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#1D4ED8] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#0F294D] group-hover:bg-[#EFF6FF] group-hover:text-[#1D4ED8]">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-[#1D4ED8] shrink-0" />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">{item.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom Split: Recent Exams + Audit & Readiness */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-bold text-slate-900">Jadwal Ujian Terbaru</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orchestrator')}
              className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Kelola Semua
            </button>
          </div>

          {!data || data.recentExams.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Belum ada jadwal ujian. Buat ujian pertama Anda di menu{' '}
              <button
                type="button"
                onClick={() => onNavigate('orchestrator')}
                className="font-semibold text-[#1D4ED8] underline cursor-pointer"
              >
                Pengatur Ujian
              </button>
              .
            </div>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {data.recentExams.map((exam) => (
                <div
                  key={exam.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-bold text-slate-900 truncate">{exam.title}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadge(
                          exam.status
                        )}`}
                      >
                        {statusLabel(exam.status)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {exam.subject} · Kelas {exam.gradeLevel} · {exam.questionCount} soal · Token{' '}
                      <span className="font-mono font-semibold text-slate-700">{exam.token}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {exam.submissionCount} selesai
                    </span>
                    {onOpenExamMonitor && (
                      <button
                        type="button"
                        onClick={() => onOpenExamMonitor(exam.id)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Monitor
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Attention / System Checks */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">Status Kesiapan & Perhatian</h2>
            </div>

            <div className="space-y-2 text-xs">
              {data && data.counts.sessionsLocked > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('monitor')}
                  className="flex w-full items-center justify-between rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-left text-red-800 hover:bg-red-100 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {data.counts.sessionsLocked} peserta terkunci pelanggaran
                  </span>
                  <span className="text-[11px] underline">Buka Monitor</span>
                </button>
              )}

              {data && data.examStats.needEssayGrading > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-amber-800 hover:bg-amber-100 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 font-semibold">
                    <Clock className="h-4 w-4 shrink-0" />
                    {data.examStats.needEssayGrading} jawaban perlu koreksi/verifikasi
                  </span>
                  <span className="text-[11px] underline">Nilai & Analitik</span>
                </button>
              )}

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-slate-700">
                <span>Arsip Berita Acara Tersimpan</span>
                <span className="font-mono font-semibold tabular-nums">
                  {data ? data.counts.minutesArchived : 0} dokumen
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-slate-700">
                <span>Tingkat Ketuntasan KKM</span>
                <span className="font-mono font-semibold tabular-nums">
                  {data && data.counts.sessionsSubmitted > 0
                    ? `${Math.round(
                        (data.examStats.passedCount / data.counts.sessionsSubmitted) * 100
                      )}% (${data.examStats.passedCount}/${data.counts.sessionsSubmitted})`
                    : 'Belum ada hasil'}
                </span>
              </div>
            </div>
          </div>

          {/* Recent Audit Logs */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900">Aktivitas Terkini</h2>
              <button
                type="button"
                onClick={() => onNavigate('backup_audit')}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Log Audit
              </button>
            </div>
            {!data || data.recentAuditLogs.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                Belum ada catatan aktivitas sistem.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {data.recentAuditLogs.map((log) => (
                  <div key={log.id} className="text-xs border-l-2 border-slate-200 pl-3 py-0.5">
                    <p className="font-semibold text-slate-800">{log.action}</p>
                    <p className="text-[11px] text-slate-500">
                      {log.actorName}
                      {log.targetLabel ? ` · ${log.targetLabel}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
