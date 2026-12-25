import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { exportAuditLogsToExcel } from '../lib/exportReports';
import type {
  AuditLogCategory,
  AuditLogRecord,
  BackupOverview,
  BackupTableCounts,
  BackupValidationPreview,
  SchoolBranding,
} from '../types/cbt';

interface AdminBackupAuditCenterProps {
  branding: SchoolBranding;
  onDataRestored?: (nextBranding?: SchoolBranding) => void;
}

const CATEGORY_LABELS: Record<AuditLogCategory, string> = {
  proctoring: 'Proktor & Tambah Waktu',
  followup: 'Susulan & Remedial',
  exam: 'Manajemen & Pembahasan Ujian',
  users: 'Akun & Siswa',
  branding: 'Identitas & White Label',
  backup: 'Backup & Restore',
  auth: 'Autentikasi',
};

const COUNT_LABELS: Array<{ key: keyof BackupTableCounts; label: string }> = [
  { key: 'users', label: 'Pengguna (Siswa/Guru/Admin)' },
  { key: 'classes', label: 'Kelas SMP' },
  { key: 'questionBanks', label: 'Bank Soal' },
  { key: 'bankQuestions', label: 'Butir Bank Soal' },
  { key: 'exams', label: 'Jadwal Ujian' },
  { key: 'examSessions', label: 'Sesi Ujian' },
  { key: 'submissions', label: 'Hasil Nilai' },
  { key: 'submissionAttempts', label: 'Arsip Remedial' },
  { key: 'proctoringLogs', label: 'Log Pengawasan' },
  { key: 'auditLogs', label: 'Audit Log Panitia' },
];

const EMPTY_COUNTS: BackupTableCounts = {
  users: 0,
  classes: 0,
  questionBanks: 0,
  bankQuestions: 0,
  examBatches: 0,
  exams: 0,
  questions: 0,
  examSessions: 0,
  submissions: 0,
  submissionAttempts: 0,
  proctoringLogs: 0,
  notifications: 0,
  auditLogs: 0,
  systemConfig: 0,
};

function summarizeDetails(details: Record<string, unknown>): string {
  const entries = Object.entries(details || {}).filter(
    ([, val]) => val !== undefined && val !== null && val !== ''
  );
  if (entries.length === 0) return '-';
  return entries
    .slice(0, 4)
    .map(([key, val]) => {
      const formatted = typeof val === 'object' ? JSON.stringify(val) : String(val);
      return `${key}: ${formatted}`;
    })
    .join(' · ');
}

