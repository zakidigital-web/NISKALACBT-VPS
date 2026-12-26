import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  MapPin,
  Palette,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserCog,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  BG_PATTERN_OPTIONS,
  BRAND_COLOR_PRESETS,
  DEFAULT_LOGIN_HERO_IMAGE,
  compressImageFileToDataUrl,
  getBrandingBackgroundStyle,
} from '../lib/brandingDefaults';
import type { SchoolBranding, UserProfile } from '../types/cbt';

interface AdminBrandingSettingsProps {
  branding: SchoolBranding;
  currentUser: UserProfile;
  onBrandingUpdated: (next: SchoolBranding) => void;
  onCurrentUserUpdated: (next: UserProfile) => void;
}

export const AdminBrandingSettings: React.FC<AdminBrandingSettingsProps> = ({
  branding,
  currentUser,
  onBrandingUpdated,
  onCurrentUserUpdated,
}) => {
  const [form, setForm] = useState<SchoolBranding>(branding);
  const [savingBranding, setSavingBranding] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<{
    identity: boolean;
    media: boolean;
    theme: boolean;
    profile: boolean;
  }>({
    identity: true,
    media: false,
    theme: false,
    profile: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllSections = (open: boolean) => {
    setOpenSections({ identity: open, media: open, theme: open, profile: open });
  };

  // Active Admin Profile Form
  const [adminName, setAdminName] = useState(currentUser.name);
  const [adminUsername, setAdminUsername] = useState(currentUser.username);
  const [adminNip, setAdminNip] = useState(currentUser.nisnOrNip);
  const [adminRoom, setAdminRoom] = useState(currentUser.room || 'Ruang Server Utama');
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [detectedClientIp, setDetectedClientIp] = useState<string>('');
  const [locatingGps, setLocatingGps] = useState(false);

  useEffect(() => {
    void apiFetch<{ clientIp?: string }>('/api/branding')
      .then((res) => {
        if (res.clientIp) setDetectedClientIp(res.clientIp);
      })
      .catch(() => {});
  }, []);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Browser tidak mendukung fitur GPS/Geolokasi.');
      return;
    }
    setLocatingGps(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          geofenceLat: Number(pos.coords.latitude.toFixed(6)),
          geofenceLng: Number(pos.coords.longitude.toFixed(6)),
        }));
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        setErrorMsg(`Gagal mengambil lokasi GPS: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  useEffect(() => {
    setForm(branding);
  }, [branding]);

  useEffect(() => {
    setAdminName(currentUser.name);
    setAdminUsername(currentUser.username);
    setAdminNip(currentUser.nisnOrNip);
    setAdminRoom(currentUser.room || 'Ruang Server Utama');
  }, [currentUser]);

  const updateField = <K extends keyof SchoolBranding>(key: K, value: SchoolBranding[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    setErrorMsg(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 360, 360, 0.9, true);
      updateField('schoolLogoUrl', dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses file logo sekolah.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleHeroFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingHero(true);
    setErrorMsg(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1440, 960, 0.84, false);
      updateField('loginHeroImageUrl', dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar depan login.');
    } finally {
      setUploadingHero(false);
    }
  };

  const handleSaveBranding = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!form.appName.trim() || !form.schoolName.trim()) {
      setErrorMsg('Nama Aplikasi dan Nama Sekolah wajib diisi sebelum menyimpan.');
      return;
    }
    setSavingBranding(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ branding: SchoolBranding }>('/api/branding', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      onBrandingUpdated(res.branding);
      setStatusMsg(
        'Identitas sekolah (White Label), logo, dan tampilan halaman depan login berhasil disimpan.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan white label.');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleResetBranding = async () => {
    setResetting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ branding: SchoolBranding }>('/api/branding', {
        method: 'PUT',
        body: JSON.stringify({ reset: true }),
      });
      onBrandingUpdated(res.branding);
      setForm(res.branding);
      setStatusMsg('Pengaturan identitas sekolah dikembalikan ke bawaan awal.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset pengaturan white label.');
    } finally {
      setResetting(false);
    }
  };

  const handleSaveAdminProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ admin: UserProfile }>(`/api/users/admins/${currentUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: adminName.trim(),
          username: adminUsername.trim(),
          nisnOrNip: adminNip.trim(),
          room: adminRoom.trim(),
        }),
      });
      onCurrentUserUpdated(res.admin);
      setStatusMsg(`Profil administrator berhasil diperbarui menjadi "${res.admin.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui nama administrator.');
    } finally {
      setSavingAdmin(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Page Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-[#1D4ED8]">
            Kustomisasi White Label & Identitas Sekolah
          </p>
          <h1 className="mt-1 text-lg sm:text-xl font-bold text-slate-900">
            Identitas Sekolah, Gambar Login & Profil Admin
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Sesuaikan nama aplikasi, logo sekolah, gambar latar halaman depan login, kop kartu peserta, berita acara, serta nama akun administrator.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={resetting || savingBranding}
            onClick={() => void handleResetBranding()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 min-h-[40px] text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {resetting ? 'Mereset...' : 'Reset Default'}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveBranding()}
            disabled={savingBranding}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingBranding ? 'Menyimpan...' : 'Simpan White Label'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="underline cursor-pointer shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Settings Form */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
            <span className="font-semibold text-slate-600">
              Klik judul bagian untuk membuka/menutup pengaturan
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAllSections(true)}
                className="rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Buka Semua
              </button>
              <button
                type="button"
                onClick={() => setAllSections(false)}
                className="rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Tutup Semua
              </button>
            </div>
          </div>

          <form id="white-label-branding-form" onSubmit={handleSaveBranding} className="space-y-4">
            {/* 1. Identitas Sekolah */}
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection('identity')}
                className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-slate-50/70 cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#1D4ED8]" />
                  <h2 className="text-sm font-bold text-slate-900">1. Identitas Aplikasi & Sekolah</h2>
                </div>
                {openSections.identity ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {openSections.identity && (
              <div className="border-t border-slate-100 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Aplikasi / Brand CBT
                  </label>
                  <input
                    type="text"
                    value={form.appName}
                    onChange={(e) => updateField('appName', e.target.value)}
                    placeholder="Contoh: CBT SMPN 1 Nusantara"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Nama Resmi Sekolah
                  </label>
                  <input
                    type="text"
                    value={form.schoolName}
                    onChange={(e) => updateField('schoolName', e.target.value)}
                    placeholder="Contoh: SMP Negeri 1 Nusantara"
                    required
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">NPSN Sekolah</label>
                  <input
                    type="text"
                    value={form.npsn}
                    onChange={(e) => updateField('npsn', e.target.value)}
                    placeholder="Contoh: 20219876"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Tahun Ajaran</label>
                  <input
                    type="text"
                    value={form.academicYear}
                    onChange={(e) => updateField('academicYear', e.target.value)}
                    placeholder="Contoh: 2026/2027"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Alamat Sekolah (Tampil di Kop Berita Acara & Laporan PDF)
                  </label>
                  <input
                    type="text"
                    value={form.schoolAddress}
                    onChange={(e) => updateField('schoolAddress', e.target.value)}
                    placeholder="Jl. Pendidikan No. 12, Kec. Sukajadi, Bandung"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kepala Sekolah / Ketua Panitia
                  </label>
                  <input
                    type="text"
                    value={form.principalName}
                    onChange={(e) => updateField('principalName', e.target.value)}
                    placeholder="Contoh: Dr. Sutrisno, M.Pd."
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Judul Kop Kartu Peserta Ujian
                  </label>
                  <input
                    type="text"
                    value={form.cardHeaderTitle}
                    onChange={(e) => updateField('cardHeaderTitle', e.target.value)}
                    placeholder="KARTU PESERTA UJIAN CBT"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
              )}
            </section>

            {/* 2. Logo Sekolah & Gambar Depan Login */}
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection('media')}
                className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-slate-50/70 cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-[#1D4ED8]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    2. Logo, Portal Login, Fitur Akses &amp; Geofence
                  </h2>
                </div>
                {openSections.media ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {openSections.media && (
              <div className="border-t border-slate-100 p-5 space-y-5">

              {/* School Logo */}
              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Logo Sekolah (Sidebar, Portal Login, & Kartu Peserta)
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                  <div
                    className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                    style={!form.schoolLogoUrl ? { backgroundColor: form.primaryColor } : undefined}
                  >
                    {form.schoolLogoUrl ? (
                      <img
                        src={form.schoolLogoUrl}
                        alt="Logo sekolah"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain p-1"
                      />
                    ) : (
                      <ShieldCheck className="h-7 w-7 text-white" />
                    )}
                  </div>
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingLogo ? 'Memproses...' : 'Unggah Logo (PNG/JPG)'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => void handleLogoFileChange(e)}
                          className="hidden"
                        />
                      </label>
                      {form.schoolLogoUrl && (
                        <button
                          type="button"
                          onClick={() => updateField('schoolLogoUrl', '')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus Logo
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={form.schoolLogoUrl.startsWith('data:') ? '' : form.schoolLogoUrl}
                      onChange={(e) => updateField('schoolLogoUrl', e.target.value)}
                      placeholder={
                        form.schoolLogoUrl.startsWith('data:')
                          ? 'Logo diunggah langsung (tersimpan lokal di server)'
                          : 'Atau tempel URL HTTPS logo sekolah...'
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Login Hero Banner */}
              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Gambar Depan Halaman Login (Foto Gedung Sekolah / Ruang Lab / Banner)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingHero ? 'Memproses...' : 'Unggah Gambar Depan Login'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleHeroFileChange(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => updateField('loginHeroImageUrl', DEFAULT_LOGIN_HERO_IMAGE)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Gunakan Gambar Bawaan
                  </button>
                </div>
                <input
                  type="text"
                  value={form.loginHeroImageUrl.startsWith('data:') ? '' : form.loginHeroImageUrl}
                  onChange={(e) => updateField('loginHeroImageUrl', e.target.value)}
                  placeholder={
                    form.loginHeroImageUrl.startsWith('data:')
                      ? 'Gambar depan login kustom telah diunggah (siap disimpan)'
                      : 'Atau tempel URL HTTPS gambar depan login...'
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>

              {/* Login Text Customization */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 border-t border-slate-100 pt-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Subjudul Portal (Kicker Atas Form Login)
                  </label>
                  <input
                    type="text"
                    value={form.schoolSubtitle}
                    onChange={(e) => updateField('schoolSubtitle', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Judul Form Login
                  </label>
                  <input
                    type="text"
                    value={form.loginFormTitle}
                    onChange={(e) => updateField('loginFormTitle', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Subjudul Banner Gambar Login
                  </label>
                  <input
                    type="text"
                    value={form.loginSubheadline}
                    onChange={(e) => updateField('loginSubheadline', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Deskripsi Form Login
                  </label>
                  <textarea
                    rows={2}
                    value={form.loginFormSubtitle}
                    onChange={(e) => updateField('loginFormSubtitle', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Judul Utama di Atas Gambar Depan Login
                  </label>
                  <input
                    type="text"
                    value={form.loginHeadline}
                    onChange={(e) => updateField('loginHeadline', e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
                    <div className="space-y-0.5 text-xs text-slate-700">
                      <div className="flex items-center gap-2">
                        <strong className="text-slate-900">
                          Switch One-Click Demo Login (Halaman Awal)
                        </strong>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            form.showDemoAccounts
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {form.showDemoAccounts ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        Nonaktifkan saat pelaksanaan ujian resmi sekolah agar tombol "Mulai Uji Coba" dan "Akses Cepat Akun Demo" disembunyikan serta login demo diblokir.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={form.showDemoAccounts}
                      onClick={() => updateField('showDemoAccounts', !form.showDemoAccounts)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        form.showDemoAccounts ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                          form.showDemoAccounts ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-4 border-t border-slate-200 pt-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          Tampilkan Footer &ldquo;created by zakidigital.web.id&rdquo;
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            form.showCreatedBy !== false
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {form.showCreatedBy !== false ? 'Tampil' : 'Disembunyikan'}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        Matikan opsi ini untuk menyembunyikan kredit pengembang di footer halaman login (mode white-label penuh).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={form.showCreatedBy !== false}
                      onClick={() => updateField('showCreatedBy', form.showCreatedBy === false)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        form.showCreatedBy !== false ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                          form.showCreatedBy !== false ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Optional Leaderboard Public Page Toggle */}
                  <div className="mt-3 border-t border-slate-200 pt-3 flex items-center justify-between gap-4 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          Halaman Leaderboard Tryout Publik (`/leaderboard`)
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            form.leaderboardPageEnabled !== false
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {form.leaderboardPageEnabled !== false ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="text-slate-600">
                        Jika aktif, halaman khusus leaderboard (`/leaderboard`) dapat dibuka oleh peserta maupun ditampilkan di layar proyektor untuk ujian yang diaktifkan leaderboard-nya.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={form.leaderboardPageEnabled !== false}
                      onClick={() =>
                        updateField('leaderboardPageEnabled', form.leaderboardPageEnabled === false)
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        form.leaderboardPageEnabled !== false ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                          form.leaderboardPageEnabled !== false ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Optional Geofence / School Area Radius */}
                  <div className="mt-3 border-t border-slate-200 pt-3 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          <span className="font-semibold text-slate-900">
                            Pembatasan Area Sekolah (Geofence / Radius — Opsional)
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              form.geofenceEnabled
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {form.geofenceEnabled ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          Jika diaktifkan, siswa hanya dapat login dan mengikuti ujian dari dalam radius titik koordinat sekolah (atau dari IP Wi-Fi/LAN sekolah yang didaftarkan). Admin &amp; guru tetap bebas akses.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(form.geofenceEnabled)}
                        onClick={() => updateField('geofenceEnabled', !form.geofenceEnabled)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          form.geofenceEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                            form.geofenceEnabled ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F294D]">
                          Titik Koordinat Sekolah &amp; Radius
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={locatingGps}
                            onClick={handleUseCurrentLocation}
                            className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                          >
                            <MapPin className="h-3 w-3" />
                            {locatingGps ? 'Mengambil GPS...' : 'Ambil Lokasi Saya Saat Ini'}
                          </button>
                          {typeof form.geofenceLat === 'number' &&
                            typeof form.geofenceLng === 'number' && (
                              <a
                                href={`https://maps.google.com/?q=${form.geofenceLat},${form.geofenceLng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Cek di Maps ↗
                              </a>
                            )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Latitude Sekolah
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={form.geofenceLat ?? ''}
                            onChange={(e) =>
                              updateField(
                                'geofenceLat',
                                e.target.value === '' ? null : Number(e.target.value)
                              )
                            }
                            placeholder="-6.200000"
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Longitude Sekolah
                          </label>
                          <input
                            type="number"
                            step="any"
                            value={form.geofenceLng ?? ''}
                            onChange={(e) =>
                              updateField(
                                'geofenceLng',
                                e.target.value === '' ? null : Number(e.target.value)
                              )
                            }
                            placeholder="106.816666"
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Radius Maksimal (Meter)
                          </label>
                          <input
                            type="number"
                            min={20}
                            max={50000}
                            value={form.geofenceRadiusMeters ?? 200}
                            onChange={(e) =>
                              updateField(
                                'geofenceRadiusMeters',
                                Math.max(20, Math.min(50000, Number(e.target.value) || 200))
                              )
                            }
                            placeholder="200"
                            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-[11px] font-semibold text-slate-600">
                            Whitelist IP Publik / Prefix LAN Sekolah (Opsional, untuk PC Lab tanpa GPS)
                          </label>
                          {detectedClientIp && (
                            <button
                              type="button"
                              onClick={() => {
                                const cur = String(form.geofenceAllowedIps || '').trim();
                                const parts = cur ? cur.split(/[\s,;]+/).filter(Boolean) : [];
                                if (!parts.includes(detectedClientIp)) {
                                  updateField(
                                    'geofenceAllowedIps',
                                    [...parts, detectedClientIp].join(', ')
                                  );
                                }
                              }}
                              className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                            >
                              + Tambah IP Anda ({detectedClientIp})
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={form.geofenceAllowedIps || ''}
                          onChange={(e) => updateField('geofenceAllowedIps', e.target.value)}
                          placeholder="Contoh: 103.123.45.67, 192.168.1."
                          className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              </div>
              )}
            </section>

            {/* 3. Warna Tema Sekolah */}
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection('theme')}
                className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-slate-50/70 cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-[#1D4ED8]" />
                  <h2 className="text-sm font-bold text-slate-900">3. Warna Identitas &amp; Latar CBT</h2>
                </div>
                {openSections.theme ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
              </button>

              {openSections.theme && (
              <div className="border-t border-slate-100 p-5 space-y-4">

              <div className="flex flex-wrap gap-2">
                {BRAND_COLOR_PRESETS.map((preset) => {
                  const active =
                    form.primaryColor.toUpperCase() === preset.primaryColor.toUpperCase() &&
                    form.accentColor.toUpperCase() === preset.accentColor.toUpperCase();
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        updateField('primaryColor', preset.primaryColor);
                        updateField('accentColor', preset.accentColor);
                      }}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-sm border border-white/40"
                        style={{ backgroundColor: preset.primaryColor }}
                      />
                      <span
                        className="h-3.5 w-3.5 rounded-sm border border-white/40"
                        style={{ backgroundColor: preset.accentColor }}
                      />
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Warna Utama (Header, Kop Kartu, Sidebar)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={form.primaryColor}
                      onChange={(e) => updateField('primaryColor', e.target.value.toUpperCase())}
                      className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                    <input
                      type="text"
                      value={form.primaryColor}
                      onChange={(e) => updateField('primaryColor', e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Warna Aksen (Tombol Utama & Sorotan)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      value={form.accentColor}
                      onChange={(e) => updateField('accentColor', e.target.value.toUpperCase())}
                      className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                    <input
                      type="text"
                      value={form.accentColor}
                      onChange={(e) => updateField('accentColor', e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase text-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Gaya Latar Belakang (Background CBT)
                  </label>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Diterapkan pada halaman Login, Portal Siswa, Ruang Ujian, dan Dasbor Admin/Guru.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {BG_PATTERN_OPTIONS.map((opt) => {
                    const selected = (form.bgPattern || 'default') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateField('bgPattern', opt.id)}
                        className={`rounded-xl border p-2 text-left transition cursor-pointer ${
                          selected
                            ? 'border-[#1D4ED8] ring-2 ring-blue-100 bg-blue-50/40'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div
                          className="h-11 w-full rounded-lg border border-slate-200"
                          style={getBrandingBackgroundStyle({
                            ...form,
                            bgPattern: opt.id,
                          })}
                        />
                        <div className="mt-1.5 text-[11px] font-bold text-[#0F294D]">
                          {opt.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              </div>
              )}
            </section>

            <div className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
              <button
                type="submit"
                disabled={savingBranding}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 min-h-[40px] text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingBranding ? 'Menyimpan...' : 'Simpan Tema & White Label'}
              </button>
            </div>
          </form>

          {/* 4. Pengaturan Profil & Penggantian Nama Admin */}
          <form
            onSubmit={handleSaveAdminProfile}
            className="rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleSection('profile')}
              className="flex w-full items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-slate-50/70 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <UserCog className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="text-sm font-bold text-slate-900">
                  4. Profil & Penggantian Nama Admin Aktif
                </h2>
              </div>
              {openSections.profile ? (
                <ChevronDown className="h-4 w-4 text-slate-500" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-500" />
              )}
            </button>

            {openSections.profile && (
            <div className="border-t border-slate-100 p-5 space-y-4">

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Lengkap Admin / Proktor Utama
                </label>
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Username Login Admin
                </label>
                <input
                  type="text"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">NIP / ID Proktor</label>
                <input
                  type="text"
                  value={adminNip}
                  onChange={(e) => setAdminNip(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Ruang Tugas / Unit Kerja
                </label>
                <input
                  type="text"
                  value={adminRoom}
                  onChange={(e) => setAdminRoom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-500">
                Penggantian nama admin lain dan reset kata sandi juga tersedia di menu{' '}
                <strong>Akun & Kelas</strong>.
              </p>
              <button
                type="submit"
                disabled={savingAdmin}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-4 min-h-[38px] text-xs font-semibold text-white hover:bg-[#173a6b] whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingAdmin ? 'Menyimpan...' : 'Simpan Profil Admin'}
              </button>
            </div>
            </div>
            )}
          </form>
        </div>

        {/* Right Live Preview Column */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-5">
          {/* Live Login Portal Preview */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">Pratinjau Halaman Depan Login</span>
              <span className="text-slate-500">Real-time</span>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC]">
              {/* Mini Topbar */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded text-white"
                    style={!form.schoolLogoUrl ? { backgroundColor: form.primaryColor } : undefined}
                  >
                    {form.schoolLogoUrl ? (
                      <img
                        src={form.schoolLogoUrl}
                        alt="Pratinjau logo"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 leading-tight">
                    <p
                      className="text-[11px] font-bold truncate"
                      style={{ color: form.primaryColor }}
                    >
                      {form.appName || 'Nama Aplikasi CBT'}
                    </p>
                    <p className="text-[9px] text-slate-500 truncate">{form.schoolName}</p>
                  </div>
                </div>
                <span
                  className="rounded px-2 py-1 text-[9px] font-semibold text-white shrink-0"
                  style={{ backgroundColor: form.accentColor }}
                >
                  Masuk
                </span>
              </div>

              {/* Mini Hero Banner */}
              <div
                className="relative h-44 w-full overflow-hidden"
                style={{ backgroundColor: form.primaryColor }}
              >
                {form.loginHeroImageUrl ? (
                  <img
                    src={form.loginHeroImageUrl}
                    alt="Pratinjau gambar depan login"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/30">
                    <ShieldCheck className="h-12 w-12" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
                  <p className="text-[10px] font-medium text-blue-200 truncate">
                    {form.loginSubheadline}
                  </p>
                  <p className="mt-0.5 text-xs font-bold leading-snug line-clamp-2">
                    {form.loginHeadline}
                  </p>
                </div>
              </div>

              {/* Mini Login Form Heading */}
              <div className="p-3 bg-white border-t border-slate-100">
                <p
                  className="text-[10px] font-semibold truncate"
                  style={{ color: form.accentColor }}
                >
                  {form.schoolSubtitle}
                </p>
                <p className="mt-0.5 text-xs font-bold text-slate-900 truncate">
                  {form.loginFormTitle}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-500 line-clamp-2">
                  {form.loginFormSubtitle}
                </p>
              </div>
            </div>
          </div>

          {/* Live Exam Card Kop Preview */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">Pratinjau Kop Kartu Peserta Ujian</span>
              <span className="font-mono text-slate-500">{form.academicYear}</span>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-white"
                style={{ backgroundColor: form.primaryColor }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {form.schoolLogoUrl && (
                    <img
                      src={form.schoolLogoUrl}
                      alt="Logo kop kartu"
                      referrerPolicy="no-referrer"
                      className="h-6 w-6 rounded bg-white p-0.5 object-contain shrink-0"
                    />
                  )}
                  <div className="min-w-0 leading-tight">
                    <p className="text-[11px] font-bold tracking-wide truncate">
                      {form.cardHeaderTitle || 'KARTU PESERTA UJIAN CBT'}
                    </p>
                    <p className="text-[10px] text-white/80 truncate">{form.schoolName}</p>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-white/85 shrink-0">IX-A · #01</span>
              </div>
              <div className="p-3.5 text-xs space-y-1 text-slate-600">
                <p className="font-bold text-slate-900">Alya Putri Rahmawati</p>
                <p className="font-mono text-[11px]">NISN: 0091234561 · Kelas: IX-A</p>
                <p className="text-[11px]">
                  Ruang Ujian: <strong className="text-slate-900">Ruang Ujian 01</strong>
                </p>
                <p className="text-[10px] text-slate-400 truncate">
                  {form.schoolAddress} · NPSN {form.npsn || '-'}
                </p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
