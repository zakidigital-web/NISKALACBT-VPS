import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Monitor,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { ExamBrowserConfig, SchoolBranding } from '../types/cbt';

interface AdminExamBrowserCenterProps {
  branding: SchoolBranding;
}

const DEFAULT_CONFIG: ExamBrowserConfig = {
  enabled: true,
  serverUrl: '',
  kioskPin: '202699',
  blockScreenshot: true,
  lockTaskMode: true,
  blockStatusBar: true,
  requireExamBrowser: false,
  androidApkUrl: '',
  windowsExeUrl: '',
};

export const AdminExamBrowserCenter: React.FC<AdminExamBrowserCenterProps> = ({ branding }) => {
  const [config, setConfig] = useState<ExamBrowserConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedDeepLink, setCopiedDeepLink] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://cbt.sekolah.sch.id';

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ config: ExamBrowserConfig }>('/api/admin/exambrowser/config');
      setConfig({
        ...DEFAULT_CONFIG,
        ...res.config,
        serverUrl: res.config.serverUrl || originUrl,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat konfigurasi Exam Browser.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const effectiveServerUrl = (config.serverUrl || originUrl).replace(/\/+$/, '');
  const configEndpointUrl = `${effectiveServerUrl}/api/exambrowser/config.niskala`;
  const deepLinkUrl = `niskalacbt://connect?config=${encodeURIComponent(configEndpointUrl)}`;

  useEffect(() => {
    if (!effectiveServerUrl) return;
    const qrPayload = JSON.stringify({
      schema: 'niskala-exambrowser/v1',
      serverUrl: effectiveServerUrl,
      configUrl: configEndpointUrl,
      schoolName: branding.schoolName,
    });
    void QRCode.toDataURL(qrPayload, { width: 240, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [effectiveServerUrl, configEndpointUrl, branding.schoolName]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ config: ExamBrowserConfig }>('/api/admin/exambrowser/config', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
      setConfig(res.config);
      setNotice({
        type: 'success',
        text: 'Konfigurasi Exam Browser & Kiosk berhasil disimpan. QR Code & file .niskala-cbt.json langsung diperbarui.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyDeepLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(deepLinkUrl);
      setCopiedDeepLink(true);
      window.setTimeout(() => setCopiedDeepLink(false), 1800);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#1D4ED8]">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0F294D]">
                Distribusi &amp; Konfigurasi Exam Browser (Opsi 1 — Ringan di VPS)
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                Distribusikan aplikasi Exam Browser Android/Desktop berbasis template prebuilt dengan QR Code &amp; file konfigurasi sekolah otomatis tanpa membebani CPU/RAM VPS.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer self-start"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
              : 'border-red-200 bg-red-50 text-[#B91C1C]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Configuration Form */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-[#0F294D]">
              Pengaturan Server &amp; Kebijakan Kiosk
            </h2>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig((p) => ({ ...p, enabled: e.target.checked }))}
                className="h-4 w-4 accent-[#1D4ED8]"
              />
              Aktifkan Distribusi Exam Browser
            </label>
          </div>

          <div className="space-y-3.5 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-slate-700">
                  Alamat Server CBT (Domain / IP LAN)
                </label>
                <button
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, serverUrl: originUrl }))}
                  className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Pakai Alamat Saat Ini ({originUrl})
                </button>
              </div>
              <input
                type="url"
                value={config.serverUrl}
                onChange={(e) => setConfig((p) => ({ ...p, serverUrl: e.target.value }))}
                placeholder="https://cbt.sekolah.sch.id"
                required
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                PIN Keluar Mode Kiosk (Khusus Proktor / Pengawas)
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={config.kioskPin}
                  onChange={(e) => setConfig((p) => ({ ...p, kioskPin: e.target.value }))}
                  placeholder="Contoh: 202699"
                  required
                  className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
              <p className="font-bold text-[#0F294D]">Kebijakan Keamanan Perangkat</p>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.blockScreenshot}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, blockScreenshot: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                />
                <span>
                  <strong className="text-slate-900">
                    Blokir Screenshot &amp; Rekam Layar (FLAG_SECURE)
                  </strong>
                  <span className="block text-[11px] text-slate-500">
                    Mencegah tangkapan layar pada aplikasi Android &amp; Windows Exam Browser.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.blockStatusBar}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, blockStatusBar: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                />
                <span>
                  <strong className="text-slate-900">
                    Blokir Swipe Status Bar &amp; Notifikasi
                  </strong>
                  <span className="block text-[11px] text-slate-500">
                    Menyembunyikan bilah status OS dan menahan fokus jendela ujian secara penuh.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.lockTaskMode}
                  onChange={(e) => setConfig((p) => ({ ...p, lockTaskMode: e.target.checked }))}
                  className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                />
                <span>
                  <strong className="text-slate-900">
                    Kunci Layar Penuh / Lock Task Mode
                  </strong>
                  <span className="block text-[11px] text-slate-500">
                    Mengunci tombol Home/Recent Apps hingga pengawas memasukkan PIN Kiosk.
                  </span>
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Link Download APK Android (Opsional)
                </label>
                <input
                  type="url"
                  value={config.androidApkUrl}
                  onChange={(e) => setConfig((p) => ({ ...p, androidApkUrl: e.target.value }))}
                  placeholder="https://.../niskala-exambrowser.apk"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Link Download Windows/Linux EXE (Opsional)
                </label>
                <input
                  type="url"
                  value={config.windowsExeUrl}
                  onChange={(e) => setConfig((p) => ({ ...p, windowsExeUrl: e.target.value }))}
                  placeholder="https://.../niskala-exambrowser-setup.exe"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F294D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}
            </button>
          </div>
        </form>

        {/* Right: QR Distribution & Prebuilt Package Guide */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-xs text-center">
            <div className="flex items-center justify-center gap-2 text-sm font-bold text-[#0F294D]">
              <QrCode className="h-4 w-4 text-[#1D4ED8]" />
              QR Code Konfigurasi Exam Browser
            </div>
            <p className="text-xs text-slate-600">
              Siswa cukup membuka aplikasi <strong>Niskala Exam Browser</strong> lalu pindai QR Code ini untuk otomatis terhubung ke{' '}
              <span className="font-mono font-semibold text-[#0F294D]">{effectiveServerUrl}</span>.
            </p>
            {qrDataUrl && (
              <div className="mx-auto inline-block rounded-xl border border-slate-200 bg-white p-3">
                <img src={qrDataUrl} alt="QR Konfigurasi Exam Browser" className="h-48 w-48" />
              </div>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <a
                href="/api/exambrowser/config.niskala"
                download="niskala-exambrowser.niskala-cbt.json"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <Download className="h-4 w-4" />
                Unduh File Config (.niskala-cbt.json)
              </a>
              <button
                type="button"
                onClick={handleCopyDeepLink}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {copiedDeepLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedDeepLink ? 'Deep Link Disalin' : 'Salin Deep Link (niskalacbt://)'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs text-xs">
            <div className="flex items-center gap-2 font-bold text-[#0F294D]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Panduan Build Template Prebuilt (Sekali Saja)
            </div>
            <p className="text-slate-600 leading-relaxed">
              Source template resmi sudah tersedia di folder{' '}
              <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">exam-browser/</code>{' '}
              pada repositori:
            </p>
            <ul className="space-y-1.5 text-slate-600 list-disc pl-4">
              <li>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <Monitor className="h-3.5 w-3.5" /> Desktop (Windows/Linux):
                </span>{' '}
                Buka <code className="font-mono">exam-browser/desktop</code> lalu jalankan{' '}
                <code className="font-mono">npm install &amp;&amp; npm run build</code>.
              </li>
              <li>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <Smartphone className="h-3.5 w-3.5" /> Android (APK):
                </span>{' '}
                Gunakan starter <code className="font-mono">exam-browser/android/MainActivity.kt</code>{' '}
                di Android Studio untuk menghasilkan APK universal sekolah Anda.
              </li>
            </ul>
            {(config.androidApkUrl || config.windowsExeUrl) && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                {config.androidApkUrl && (
                  <a
                    href={config.androidApkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-[#15803D]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Download APK
                  </a>
                )}
                {config.windowsExeUrl && (
                  <a
                    href={config.windowsExeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-[#1D4ED8]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Download Desktop EXE
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminExamBrowserCenter;
