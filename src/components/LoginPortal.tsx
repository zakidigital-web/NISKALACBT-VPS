import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ShieldCheck,
  QrCode,
  KeyRound,
  GraduationCap,
  BookOpenCheck,
  BookMarked,
  MonitorCheck,
  ArrowRight,
  Lock,
  WifiOff,
  Camera,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/apiClient';
import { requestCameraStream } from '../lib/cameraHelper';
import { tryGetBrowserGeolocation } from '../lib/geoHelper';
import { DEFAULT_SCHOOL_BRANDING, getBrandingBackgroundStyle } from '../lib/brandingDefaults';
import { PWAInstallButton } from './PWAInstallButton';
import { CbtStepByStepGuide } from './CbtStepByStepGuide';
import type { SchoolBranding, UserProfile, UserRole } from '../types/cbt';

interface LoginPortalProps {
  branding?: SchoolBranding;
  onLoginSuccess: (token: string, user: UserProfile) => void;
}

export const LoginPortal: React.FC<LoginPortalProps> = ({
  branding = DEFAULT_SCHOOL_BRANDING,
  onLoginSuccess,
}) => {
  const [mode, setMode] = useState<'credentials' | 'qr'>('credentials');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [qrCodeToken, setQrCodeToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Camera & Photo QR Scanner state
  const [scanningCamera, setScanningCamera] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraCaptureInputRef = useRef<HTMLInputElement | null>(null);

  const stopCameraScan = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanningCamera(false);
  };

  useEffect(() => {
    return () => stopCameraScan();
  }, []);

  const loginWithQrToken = async (rawToken: string) => {
    const clean = rawToken.trim();
    if (!clean) return;
    setQrCodeToken(clean);
    setError(null);
    setLoading(true);
    try {
      const location = await tryGetBrowserGeolocation(branding.geofenceEnabled ? 6000 : 2000);
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ qrCodeToken: clean, location }),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kode QR tidak terdaftar dalam sistem.');
    } finally {
      setLoading(false);
    }
  };

  const startCameraScan = async () => {
    setError(null);
    const camResult = await requestCameraStream({ facingMode: 'environment' });
    if (!camResult.stream) {
      if (camResult.isInsecureContext && cameraCaptureInputRef.current) {
        // On non-HTTPS Wi-Fi LAN (e.g. http://192.168.x.x), trigger native camera capture fallback
        setError(
          'Kamera live diblokir browser pada koneksi HTTP LAN. Membuka kamera foto langsung — atau gunakan tombol Upload Foto QR.'
        );
        cameraCaptureInputRef.current.click();
        return;
      }
      setError(
        camResult.errorMessage ||
          'Kamera tidak tersedia pada peramban ini. Gunakan Upload Foto QR atau ketik kode QR.'
      );
      return;
    }

    try {
      streamRef.current = camResult.stream;
      setScanningCamera(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = camResult.stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      const canvas = document.createElement('canvas');
      scanTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || video.videoWidth === 0) return;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, canvas.width, canvas.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (decoded?.data) {
          stopCameraScan();
          void loginWithQrToken(decoded.data);
        }
      }, 250);
    } catch {
      setError('Gagal memulai pratinjau kamera. Gunakan Potret Kamera HP atau Upload Foto QR.');
      stopCameraScan();
    }
  };

  const handleUploadQrPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    try {
      const img = new Image();
      const url = URL.createObjectURL(file);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Gagal memuat gambar QR.'));
        img.src = url;
      });
      const rawWidth = img.naturalWidth || img.width;
      const rawHeight = img.naturalHeight || img.height;
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(rawWidth, rawHeight, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(rawWidth * scale));
      canvas.height = Math.max(1, Math.round(rawHeight * scale));
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) {
        setError('Gagal memproses gambar QR.');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!decoded?.data) {
        setError('QR Code tidak terbaca dari foto tersebut. Pastikan gambar QR jelas dan tidak terpotong.');
        return;
      }
      await loginWithQrToken(decoded.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca foto QR.');
    }
  };

  useEffect(() => {
    setImgFailed(false);
  }, [branding.loginHeroImageUrl]);

  useEffect(() => {
    setLogoFailed(false);
  }, [branding.schoolLogoUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const location = await tryGetBrowserGeolocation(branding.geofenceEnabled ? 6000 : 2000);
      const body =
        mode === 'qr'
          ? { qrCodeToken: qrCodeToken.trim(), location }
          : { username: username.trim(), password, location };
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (demoRole: UserRole) => {
    setError(null);
    setLoading(true);
    try {
      const location =
        demoRole === 'student'
          ? await tryGetBrowserGeolocation(branding.geofenceEnabled ? 6000 : 2000)
          : null;
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ demoRole, location }),
      });
      setAuthToken(res.token);
      onLoginSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan akun demo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={getBrandingBackgroundStyle(branding)}>
      {/* Top Bar Contract: 3 clean zones */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div
              className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg text-white shrink-0"
              style={
                !branding.schoolLogoUrl || logoFailed
                  ? { backgroundColor: branding.primaryColor }
                  : undefined
              }
            >
              {branding.schoolLogoUrl && !logoFailed ? (
                <img
                  src={branding.schoolLogoUrl}
                  alt={`Logo ${branding.schoolName}`}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-full w-full object-contain"
                />
              ) : (
                <ShieldCheck className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="leading-tight">
              <span
                className="block font-display text-base sm:text-lg font-bold tracking-tight"
                style={{ color: branding.primaryColor }}
              >
                {branding.appName}
              </span>
              {branding.schoolName && (
                <span className="hidden sm:block text-[11px] font-medium text-slate-500">
                  {branding.schoolName}
                </span>
              )}
            </div>
          </div>

          <div className="flex w-full sm:w-auto items-center gap-2 sm:gap-2.5 shrink-0">
            {branding.leaderboardPageEnabled !== false && (
              <a
                href="/leaderboard"
                className="inline-flex min-h-[36px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 sm:px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>Leaderboard</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="inline-flex min-h-[36px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" style={{ color: branding.accentColor }} />
              <span>Panduan<span className="hidden sm:inline"> CBT</span></span>
            </button>
            <PWAInstallButton className="flex-1 sm:flex-initial" />
            {branding.showDemoAccounts && (
              <button
                type="button"
                onClick={() => handleDemoLogin('student')}
                disabled={loading}
                style={{ backgroundColor: branding.accentColor }}
                className="inline-flex min-h-[36px] flex-1 sm:flex-initial items-center justify-center rounded-lg px-2.5 sm:px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <span><span className="hidden sm:inline">Mulai </span>Uji Coba</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Two-Column Academic Split */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-12 items-stretch gap-8 px-6 py-8 lg:py-12">
        {/* Left Auth Column */}
        <section className="lg:col-span-5 flex flex-col justify-center">
          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <p className="text-xs font-semibold" style={{ color: branding.accentColor }}>
              {branding.schoolSubtitle || `${branding.schoolName} · TA ${branding.academicYear}`}
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {branding.loginFormTitle}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {branding.loginFormSubtitle}
            </p>

            {/* Interactive Segmented Mode Tabs */}
            <div className="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('credentials');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'credentials'
                    ? 'bg-white text-[#0F294D] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                NISN / NIP
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('qr');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'qr'
                    ? 'bg-white text-[#0F294D] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <QrCode className="h-3.5 w-3.5" />
                Kartu Peserta QR
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'credentials' ? (
                <>
                  <div>
                    <label
                      htmlFor="login-username"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      NISN Siswa / NIP Guru / ID Proktor
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Contoh: 0091234561, guru01, atau admin"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kata Sandi
                    </label>
                    <input
                      id="login-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi akun"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                      required
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="login-qr"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kode QR Kartu Peserta
                    </label>
                    <input
                      id="login-qr"
                      type="text"
                      value={qrCodeToken}
                      onChange={(e) => setQrCodeToken(e.target.value)}
                      placeholder="Contoh: QR-SMP-IXA-01"
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => (scanningCamera ? stopCameraScan() : void startCameraScan())}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        scanningCamera
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-blue-200 bg-blue-50/70 text-[#1D4ED8] hover:bg-blue-100'
                      }`}
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {scanningCamera ? 'Tutup Kamera' : 'Scan Live'}
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraCaptureInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Potret QR (HP)
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Foto
                    </button>
                    <input
                      ref={cameraCaptureInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleUploadQrPhoto}
                      className="hidden"
                    />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadQrPhoto}
                      className="hidden"
                    />
                  </div>

                  {scanningCamera && (
                    <div className="overflow-hidden rounded-lg border border-blue-200 bg-black">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full max-h-52 object-cover"
                      />
                      <p className="bg-slate-900 px-3 py-1.5 text-[11px] text-slate-200 text-center">
                        Arahkan QR Code Kartu Peserta ke depan kamera...
                      </p>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500">
                    Scan langsung dari kamera atau unggah foto Kartu QR untuk masuk otomatis.
                  </p>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: branding.primaryColor }}
                className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white hover:opacity-92 transition-opacity cursor-pointer disabled:opacity-60"
              >
                {loading ? 'Memverifikasi Sesi...' : 'Masuk ke Portal'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {/* Divider & Optional Demo Accounts */}
            {branding.showDemoAccounts && (
              <div className="mt-6 border-t border-slate-200 pt-5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Akses Cepat Akun Demo Siap Pakai</span>
                  <span>1 Klik</span>
                </div>

                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleDemoLogin('student')}
                    disabled={loading}
                    className="flex flex-col items-start rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-left hover:border-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                  >
                    <GraduationCap className="h-4 w-4" style={{ color: branding.accentColor }} />
                    <span className="mt-2 text-xs font-semibold text-slate-900 whitespace-nowrap">
                      Siswa Kelas IX
                    </span>
                    <span className="text-[11px] text-slate-500 truncate w-full">Alya Putri · IX-A</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoLogin('teacher')}
                    disabled={loading}
                    className="flex flex-col items-start rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-left hover:border-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                  >
                    <BookOpenCheck className="h-4 w-4" style={{ color: branding.accentColor }} />
                    <span className="mt-2 text-xs font-semibold text-slate-900 whitespace-nowrap">
                      Guru Mapel
                    </span>
                    <span className="text-[11px] text-slate-500 truncate w-full">Ratna Sari, S.Pd.</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDemoLogin('admin')}
                    disabled={loading}
                    className="flex flex-col items-start rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-left hover:border-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                  >
                    <MonitorCheck className="h-4 w-4" style={{ color: branding.accentColor }} />
                    <span className="mt-2 text-xs font-semibold text-slate-900 whitespace-nowrap">
                      Admin & Proktor
                    </span>
                    <span className="text-[11px] text-slate-500 truncate w-full">
                      {branding.demoAdminName || 'Admin Utama'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right Editorial Academic Showcase */}
        <section className="lg:col-span-7 flex flex-col">
          <div
            className="relative flex flex-1 flex-col justify-end min-h-[360px] sm:min-h-[440px] overflow-hidden rounded-xl border border-slate-200"
            style={{ backgroundColor: branding.primaryColor }}
          >
            {branding.loginHeroImageUrl && !imgFailed ? (
              <img
                src={branding.loginHeroImageUrl}
                alt={`Suasana ujian CBT ${branding.schoolName}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div
                className="absolute inset-0 flex h-full w-full items-center justify-center p-8 text-white"
                style={{
                  background: `linear-gradient(135deg, ${branding.primaryColor}, ${branding.accentColor})`,
                }}
              >
                <ShieldCheck className="h-20 w-20 opacity-30" />
              </div>
            )}

            {/* Measured dark contrast scrim (>= 4.5:1) */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/95 via-[#0F172A]/65 to-[#0F172A]/20" />

            <div className="relative z-10 mt-auto p-5 sm:p-8 text-white">
              <p className="text-xs font-medium text-blue-200">
                {branding.loginSubheadline}
              </p>
              <h2 className="mt-1.5 text-xl sm:text-2xl font-bold leading-snug">
                {branding.loginHeadline}
              </h2>
              {branding.schoolAddress && (
                <p className="mt-1.5 text-xs text-slate-200/90">
                  {branding.schoolName} · {branding.schoolAddress}
                </p>
              )}

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-white/20 pt-5 text-xs">
                <div className="flex items-start gap-2.5">
                  <Camera className="h-4 w-4 text-blue-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-white">AI Proctoring Akurat</p>
                    <p className="mt-0.5 text-slate-200">
                      Analisis kamera real-time dengan kunci otomatis di pelanggaran ke-3.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <WifiOff className="h-4 w-4 text-blue-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-white">Mode Offline & Auto-Sync</p>
                    <p className="mt-0.5 text-slate-200">
                      Tetap lancar di jaringan tidak stabil dan otomatis tersinkron saat pulih.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Lock className="h-4 w-4 text-blue-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-white">E2EE RSA-2048 + AES-GCM</p>
                    <p className="mt-0.5 text-slate-200">
                      Seluruh transmisi jawaban terenkripsi penuh dengan sidik SHA-256.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/80 bg-white/70 py-3 px-4 text-center text-xs text-slate-500">
        <span>{branding.appName}</span>
        {branding.showCreatedBy !== false && (
          <>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>
              created by{' '}
              <a
                href="https://zakidigital.web.id"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#0F294D] hover:text-[#1D4ED8] hover:underline"
              >
                zakidigital.web.id
              </a>
            </span>
          </>
        )}
      </footer>

      {/* Step-by-Step Operational Guide Modal */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#0F294D]">
                Panduan Operasional {branding.appName}
              </span>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Tutup
              </button>
            </div>
            <CbtStepByStepGuide defaultRole="cross_grade" />
          </div>
        </div>
      )}
    </div>
  );
};

