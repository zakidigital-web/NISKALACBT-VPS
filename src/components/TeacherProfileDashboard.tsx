import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  KeyRound,
  Layers,
  MapPin,
  MonitorCheck,
  Save,
  ShieldCheck,
  UserCheck,
  UserCog,
  BarChart3,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import type { Exam, SchoolBranding, UserProfile } from '../types/cbt';

export type TeacherQuickNav =
  | 'bank'
  | 'orchestrator'
  | 'monitor'
  | 'analytics'
  | 'simulation'
  | 'academic';

interface TeacherProfileDashboardProps {
  user: UserProfile;
  branding: SchoolBranding;
  exams: Exam[];
  onProfileUpdated: (updatedUser: UserProfile) => void;
  onNavigate: (target: TeacherQuickNav) => void;
}

export const TeacherProfileDashboard: React.FC<TeacherProfileDashboardProps> = ({
  user,
  branding,
  exams,
  onProfileUpdated,
  onNavigate,
}) => {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [nisnOrNip, setNisnOrNip] = useState(user.nisnOrNip || '');
  const [room, setRoom] = useState(user.room || 'Ruang Guru');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);

  useEffect(() => {
    setName(user.name);
    setUsername(user.username);
    setNisnOrNip(user.nisnOrNip || '');
    setRoom(user.room || 'Ruang Guru');
  }, [user.id, user.name, user.username, user.nisnOrNip, user.room]);

  const subjectList = useMemo(() => {
    if (user.subjects && user.subjects.length > 0) return user.subjects;
    return String(user.subject || '')
      .split(/[,;|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [user.subject, user.subjects]);

  const activeExams = useMemo(
    () => exams.filter((e) => !e.archived),
    [exams]
  );
  const runningExamsCount = useMemo(
    () => activeExams.filter((e) => e.status === 'active').length,
    [activeExams]
  );
  const draftExamsCount = useMemo(
    () => activeExams.filter((e) => e.status === 'draft').length,
    [activeExams]
  );

  const perms = user.permissions;
  const featureBadges = [
    { key: 'canManageQuestionBank', label: 'Bank Soal', allowed: perms?.canManageQuestionBank !== false },
    { key: 'canManageExams', label: 'Manajemen Ujian', allowed: perms?.canManageExams !== false },
    { key: 'canMonitorLive', label: 'Pemantauan Live', allowed: perms?.canMonitorLive !== false },
    { key: 'canGradeAndAnalytics', label: 'Nilai & Koreksi', allowed: perms?.canGradeAndAnalytics !== false },
    { key: 'canAccessSimulation', label: 'Simulasi Uji', allowed: perms?.canAccessSimulation !== false },
    { key: 'canResetExamSessions', label: 'Reset Sesi Siswa', allowed: perms?.canResetExamSessions !== false },
    { key: 'canManageStudents', label: 'Kelola Siswa Kelas', allowed: Boolean(perms?.canManageStudents) },
  ];

  const allShortcuts: Array<{
    id: TeacherQuickNav;
    label: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
    allowed: boolean;
  }> = [
    {
      id: 'bank',
      label: 'Bank Soal',
      desc: 'Kelola butir soal & AI generator',
      icon: BookOpen,
      allowed: perms?.canManageQuestionBank !== false,
    },
    {
      id: 'orchestrator',
      label: 'Manajemen Ujian',
      desc: 'Jadwalkan & atur sesi ujian',
      icon: Layers,
      allowed: perms?.canManageExams !== false,
    },
    {
      id: 'monitor',
      label: 'Pemantauan Live',
      desc: 'Pantau peserta & proktoring',
      icon: MonitorCheck,
      allowed: perms?.canMonitorLive !== false,
    },
    {
      id: 'analytics',
      label: 'Nilai & Koreksi',
      desc: 'Koreksi esai & rekap hasil',
      icon: BarChart3,
      allowed: perms?.canGradeAndAnalytics !== false,
    },
  ];
  const quickShortcuts = allShortcuts.filter((item) => item.allowed);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    if (!name.trim() || !username.trim()) {
      setProfileErr('Nama lengkap dan username wajib diisi.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim(),
          nisnOrNip: nisnOrNip.trim(),
          room: room.trim() || 'Ruang Guru',
        }),
      });
      onProfileUpdated(res.user);
      setProfileMsg('Identitas profil guru berhasil diperbarui.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Gagal memperbarui identitas profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    setPasswordErr(null);
    if (!currentPassword) {
      setPasswordErr('Kata sandi saat ini wajib diisi.');
      return;
    }
    if (newPassword.trim().length < 6) {
      setPasswordErr('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordErr('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword: newPassword.trim(),
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg('Kata sandi akun berhasil diperbarui.');
    } catch (err) {
      setPasswordErr(err instanceof Error ? err.message : 'Gagal mengubah kata sandi.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Profil Singkat */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
              style={{ backgroundColor: branding.primaryColor || '#0F294D' }}
            >
              <UserCog className="h-6 w-6" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-[#0F294D] truncate">
                  {user.name}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                  <UserCheck className="h-3 w-3" />
                  Guru Mata Pelajaran
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  Username: <strong className="font-mono text-slate-800">{user.username}</strong>
                </span>
                <span>
                  NIP: <strong className="font-mono text-slate-800">{user.nisnOrNip || '-'}</strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {user.room || 'Ruang Guru'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">Mapel Diampu:</span>
                {subjectList.length > 0 ? (
                  subjectList.map((sub) => (
                    <span
                      key={sub}
                      className="inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-[#15803D]"
                    >
                      {sub}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">Belum ditetapkan</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-center">
              <p className="text-lg font-bold font-mono text-[#0F294D]">{activeExams.length}</p>
              <p className="text-[11px] text-slate-500">Total Ujian</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-center">
              <p className="text-lg font-bold font-mono text-[#15803D]">{runningExamsCount}</p>
              <p className="text-[11px] text-emerald-700">Sedang Aktif</p>
            </div>
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-center">
              <p className="text-lg font-bold font-mono text-[#1D4ED8]">{draftExamsCount}</p>
              <p className="text-[11px] text-blue-700">Draf / Siap</p>
            </div>
          </div>
        </div>

        {/* Ringkasan Hak Akses & Pembatasan */}
        <div className="mt-5 border-t border-slate-100 pt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-700 inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />
              Hak Akses & Ruang Lingkup Akun
            </p>
            <span className="text-[11px] text-slate-500">
              {perms?.onlyOwnSubject ? 'Terbatas pada mapel sendiri' : 'Semua mapel'} ·{' '}
              {perms?.allowedClasses && perms.allowedClasses.length > 0
                ? `Kelas: ${perms.allowedClasses.join(', ')}`
                : 'Semua kelas'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {featureBadges.map((item) => (
              <span
                key={item.key}
                className={`inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                  item.allowed
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-400 line-through'
                }`}
              >
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Pintasan Cepat */}
      {quickShortcuts.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {quickShortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-[#1D4ED8] hover:shadow-xs transition-all cursor-pointer"
              >
                <div className="rounded-lg bg-blue-50 p-2 text-[#1D4ED8] shrink-0">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F294D]">{item.label}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {/* Form Ubah Identitas & Kata Sandi */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ubah Identitas */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <UserCog className="h-4.5 w-4.5 text-[#1D4ED8]" />
            <h2 className="text-sm font-bold text-[#0F294D]">Ubah Identitas Guru</h2>
          </div>

          {profileErr && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{profileErr}</span>
            </div>
          )}
          {profileMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{profileMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Nama Lengkap & Gelar
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Username Login</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">NIP</label>
                <input
                  type="text"
                  value={nisnOrNip}
                  onChange={(e) => setNisnOrNip(e.target.value)}
                  placeholder="Opsional"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Ruang / Lab</label>
                <input
                  type="text"
                  value={room}
                  onChange={(e) => setRoom(e.target.value)}
                  placeholder="Ruang Guru"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Mata Pelajaran (Ditetapkan Admin)
                </label>
                <input
                  type="text"
                  value={subjectList.join(', ') || '-'}
                  disabled
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
                />
              </div>
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B6E] disabled:opacity-60 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {savingProfile ? 'Menyimpan...' : 'Simpan Identitas'}
              </button>
            </div>
          </form>
        </section>

        {/* Ubah Kata Sandi */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <KeyRound className="h-4.5 w-4.5 text-[#1D4ED8]" />
            <h2 className="text-sm font-bold text-[#0F294D]">Ubah Kata Sandi Akun</h2>
          </div>

          {passwordErr && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{passwordErr}</span>
            </div>
          )}
          {passwordMsg && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{passwordMsg}</span>
            </div>
          )}

          <form onSubmit={handleSavePassword} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kata Sandi Saat Ini
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                placeholder="Masukkan kata sandi saat ini"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Kata Sandi Baru (Minimal 6 Karakter)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
                placeholder="Minimal 6 karakter"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Konfirmasi Kata Sandi Baru
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
                placeholder="Ulangi kata sandi baru"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {savingPassword ? 'Menyimpan...' : 'Perbarui Kata Sandi'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