export const AdminBackupAuditCenter: React.FC<AdminBackupAuditCenterProps> = ({
  branding,
  onDataRestored,
}) => {
  const [activeTab, setActiveTab] = useState<'backup' | 'audit' | 'reset'>('backup');

  // Reset Database state
  const [resetConfirmPhrase, setResetConfirmPhrase] = useState('');
  const [resettingDb, setResettingDb] = useState(false);
  const [resetNotice, setResetNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Backup & Restore state
  const [overview, setOverview] = useState<BackupOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [exportingBackup, setExportingBackup] = useState(false);

  // GitHub Self-Update state
  const [updateStatus, setUpdateStatus] = useState<{
    supported: boolean;
    gitInitialized?: boolean;
    appVersion?: string;
    currentCommit?: string;
    branch?: string;
    remoteUrl?: string;
    behindCount?: number;
    pendingCommits?: string[];
    recentCommits?: Array<{ hash: string; date: string; subject: string }>;
    lastPreviousCommit?: string;
    changelog?: string;
    checkedAt?: string;
    note?: string;
    reason?: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [rollingBackUpdate, setRollingBackUpdate] = useState(false);
  const [selectedRollbackCommit, setSelectedRollbackCommit] = useState('');
  const [updateNotice, setUpdateNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleCheckSystemUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateNotice(null);
    try {
      const res = await apiFetch<NonNullable<typeof updateStatus>>('/api/admin/system/update-status');
      setUpdateStatus(res);
      if (res.lastPreviousCommit) {
        setSelectedRollbackCommit(res.lastPreviousCommit);
      } else if (res.recentCommits && res.recentCommits.length > 0) {
        setSelectedRollbackCommit(res.recentCommits[0].hash);
      }
    } catch (err) {
      setUpdateNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memeriksa pembaruan GitHub.',
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleRollbackSystemUpdate = async () => {
    const target = selectedRollbackCommit || updateStatus?.lastPreviousCommit || '';
    if (!target) return;
    if (
      !window.confirm(
        `Kembalikan (rollback) aplikasi CBT ke versi commit ${target}? Server akan build ulang dan restart otomatis.`
      )
    ) {
      return;
    }
    setRollingBackUpdate(true);
    setUpdateNotice(null);
    try {
      const res = await apiFetch<{
        rolledBack: boolean;
        fromCommit: string;
        toCommit: string;
        message: string;
      }>('/api/admin/system/update-rollback', {
        method: 'POST',
        body: JSON.stringify({ targetCommit: target }),
      });
      setUpdateNotice({
        type: 'success',
        text: res.message || `Rollback berhasil (${res.fromCommit} -> ${res.toCommit}).`,
      });
      setTimeout(() => {
        void handleCheckSystemUpdate();
      }, 4500);
    } catch (err) {
      setUpdateNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal rollback versi aplikasi.',
      });
    } finally {
      setRollingBackUpdate(false);
    }
  };

  const handleApplySystemUpdate = async () => {
    setApplyingUpdate(true);
    setUpdateNotice(null);
    try {
      const res = await apiFetch<{
        updated: boolean;
        previousCommit: string;
        newCommit: string;
        message: string;
      }>('/api/admin/system/update-apply', { method: 'POST' });
      setUpdateNotice({
        type: 'success',
        text: res.message || `Berhasil diperbarui (${res.previousCommit} -> ${res.newCommit}).`,
      });
      setTimeout(() => {
        void handleCheckSystemUpdate();
      }, 4500);
    } catch (err) {
      setUpdateNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerapkan update dari GitHub.',
      });
    } finally {
      setApplyingUpdate(false);
    }
  };
  const [optimizingDb, setOptimizingDb] = useState(false);
  const [downloadingSnapshots, setDownloadingSnapshots] = useState(false);
  const [snapshotSummary, setSnapshotSummary] = useState<{
    sessionSnapshotsCount: number;
    sessionSnapshotsBytes: number;
    logSnapshotsCount: number;
    logSnapshotsBytes: number;
    totalCount: number;
    totalBytes: number;
  } | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedArchive, setUploadedArchive] = useState<unknown | null>(null);
  const [validatingFile, setValidatingFile] = useState(false);
  const [validationPreview, setValidationPreview] = useState<BackupValidationPreview | null>(null);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [confirmingRollback, setConfirmingRollback] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  // Audit Log state
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const handleResetDatabase = async () => {
    if (resetConfirmPhrase.trim().toUpperCase() !== 'HAPUS DATABASE') {
      setResetNotice({
        type: 'error',
        text: 'Ketik persis HAPUS DATABASE pada kotak konfirmasi sebelum menghapus seluruh data.',
      });
      return;
    }

    setResettingDb(true);
    setResetNotice(null);
    try {
      const res = await apiFetch<{
        reset: boolean;
        resetAt: string;
        overview: BackupOverview;
        branding?: SchoolBranding;
      }>('/api/admin/backup/reset', {
        method: 'POST',
        body: JSON.stringify({ confirmPhrase: resetConfirmPhrase }),
      });

      setOverview(res.overview);
      setResetConfirmPhrase('');
      setResetNotice({
        type: 'success',
        text: 'Database berhasil dihapus dan dikembalikan ke kondisi awal (hanya akun admin default: admin / admin123).',
      });
      onDataRestored?.(res.branding);
    } catch (err) {
      setResetNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengatur ulang database.',
      });
    } finally {
      setResettingDb(false);
    }
  };

  const loadOverview = async () => {
    setLoadingOverview(true);
    try {
      const [res, snapRes] = await Promise.all([
        apiFetch<{ overview: BackupOverview }>('/api/admin/backup/overview'),
        apiFetch<{
          summary: {
            sessionSnapshotsCount: number;
            sessionSnapshotsBytes: number;
            logSnapshotsCount: number;
            logSnapshotsBytes: number;
            totalCount: number;
            totalBytes: number;
          };
        }>('/api/admin/maintenance/snapshots/summary').catch(() => null),
      ]);
      setOverview(res.overview);
      if (snapRes?.summary) {
        setSnapshotSummary(snapRes.summary);
      }
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat ringkasan data backup.',
      });
    } finally {
      setLoadingOverview(false);
    }
  };

  const loadAuditLogs = async () => {
    setLoadingLogs(true);
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      params.set('limit', '250');
      const res = await apiFetch<{ logs: AuditLogRecord[] }>(
        `/api/admin/audit-logs?${params.toString()}`
      );
      setLogs(res.logs || []);
    } catch {
      // handled silently
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    void loadOverview();
    void loadAuditLogs();
  }, []);

  useEffect(() => {
    if (activeTab === 'audit') {
      void loadAuditLogs();
    }
  }, [activeTab, categoryFilter, roleFilter]);

  const handleDownloadBackup = async () => {
    setExportingBackup(true);
    setBackupNotice(null);
    try {
      const res = await apiFetch<{ archive: Record<string, unknown> }>('/api/admin/backup/export');
      const prettyJson = JSON.stringify(res.archive, null, 2);
      const blob = new Blob([prettyJson], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const safeSchool = (branding.schoolName || 'sekolah')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-cbt-${safeSchool || 'sekolah'}-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setBackupNotice({
        type: 'success',
        text: 'File backup JSON terverifikasi SHA-256 berhasil diunduh. Simpan di penyimpanan aman panitia.',
      });
      await loadOverview();
      await loadAuditLogs();
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor arsip backup.',
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setBackupNotice(null);
    setValidationPreview(null);
    setUploadedArchive(null);
    setConfirmPhrase('');
    setUploadedFileName(file.name);
    setValidatingFile(true);

    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setValidationPreview({
          valid: false,
          schemaVersion: 0,
          exportedAt: '',
          schoolName: '',
          checksumVerified: false,
          checksum: '',
          counts: EMPTY_COUNTS,
          warnings: ['File bukan format JSON yang valid atau terpotong saat diunduh.'],
        });
        return;
      }

      const res = await apiFetch<{ preview: BackupValidationPreview }>(
        '/api/admin/backup/validate',
        {
          method: 'POST',
          body: JSON.stringify({ archive: parsed }),
        }
      );
      setValidationPreview(res.preview);
      if (res.preview.valid) {
        setUploadedArchive(parsed);
      }
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memvalidasi file backup.',
      });
    } finally {
      setValidatingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleExecuteRestore = async () => {
    if (!uploadedArchive || !validationPreview?.valid) return;
    if (confirmPhrase.trim().toUpperCase() !== 'PULIHKAN DATA') {
      setBackupNotice({
        type: 'error',
        text: 'Ketik persis PULIHKAN DATA pada kotak konfirmasi sebelum memulihkan database.',
      });
      return;
    }

    setRestoring(true);
    setBackupNotice(null);
    try {
      const res = await apiFetch<{
        restored: boolean;
        restoredAt: string;
        restoredCounts: BackupTableCounts;
        overview: BackupOverview;
        branding?: SchoolBranding;
      }>('/api/admin/backup/restore', {
        method: 'POST',
        body: JSON.stringify({
          archive: uploadedArchive,
          confirmPhrase: confirmPhrase.trim().toUpperCase(),
        }),
      });

      setUploadedArchive(null);
      setValidationPreview(null);
      setUploadedFileName('');
      setConfirmPhrase('');
      if (res.overview) setOverview(res.overview);
      setBackupNotice({
        type: 'success',
        text: `Pemulihan data selesai secara atomik (${res.restoredCounts.users} pengguna, ${res.restoredCounts.exams} ujian, ${res.restoredCounts.submissions} nilai). Snapshot keamanan sebelum restore tersimpan otomatis.`,
      });
      onDataRestored?.(res.branding);
      await loadAuditLogs();
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Pemulihan data gagal. Database tetap utuh.',
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleDownloadSnapshotsZip = async () => {
    setDownloadingSnapshots(true);
    setBackupNotice(null);
    try {
      const res = await apiFetch<{
        exportedAt: string;
        items: Array<{
          source: 'session' | 'proctoring_log';
          id: string;
          examTitle: string;
          studentName: string;
          studentClass: string;
          studentNisn: string;
          statusOrEvent: string;
          capturedAt: string;
          dataUrl: string;
        }>;
      }>('/api/admin/maintenance/snapshots/export');

      if (!res.items || res.items.length === 0) {
        setBackupNotice({
          type: 'error',
          text: 'Tidak ada snapshot kamera yang tersimpan di database saat ini.',
        });
        return;
      }

      const zip = new JSZip();
      const manifest: Array<Record<string, string>> = [];
      const sanitize = (s: string) =>
        s
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 40) || 'item';

      res.items.forEach((item, idx) => {
        const match = item.dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!match) return;
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const base64Data = match[2];
        const folder = item.source === 'session' ? 'sesi' : 'log_pelanggaran';
        const fileName = `${String(idx + 1).padStart(4, '0')}_${sanitize(item.studentClass)}_${sanitize(item.studentNisn || item.studentName)}_${sanitize(item.statusOrEvent)}.${ext}`;
        zip.file(`${folder}/${fileName}`, base64Data, { base64: true });
        manifest.push({
          file: `${folder}/${fileName}`,
          source: item.source,
          examTitle: item.examTitle,
          studentName: item.studentName,
          studentClass: item.studentClass,
          studentNisn: item.studentNisn,
          statusOrEvent: item.statusOrEvent,
          capturedAt: item.capturedAt,
        });
      });

      zip.file('manifest.json', JSON.stringify({ exportedAt: res.exportedAt, total: manifest.length, items: manifest }, null, 2));
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `snapshot-proctoring-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setBackupNotice({
        type: 'success',
        text: `Berhasil mengunduh arsip ${manifest.length} foto snapshot kamera (.zip). Anda kini dapat menghapus snapshot di database agar kinerja CBT tetap ringan.`,
      });
      await loadAuditLogs();
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh arsip snapshot kamera.',
      });
    } finally {
      setDownloadingSnapshots(false);
    }
  };

  const handleOptimizeDatabase = async (mode: 'old' | 'all' = 'old') => {
    if (
      mode === 'all' &&
      !window.confirm(
        'Hapus SEMUA foto snapshot kamera di database sekarang? Pastikan Anda sudah mengunduh arsip ZIP jika masih diperlukan.'
      )
    ) {
      return;
    }
    setOptimizingDb(true);
    setBackupNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        mode: 'old' | 'all';
        clearedSessionSnapshots: number;
        clearedLogSnapshots: number;
      }>('/api/admin/maintenance/optimize', {
        method: 'POST',
        body: JSON.stringify({ mode, retainDays: 7 }),
      });
      setBackupNotice({
        type: 'success',
        text:
          res.mode === 'all'
            ? `Seluruh snapshot berhasil dihapus (${res.clearedSessionSnapshots} snapshot sesi, ${res.clearedLogSnapshots} snapshot log) dan database telah dioptimalkan.`
            : `Optimasi database & WAL checkpoint selesai. Dibersihkan ${res.clearedSessionSnapshots} snapshot sesi selesai dan ${res.clearedLogSnapshots} snapshot log lama (>7 hari).`,
      });
      await loadOverview();
      await loadAuditLogs();
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengoptimalkan database.',
      });
    } finally {
      setOptimizingDb(false);
    }
  };

  const handleRollbackSafety = async () => {
    setRollingBack(true);
    setBackupNotice(null);
    try {
      const res = await apiFetch<{
        restored: boolean;
        restoredAt: string;
        restoredCounts: BackupTableCounts;
        overview: BackupOverview;
        branding?: SchoolBranding;
      }>('/api/admin/backup/rollback-safety', {
        method: 'POST',
      });
      setConfirmingRollback(false);
      if (res.overview) setOverview(res.overview);
      setBackupNotice({
        type: 'success',
        text: `Database dikembalikan ke snapshot keamanan sebelum restore (${res.restoredCounts.users} pengguna, ${res.restoredCounts.submissions} hasil nilai).`,
      });
      onDataRestored?.(res.branding);
      await loadAuditLogs();
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengembalikan snapshot keamanan.',
      });
    } finally {
      setRollingBack(false);
    }
  };

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return 'Belum tercatat';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-tab Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0F294D] tracking-tight">
            Backup Data & Audit Log Panitia
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600">
            Cadangkan seluruh data ujian sekolah dalam arsip terverifikasi SHA-256 dan pantau jejak tindakan panitia serta proktor ruang.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('backup')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <DatabaseBackup className="h-3.5 w-3.5" />
            Backup & Restore
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white text-[#0F294D] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Audit Log Panitia
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('reset');
              setResetNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'reset'
                ? 'bg-red-600 text-white shadow-xs'
                : 'text-red-600 hover:bg-red-50 hover:text-red-700'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Reset Database
          </button>
        </div>
      </div>

      {activeTab === 'backup' && (
        <div className="space-y-6">
          {backupNotice && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
                backupNotice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                  : 'border-red-200 bg-red-50 text-[#B91C1C]'
              }`}
            >
              {backupNotice.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{backupNotice.text}</span>
            </div>
          )}

          {/* GitHub Self-Update Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <RefreshCw className="h-4.5 w-4.5 text-[#1D4ED8]" />
                  <h2 className="font-display text-base font-bold text-[#0F294D]">
                    Pembaruan Aplikasi Mandiri (GitHub)
                  </h2>
                </div>
                <p className="text-xs text-slate-600">
                  Cek dan tarik pembaruan kode terbaru langsung dari repositori GitHub tanpa SSH manual (khusus server VPS).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={checkingUpdate || applyingUpdate}
                  onClick={() => void handleCheckSystemUpdate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {checkingUpdate ? 'Memeriksa...' : 'Cek Pembaruan'}
                </button>
                {updateStatus?.supported && (
                  <button
                    type="button"
                    disabled={applyingUpdate || checkingUpdate}
                    onClick={() => void handleApplySystemUpdate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6E] cursor-pointer disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {applyingUpdate ? 'Memperbarui & Build...' : 'Update dari GitHub'}
                  </button>
                )}
              </div>
            </div>

            {updateNotice && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                  updateNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                    : 'border-red-200 bg-red-50 text-[#B91C1C]'
                }`}
              >
                {updateNotice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{updateNotice.text}</span>
              </div>
            )}

            {updateStatus && (
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-xs space-y-1.5">
                {!updateStatus.supported ? (
                  <p className="text-slate-600">{updateStatus.reason}</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                      <span>
                        Versi:{' '}
                        <strong className="font-mono text-[#0F294D]">
                          v{updateStatus.appVersion || '1.0.0'}
                        </strong>
                      </span>
                      <span>
                        Commit Saat Ini:{' '}
                        <strong className="font-mono text-[#0F294D]">
                          {updateStatus.currentCommit || '-'}
                        </strong>
                      </span>
                      <span>
                        Branch: <strong className="font-mono">{updateStatus.branch || 'main'}</strong>
                      </span>
                      <span>
                        Status:{' '}
                        {updateStatus.behindCount && updateStatus.behindCount > 0 ? (
                          <strong className="text-amber-700">
                            Tersedia {updateStatus.behindCount} pembaruan baru
                          </strong>
                        ) : (
                          <strong className="text-[#15803D]">Sudah versi terbaru</strong>
                        )}
                      </span>
                    </div>
                    {updateStatus.note && (
                      <p className="text-amber-700">{updateStatus.note}</p>
                    )}
                    {updateStatus.pendingCommits && updateStatus.pendingCommits.length > 0 && (
                      <ul className="list-disc pl-5 font-mono text-[11px] text-slate-600 pt-1">
                        {updateStatus.pendingCommits.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    )}
                    {updateStatus.recentCommits && updateStatus.recentCommits.length > 0 && (
                      <div className="pt-2.5 mt-2 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#0F294D] mb-1">
                            Rollback ke Versi Sebelumnya (Jika Update Tidak Sesuai)
                          </p>
                          <select
                            value={selectedRollbackCommit}
                            onChange={(e) => setSelectedRollbackCommit(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-800"
                          >
                            {updateStatus.recentCommits.map((c) => (
                              <option key={c.hash} value={c.hash}>
                                {c.hash} ({c.date}) — {c.subject.slice(0, 65)}
                                {c.hash === updateStatus.lastPreviousCommit ? ' [Sebelum Update Terakhir]' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          disabled={rollingBackUpdate || applyingUpdate || !selectedRollbackCommit}
                          onClick={() => void handleRollbackSystemUpdate()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer disabled:opacity-50 shrink-0 self-end sm:self-auto"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {rollingBackUpdate ? 'Rollback & Build...' : 'Rollback Versi'}
                        </button>
                      </div>
                    )}
                    {updateStatus.changelog && (
                      <details className="pt-2 border-t border-slate-200/80">
                        <summary className="cursor-pointer font-semibold text-[#0F294D] hover:text-[#1D4ED8]">
                          Lihat Ringkasan Changelog Pembaruan
                        </summary>
                        <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-sans text-[11px] leading-relaxed text-slate-700">
                          {updateStatus.changelog}
                        </pre>
                      </details>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Export Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#1D4ED8]" />
                  <h2 className="font-display text-base font-bold text-[#0F294D]">
                    Cadangan Database Sekolah (JSON + SHA-256)
                  </h2>
                </div>
                <p className="text-xs text-slate-600 max-w-2xl">
                  Mencakup akun siswa/guru/admin, kelas & ruang ujian, bank soal, jadwal ujian, sesi aktif, nilai akhir, riwayat remedial, pengaturan white-label, dan audit log. Kunci privat kriptografi server dikecualikan demi keamanan.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  disabled={loadingOverview}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
                  Muat Ulang
                </button>
                <button
                  type="button"
                  onClick={() => void handleOptimizeDatabase('old')}
                  disabled={optimizingDb}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                >
                  <DatabaseBackup className="h-3.5 w-3.5" />
                  {optimizingDb ? 'Mengoptimalkan...' : 'Optimasi DB & Bersihkan Snapshot'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadBackup()}
                  disabled={exportingBackup}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {exportingBackup ? 'Menyiapkan Arsip...' : 'Unduh Backup Sekolah (.json)'}
                </button>
              </div>
            </div>

            {/* Table counts overview */}
            {overview && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    Sekolah: <strong className="text-slate-700">{overview.schoolName}</strong>
                  </span>
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      Backup Terakhir:{' '}
                      <strong className="font-mono tabular-nums text-slate-700">
                        {formatTimestamp(overview.lastBackupAt)}
                      </strong>
                    </span>
                    <span>
                      Restore Terakhir:{' '}
                      <strong className="font-mono tabular-nums text-slate-700">
                        {formatTimestamp(overview.lastRestoreAt)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {COUNT_LABELS.map((item) => (
                    <div
                      key={item.key}
                      className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-3"
                    >
                      <p className="text-[11px] font-medium text-slate-500 truncate">{item.label}</p>
                      <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F294D]">
                        {overview.counts[item.key].toLocaleString('id-ID')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Snapshot Management Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Camera className="h-4 w-4 text-[#1D4ED8]" />
                  <h2 className="font-display text-base font-bold text-[#0F294D]">
                    Manajemen Snapshot Kamera Proctoring
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Unduh arsip foto kamera pengawasan (.zip) lalu hapus snapshot dari SQLite agar ukuran database tetap ramping dan performa ribuan peserta tetap cepat.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownloadSnapshotsZip()}
                  disabled={downloadingSnapshots || (snapshotSummary?.totalCount ?? 0) === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {downloadingSnapshots ? 'Mengemas ZIP...' : 'Download Snapshot (.zip)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleOptimizeDatabase('old')}
                  disabled={optimizingDb}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Snapshot Lama (&gt;7 Hari)
                </button>
                <button
                  type="button"
                  onClick={() => void handleOptimizeDatabase('all')}
                  disabled={optimizingDb || (snapshotSummary?.totalCount ?? 0) === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-red-100 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Semua Snapshot
                </button>
              </div>
            </div>

            {snapshotSummary && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-100 pt-3 text-xs">
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5">
                  <p className="text-[11px] text-slate-500">Total Foto Snapshot</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#0F294D] tabular-nums">
                    {snapshotSummary.totalCount.toLocaleString('id-ID')} foto
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5">
                  <p className="text-[11px] text-slate-500">Rincian Sumber</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                    {snapshotSummary.sessionSnapshotsCount} sesi · {snapshotSummary.logSnapshotsCount} log pelanggaran
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5">
                  <p className="text-[11px] text-slate-500">Beban Ukuran di Database</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#0F294D] tabular-nums">
                    {snapshotSummary.totalBytes >= 1024 * 1024
                      ? `${(snapshotSummary.totalBytes / (1024 * 1024)).toFixed(2)} MB`
                      : `${Math.round(snapshotSummary.totalBytes / 1024)} KB`}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Restore Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F294D]">
                  Pulihkan Data dari File Backup (Restore Atomik)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Unggah file backup `.json` untuk pratinjau validasi checksum SHA-256 sebelum mengganti isi database. Sistem otomatis membuat snapshot cadangan pra-restore sebelum menulis data baru.
                </p>
              </div>

              <div className="shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleFileSelected(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={validatingFile}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" />
                  {validatingFile ? 'Memvalidasi File...' : 'Pilih File Backup (.json)'}
                </button>
              </div>
            </div>

            {validationPreview && (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Pratinjau File: <span className="font-mono">{uploadedFileName}</span>
                    </p>
                    {validationPreview.exportedAt && (
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Sekolah: <strong>{validationPreview.schoolName || '-'}</strong> · Dibuat{' '}
                        <span className="font-mono tabular-nums">
                          {formatTimestamp(validationPreview.exportedAt)}
                        </span>{' '}
                        · Skema v{validationPreview.schemaVersion}
                      </p>
                    )}
                    {validationPreview.checksum && (
                      <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                        SHA-256: {validationPreview.checksum.slice(0, 24)}...
                      </p>
                    )}
                  </div>
                  <span
                    className={`text-xs font-bold ${
                      validationPreview.valid && validationPreview.checksumVerified
                        ? 'text-[#15803D]'
                        : 'text-[#B91C1C]'
                    }`}
                  >
                    {validationPreview.valid && validationPreview.checksumVerified
                      ? 'Verifikasi SHA-256 Valid · Siap Dipulihkan'
                      : 'Validasi Gagal · Tidak Dapat Dipulihkan'}
                  </span>
                </div>

                {validationPreview.warnings.length > 0 && (
                  <div
                    className={`rounded-lg border p-3 space-y-1 text-xs ${
                      validationPreview.valid
                        ? 'border-amber-200 bg-amber-50 text-[#B45309]'
                        : 'border-red-200 bg-red-50 text-[#B91C1C]'
                    }`}
                  >
                    {validationPreview.warnings.map((warn, i) => (
                      <p key={i}>• {warn}</p>
                    ))}
                  </div>
                )}

                {validationPreview.valid && (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      {COUNT_LABELS.map((item) => (
                        <div
                          key={item.key}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                        >
                          <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                          <p className="font-mono text-sm font-bold tabular-nums text-[#0F294D]">
                            {validationPreview.counts[item.key].toLocaleString('id-ID')}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-red-200 bg-white p-4 space-y-3">
                      <p className="text-xs text-slate-700 leading-relaxed">
                        <strong>Perhatian:</strong> Pemulihan akan mengganti seluruh data saat ini dengan isi arsip backup di atas. Ketik{' '}
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-[#B91C1C]">
                          PULIHKAN DATA
                        </code>{' '}
                        untuk mengonfirmasi.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <input
                          type="text"
                          value={confirmPhrase}
                          onChange={(e) => setConfirmPhrase(e.target.value)}
                          placeholder="Ketik PULIHKAN DATA"
                          className="w-full sm:max-w-xs rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-[#B91C1C] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleExecuteRestore()}
                          disabled={
                            restoring || confirmPhrase.trim().toUpperCase() !== 'PULIHKAN DATA'
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#B91C1C] px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer disabled:opacity-50"
                        >
                          <DatabaseBackup className="h-3.5 w-3.5" />
                          {restoring ? 'Memulihkan Database...' : 'Pulihkan Data Sekolah Sekarang'}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Pre-Restore Safety Snapshot Rollback */}
            {overview?.hasPreRestoreSafetySnapshot && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  <p className="font-bold text-[#0F294D]">
                    Snapshot Keamanan Pra-Restore Tersedia
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    Database sebelum restore terakhir tersimpan otomatis (Restore terakhir:{' '}
                    <span className="font-mono tabular-nums font-semibold">
                      {formatTimestamp(overview.lastRestoreAt)}
                    </span>
                    ).
                  </p>
                </div>

                {!confirmingRollback ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingRollback(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#B45309] hover:bg-amber-50 self-start sm:self-auto cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Kembalikan Snapshot Pra-Restore
                  </button>
                ) : (
                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setConfirmingRollback(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={rollingBack}
                      onClick={() => void handleRollbackSafety()}
                      className="rounded-lg bg-[#B45309] px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 cursor-pointer disabled:opacity-60"
                    >
                      {rollingBack ? 'Mengembalikan...' : 'Ya, Rollback Sekarang'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          {/* Filter & Export Controls */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <div>
                <label htmlFor="audit-search" className="block text-[11px] font-semibold text-slate-500">
                  Cari Pelaku / Sasaran / Tindakan
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    id="audit-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadAuditLogs();
                    }}
                    placeholder="Contoh: Ruang 01, Remedial, Admin..."
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="audit-category" className="block text-[11px] font-semibold text-slate-500">
                  Kategori Aksi
                </label>
                <select
                  id="audit-category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                >
                  <option value="all">Semua Kategori</option>
                  {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="audit-role" className="block text-[11px] font-semibold text-slate-500">
                  Peran Pelaku
                </label>
                <select
                  id="audit-role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                >
                  <option value="all">Semua Peran</option>
                  <option value="admin">Admin / Panitia</option>
                  <option value="teacher">Guru / Proktor</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadAuditLogs()}
                disabled={loadingLogs}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                Terapkan
              </button>
              <button
                type="button"
                onClick={() => exportAuditLogsToExcel(logs)}
                disabled={logs.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#15803D] hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Ekspor Log Excel ({logs.length})
              </button>
            </div>
          </div>

          {/* Audit Table */}
          {logs.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-10 text-center text-xs text-slate-500">
              {loadingLogs
                ? 'Memuat catatan audit panitia...'
                : 'Belum ada catatan audit yang sesuai dengan filter.'}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-3.5 py-2.5">Waktu</th>
                      <th className="px-3.5 py-2.5">Pelaku</th>
                      <th className="px-3.5 py-2.5">Kategori</th>
                      <th className="px-3.5 py-2.5">Tindakan & Sasaran</th>
                      <th className="px-3.5 py-2.5">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-3 font-mono text-[11px] tabular-nums text-slate-600 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <p className="font-semibold text-slate-900">{log.actorName}</p>
                          <p className="text-[11px] text-slate-500">
                            {log.actorRole === 'admin' ? 'Admin / Panitia' : 'Guru / Proktor'}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 whitespace-nowrap">
                          <span className="font-semibold text-[#0F294D]">
                            {CATEGORY_LABELS[log.category] || log.category}
                          </span>
                        </td>
                        <td className="px-3.5 py-3">
                          <p className="font-semibold text-slate-800">{log.action}</p>
                          {log.targetLabel && (
                            <p className="text-[11px] text-slate-500">Sasaran: {log.targetLabel}</p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-[11px] text-slate-600 max-w-[280px] break-words">
                          {summarizeDetails(log.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden space-y-2.5">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0F294D]">
                        {CATEGORY_LABELS[log.category] || log.category}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {formatTimestamp(log.createdAt)}
                      </span>
                    </div>
                    <p className="font-semibold text-slate-900">
                      {log.actorName}{' '}
                      <span className="font-normal text-slate-500">
                        ({log.actorRole === 'admin' ? 'Admin' : 'Guru'})
                      </span>
                    </p>
                    <p className="font-medium text-slate-800">{log.action}</p>
                    {log.targetLabel && (
                      <p className="text-[11px] text-slate-600">Sasaran: {log.targetLabel}</p>
                    )}
                    <p className="text-[11px] text-slate-500 break-words">
                      {summarizeDetails(log.details)}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'reset' && (
        <div className="space-y-6">
          {resetNotice && (
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
                resetNotice.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                  : 'border-red-200 bg-red-50 text-[#B91C1C]'
              }`}
            >
              {resetNotice.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{resetNotice.text}</span>
            </div>
          )}

          <div className="rounded-xl border border-red-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-red-50 p-2.5 text-red-600 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-red-700">
                  Mulai Data dari Awal / Hapus Database
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                  Tindakan ini akan menghapus seluruh data operasional secara permanen — termasuk akun siswa dan guru, kelas, bank soal, jadwal ujian, sesi aktif, hasil nilai, arsip remedial, log pengawasan, serta pengaturan sekolah. Setelah reset, sistem hanya akan menyisakan akun admin default (username:{' '}
                  <span className="font-mono font-semibold text-slate-900">admin</span>, kata sandi:{' '}
                  <span className="font-mono font-semibold text-slate-900">admin123</span>).
                </p>
              </div>
            </div>

            {overview && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">
                  Ringkasan data saat ini yang akan dihapus:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {COUNT_LABELS.map((item) => (
                    <div
                      key={item.key}
                      className="rounded-md border border-slate-200 bg-white px-3 py-2"
                    >
                      <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
                      <p className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {overview.counts[item.key] ?? 0}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
              <span className="font-semibold">Saran keamanan:</span> Sebelum menghapus database, unduh cadangan data di tab{' '}
              <button
                type="button"
                onClick={() => setActiveTab('backup')}
                className="font-semibold underline hover:text-amber-700 cursor-pointer"
              >
                Backup & Restore
              </button>{' '}
              terlebih dahulu jika sewaktu-waktu data masih diperlukan.
            </div>

            <div className="space-y-3 pt-1 max-w-md">
              <label
                htmlFor="reset-confirm-phrase"
                className="block text-xs font-semibold text-slate-700"
              >
                Ketik <span className="font-mono text-red-700">HAPUS DATABASE</span> untuk mengonfirmasi:
              </label>
              <input
                id="reset-confirm-phrase"
                type="text"
                value={resetConfirmPhrase}
                onChange={(e) => setResetConfirmPhrase(e.target.value)}
                placeholder="HAPUS DATABASE"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleResetDatabase()}
                disabled={
                  resettingDb || resetConfirmPhrase.trim().toUpperCase() !== 'HAPUS DATABASE'
                }
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {resettingDb ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {resettingDb ? 'Menghapus & Mengatur Ulang...' : 'Hapus Database & Mulai dari Awal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
