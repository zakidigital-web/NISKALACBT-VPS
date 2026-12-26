import React, { Suspense, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookOpen,
  BookMarked,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  DatabaseBackup,
  FileText,
  FlaskConical,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorCheck,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trophy,
  UserCog,
  Users,
  X,
  Bell,
} from 'lucide-react';
import { apiFetch, connectRealtimeSocket, setAuthToken } from './lib/apiClient';
import { DEFAULT_SCHOOL_BRANDING, getBrandingBackgroundStyle } from './lib/brandingDefaults';
import { getPendingOutboxItems, removeOutboxItem } from './lib/offlineStore';
import { useOnlineStatus } from './hooks/usePWA';
import { LoginPortal } from './components/LoginPortal';
import { NetworkControlBar, PWAInstallButton } from './components/PWAInstallButton';
import { StudentPortal } from './components/StudentPortal';
import { StudentExamRoom } from './components/StudentExamRoom';
import { CbtStepByStepGuide } from './components/CbtStepByStepGuide';
import { ChunkErrorBoundary, lazyWithRetry } from './lib/lazyWithRetry';

const TeacherQuestionBank = lazyWithRetry(
  () => import('./components/TeacherQuestionBank'),
  'TeacherQuestionBank'
);
const TeacherAnalyticsAndGrading = lazyWithRetry(
  () => import('./components/TeacherAnalyticsAndGrading'),
  'TeacherAnalyticsAndGrading'
);
const TeacherProfileDashboard = lazyWithRetry(
  () => import('./components/TeacherProfileDashboard'),
  'TeacherProfileDashboard'
);
const AdminAcademicSetup = lazyWithRetry(
  () => import('./components/AdminAcademicSetup'),
  'AdminAcademicSetup'
);
const AdminArchiveCenter = lazyWithRetry(
  () => import('./components/AdminArchiveCenter'),
  'AdminArchiveCenter'
);
const AdminOverviewDashboard = lazyWithRetry(
  () => import('./components/AdminOverviewDashboard'),
  'AdminOverviewDashboard'
);
const AdminBrandingSettings = lazyWithRetry(
  () => import('./components/AdminBrandingSettings'),
  'AdminBrandingSettings'
);
const AdminCloudMonitor = lazyWithRetry(
  () => import('./components/AdminCloudMonitor'),
  'AdminCloudMonitor'
);
const AdminCrossGradeOrchestrator = lazyWithRetry(
  () => import('./components/AdminCrossGradeOrchestrator'),
  'AdminCrossGradeOrchestrator'
);
const AdminDocumentsCenter = lazyWithRetry(
  () => import('./components/AdminDocumentsCenter'),
  'AdminDocumentsCenter'
);
const AdminAiIntegration = lazyWithRetry(
  () => import('./components/AdminAiIntegration'),
  'AdminAiIntegration'
);
const AdminBackupAuditCenter = lazyWithRetry(
  () => import('./components/AdminBackupAuditCenter'),
  'AdminBackupAuditCenter'
);
const AdminExamBrowserCenter = lazyWithRetry(
  () => import('./components/AdminExamBrowserCenter'),
  'AdminExamBrowserCenter'
);
const AdminSimulationCenter = lazyWithRetry(
  () => import('./components/AdminSimulationCenter'),
  'AdminSimulationCenter'
);
const LeaderboardPage = lazyWithRetry(
  () => import('./components/LeaderboardPage'),
  'LeaderboardPage'
);
import type {
  Exam,
  ExamSession,
  NotificationItem,
  ProctoringLog,
  Question,
  SchoolBranding,
  UserProfile,
} from './types/cbt';

type NavSection =
  | 'overview'
  | 'teacher_profile'
  | 'academic'
  | 'branding'
  | 'orchestrator'
  | 'monitor'
  | 'analytics'
  | 'leaderboard'
  | 'bank'
  | 'simulation'
  | 'qr_cards'
  | 'documents'
  | 'archive'
  | 'ai_integration'
  | 'exambrowser'
  | 'backup_audit'
  | 'guide';

export default function App() {
  const isOnline = useOnlineStatus();
  const [authToken, setTokenState] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [branding, setBranding] = useState<SchoolBranding>(DEFAULT_SCHOOL_BRANDING);

  const loadBranding = async () => {
    try {
      const res = await apiFetch<{ branding: SchoolBranding }>('/api/branding');
      if (res.branding) {
        setBranding(res.branding);
      }
    } catch {
      // keep default branding if offline
    }
  };

  useEffect(() => {
    void loadBranding();
  }, []);

  useEffect(() => {
    document.title = branding.schoolName
      ? `${branding.appName} — ${branding.schoolName}`
      : branding.appName;
  }, [branding.appName, branding.schoolName]);

  // Shared exams & real-time state
  const [exams, setExams] = useState<Exam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>('exam-ipa-9');
  const [monitorExamId, setMonitorExamId] = useState<string>('all');
  const [monitorGradeFilter, setMonitorGradeFilter] = useState<string>('all');
  const [showStudentGuide, setShowStudentGuide] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveEventCounter, setLiveEventCounter] = useState(0);
  const [latestWsSession, setLatestWsSession] = useState<ExamSession | null>(null);
  const [latestWsLog, setLatestWsLog] = useState<ProctoringLog | null>(null);
  const [toastNotification, setToastNotification] = useState<{
    title: string;
    message: string;
  } | null>(null);

  // Navigation for Admin & Teacher
  const [activeNav, setActiveNav] = useState<NavSection>('orchestrator');
  const [preselectedBankId, setPreselectedBankId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarMinimized, setSidebarMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('niskala_sidebar_minimized') === '1';
    } catch {
      return false;
    }
  });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleSidebarMinimized = () => {
    setSidebarMinimized((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('niskala_sidebar_minimized', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleNavGroup = (groupLabel: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupLabel]: !prev[groupLabel],
    }));
  };

  // Active Student Exam session
  const [activeExamBundle, setActiveExamBundle] = useState<{
    sessionId: string;
    exam: Exam;
    questions: Question[];
    publicKeyPem: string;
    initialViolations: number;
    initialLocked: boolean;
    initialExtraMinutes?: number;
  } | null>(null);

  const [proctorCommand, setProctorCommand] = useState<{
    command: string;
    message: string;
    timestamp: number;
    addedMinutes?: number;
    totalExtraMinutes?: number;
  } | null>(null);

  const [completedReceipt, setCompletedReceipt] = useState<{
    submittedOnline: boolean;
    percentage?: number;
    passedKkm?: boolean;
    showScoreToStudent?: boolean;
    e2eeDigest: string;
    essayGraded?: boolean;
  } | null>(null);

  // Offline outbox count
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false);

  const loadExams = async () => {
    if (!isOnline) return;
    try {
      const res = await apiFetch<{ exams: Exam[] }>('/api/exams');
      setExams(res.exams);
      if (res.exams.length > 0 && !res.exams.some((e) => e.id === selectedExamId)) {
        setSelectedExamId(res.exams[0].id);
      }
    } catch {
      // ignore if offline
    }
  };

  const loadNotifications = async () => {
    if (!isOnline) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setNotifications(res.notifications);
    } catch {
      // ignore if offline
    }
  };

  const syncOutboxNow = async () => {
    if (!isOnline || !authToken) return;
    const items = await getPendingOutboxItems();
    setPendingSyncCount(items.length);
    if (items.length === 0) return;

    setIsSyncingOutbox(true);
    let synced = 0;
    for (const item of items) {
      try {
        await apiFetch(`/api/sessions/${item.sessionId}/submit-encrypted`, {
          method: 'POST',
          body: JSON.stringify({ envelope: item.envelope, syncedFromOffline: true }),
        });
        await removeOutboxItem(item.sessionId);
        synced++;
      } catch {
        // retry later
      }
    }
    setIsSyncingOutbox(false);
    const remaining = await getPendingOutboxItems();
    setPendingSyncCount(remaining.length);
    if (synced > 0) {
      setToastNotification({
        title: 'Sinkronisasi Offline Otomatis Berhasil',
        message: `${synced} hasil ujian terenkripsi E2EE berhasil dikirim ke server cloud.`,
      });
      await loadNotifications();
    }
  };

  const handleLoginSuccess = (token: string, loggedUser: UserProfile) => {
    setTokenState(token);
    setUser(loggedUser);
    setShowStudentGuide(false);
    if (loggedUser.role === 'admin') {
      setActiveNav('overview');
      setMonitorExamId('all');
      setMonitorGradeFilter('all');
    } else if (loggedUser.role === 'teacher') {
      setActiveNav('teacher_profile');
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setTokenState(null);
    setUser(null);
    setActiveExamBundle(null);
    setCompletedReceipt(null);
    setNotifications([]);
    setShowStudentGuide(false);
  };

  // Load initial data & connect WebSocket on login
  useEffect(() => {
    if (!authToken || !user) return;
    void loadExams();
    void loadNotifications();
    void getPendingOutboxItems().then((items) => setPendingSyncCount(items.length));

    const disconnect = connectRealtimeSocket(
      authToken,
      (event, payload) => {
        if (event === 'session:updated') {
          setLatestWsSession(payload as ExamSession);
          setLiveEventCounter((c) => c + 1);
        } else if (event === 'proctoring:log') {
          setLatestWsLog(payload as ProctoringLog);
        } else if (event === 'exam:token_rotated' || event === 'batch:updated') {
          void loadExams();
          setLiveEventCounter((c) => c + 1);
        } else if (event === 'proctoring:auto_unlock_updated') {
          setLiveEventCounter((c) => c + 1);
        } else if (event === 'proctor:command') {
          const cmd = payload as {
            command: string;
            message: string;
            addedMinutes?: number;
            totalExtraMinutes?: number;
          };
          setProctorCommand({ ...cmd, timestamp: Date.now() });
        } else if (event === 'branding:updated') {
          setBranding(payload as SchoolBranding);
        } else if (event === 'notification:new') {
          const notif = payload as NotificationItem;
          setNotifications((prev) =>
            prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]
          );
          setToastNotification({ title: notif.title, message: notif.message });
        }
      },
      (connected) => setWsConnected(connected)
    );

    return () => disconnect();
  }, [authToken, user?.id]);

  // Auto-sync outbox when coming online
  useEffect(() => {
    if (isOnline && authToken && pendingSyncCount > 0) {
      void syncOutboxNow();
    }
  }, [isOnline, authToken, pendingSyncCount]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toastNotification) return;
    const t = window.setTimeout(() => setToastNotification(null), 6500);
    return () => window.clearTimeout(t);
  }, [toastNotification]);

  const [togglingDemoAccounts, setTogglingDemoAccounts] = useState(false);

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleToggleDemoAccounts = async () => {
    if (user?.role !== 'admin' || togglingDemoAccounts) return;
    const nextValue = !branding.showDemoAccounts;
    setTogglingDemoAccounts(true);
    try {
      const res = await apiFetch<{ branding: SchoolBranding }>('/api/branding', {
        method: 'PUT',
        body: JSON.stringify({ showDemoAccounts: nextValue }),
      });
      if (res.branding) {
        setBranding(res.branding);
      }
      setToastNotification({
        title: nextValue ? 'One-Click Demo Diaktifkan' : 'One-Click Demo Dinonaktifkan',
        message: nextValue
          ? 'Tombol demo cepat kini tampil di halaman login awal.'
          : 'Tombol demo cepat disembunyikan dari halaman login awal.',
      });
    } catch (err) {
      setToastNotification({
        title: 'Gagal Mengubah One-Click Demo',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan pengaturan.',
      });
    } finally {
      setTogglingDemoAccounts(false);
    }
  };

  const [isPublicLeaderboardRoute, setIsPublicLeaderboardRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.pathname.replace(/\/+$/, '') === '/leaderboard' ||
      new URLSearchParams(window.location.search).get('view') === 'leaderboard'
    );
  });

  // 0. Standalone Public Leaderboard Page (/leaderboard)
  if (isPublicLeaderboardRoute) {
    return (
      <ChunkErrorBoundary>
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs font-medium text-slate-500">
              Memuat Halaman Leaderboard...
            </div>
          }
        >
          <LeaderboardPage
            mode="public"
            branding={branding}
            onExitPublic={() => {
              if (typeof window !== 'undefined') {
                window.history.pushState({}, '', '/');
              }
              setIsPublicLeaderboardRoute(false);
            }}
          />
        </Suspense>
      </ChunkErrorBoundary>
    );
  }

  // 1. Unauthenticated Login Portal
  if (!user || !authToken) {
    return <LoginPortal branding={branding} onLoginSuccess={handleLoginSuccess} />;
  }

  // 2. Full Distraction-Free Student CBT Exam Room
  if (user.role === 'student' && activeExamBundle) {
    return (
      <StudentExamRoom
        user={user}
        branding={branding}
        sessionId={activeExamBundle.sessionId}
        exam={activeExamBundle.exam}
        questions={activeExamBundle.questions}
        publicKeyPem={activeExamBundle.publicKeyPem}
        initialViolations={activeExamBundle.initialViolations}
        initialLocked={activeExamBundle.initialLocked}
        initialExtraMinutes={activeExamBundle.initialExtraMinutes}
        proctorCommand={proctorCommand}
        onExamCompleted={(summary) => {
          setActiveExamBundle(null);
          setCompletedReceipt(summary);
          void loadNotifications();
          void getPendingOutboxItems().then((items) => setPendingSyncCount(items.length));
        }}
        onExitToDashboard={() => {
          setActiveExamBundle(null);
        }}
      />
    );
  }

  // 3. Student Portal Layout
  if (user.role === 'student') {
    return (
      <div className="min-h-screen flex flex-col" style={getBrandingBackgroundStyle(branding)}>
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <div
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg text-white shrink-0"
                style={!branding.schoolLogoUrl ? { backgroundColor: branding.primaryColor } : undefined}
              >
                {branding.schoolLogoUrl ? (
                  <img
                    src={branding.schoolLogoUrl}
                    alt={`Logo ${branding.schoolName}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <ShieldCheck className="h-4.5 w-4.5" />
                )}
              </div>
              <div className="leading-tight">
                <span
                  className="block font-display text-sm sm:text-base font-bold tracking-tight"
                  style={{ color: branding.primaryColor }}
                >
                  {branding.appName}
                </span>
                <span className="hidden sm:block text-[10px] text-slate-500">
                  {branding.schoolName}
                </span>
              </div>
            </div>

            <div className="hidden md:block">
              <NetworkControlBar
                pendingSyncCount={pendingSyncCount}
                isSyncing={isSyncingOutbox}
                onSyncNow={() => void syncOutboxNow()}
              />
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowStudentGuide((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  showStudentGuide
                    ? 'border-[#0F294D] bg-[#0F294D] text-white'
                    : 'border-slate-200 bg-white text-[#0F294D] hover:bg-slate-50'
                }`}
              >
                <BookMarked className="h-3.5 w-3.5" />
                {showStudentGuide ? 'Kembali ke Jadwal' : 'Panduan CBT'}
              </button>
              <PWAInstallButton />
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>
          </div>
          <div className="md:hidden border-t border-slate-100 px-4 py-2 bg-[#F8FAFC]">
            <NetworkControlBar
              pendingSyncCount={pendingSyncCount}
              isSyncing={isSyncingOutbox}
              onSyncNow={() => void syncOutboxNow()}
            />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-6 sm:py-8">
          {completedReceipt && (
            <div className="mb-6 rounded-xl border border-emerald-200 bg-white p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-6 w-6 text-[#15803D] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {completedReceipt.submittedOnline
                        ? 'Ujian Berhasil Dikumpulkan & Terdekripsi di Server'
                        : 'Ujian Terenkripsi E2EE & Disimpan ke Antrean Offline'}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {completedReceipt.submittedOnline
                        ? completedReceipt.showScoreToStudent === false
                          ? 'Jawaban Anda telah aman tersimpan di server. Nilai hasil ujian disembunyikan oleh panitia dan akan diumumkan kemudian.'
                          : completedReceipt.essayGraded
                            ? `Nilai akhir otomatis: ${completedReceipt.percentage}/100 (${completedReceipt.passedKkm ? 'Tuntas KKM' : 'Perlu Remedial'}).`
                            : `Skor sementara objektif tercatat (${completedReceipt.percentage}/100). Anda akan menerima notifikasi otomatis setelah guru menyelesaikan koreksi esai.`
                        : 'Saat koneksi internet kembali stabil, aplikasi akan otomatis menyinkronkan amplop terenkripsi ini ke server tanpa mengulang ujian.'}
                    </p>
                    <p className="mt-1.5 font-mono text-[11px] text-slate-500">
                      Bukti Sidik Integritas SHA-256: {completedReceipt.e2eeDigest}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCompletedReceipt(null)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start cursor-pointer"
                >
                  Tutup Bukti
                </button>
              </div>
            </div>
          )}

          {showStudentGuide ? (
            <CbtStepByStepGuide defaultRole="student" />
          ) : (
            <StudentPortal
              user={user}
              notifications={notifications}
              onMarkAllRead={() => void handleMarkAllRead()}
              onStartExamSession={(bundle) => {
                setCompletedReceipt(null);
                setProctorCommand(null);
                setActiveExamBundle(bundle);
              }}
              onSyncTriggerCountChange={setPendingSyncCount}
            />
          )}
        </main>

        {/* Real-time Notification Toast */}
        {toastNotification && (
          <div className="fixed bottom-5 right-5 z-50 w-full max-w-sm rounded-xl border border-blue-200 bg-white p-4 shadow-lg">
            <div className="flex items-start gap-3">
              <Bell className="h-5 w-5 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900">{toastNotification.title}</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {toastNotification.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setToastNotification(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 4. Admin & Teacher Grouped Sidebar Dashboard Layout
  const navGroups: Array<{
    groupLabel: string;
    items: Array<{
      id: NavSection;
      label: string;
      icon: React.FC<{ className?: string }>;
      roles: Array<'admin' | 'teacher'>;
    }>;
  }> = [
    {
      groupLabel: 'Ringkasan Utama',
      items: [
        { id: 'overview', label: 'Dashboard Overview', icon: LayoutDashboard, roles: ['admin'] },
        { id: 'teacher_profile', label: 'Dashboard & Profil', icon: UserCog, roles: ['teacher'] },
      ],
    },
    {
      groupLabel: 'Pelaksanaan Ujian',
      items: [
        { id: 'bank', label: '1. Bank Soal', icon: BookOpen, roles: ['admin', 'teacher'] },
        { id: 'orchestrator', label: '2. Manajemen Ujian', icon: Layers, roles: ['admin', 'teacher'] },
        { id: 'monitor', label: '3. Pemantauan Live', icon: MonitorCheck, roles: ['admin', 'teacher'] },
        { id: 'analytics', label: '4. Nilai & Koreksi', icon: BarChart3, roles: ['admin', 'teacher'] },
      ],
    },
    {
      groupLabel: 'Papan Peringkat',
      items: [
        { id: 'leaderboard', label: 'Papan Peringkat', icon: Trophy, roles: ['admin', 'teacher'] },
      ],
    },
    {
      groupLabel: 'Simulasi & Dokumen',
      items: [
        { id: 'simulation', label: 'Simulasi & Laporan Uji', icon: FlaskConical, roles: ['admin', 'teacher'] },
        { id: 'qr_cards', label: 'Cetak Kartu QR', icon: QrCode, roles: ['admin'] },
        { id: 'documents', label: 'Berita Acara & Laporan', icon: FileText, roles: ['admin'] },
        { id: 'archive', label: 'Arsip Bank & Ujian', icon: Archive, roles: ['admin', 'teacher'] },
      ],
    },
    {
      groupLabel: 'Administrasi & Sistem',
      items: [
        {
          id: 'academic',
          label: user.role === 'teacher' ? 'Siswa Kelas Saya' : 'Akun, Siswa & Ruang',
          icon: Users,
          roles: ['admin', 'teacher'],
        },
        { id: 'branding', label: 'Identitas & White Label', icon: Building2, roles: ['admin'] },
        { id: 'ai_integration', label: 'API Google & AI', icon: Cpu, roles: ['admin'] },
        { id: 'exambrowser', label: 'Exam Browser & Kiosk', icon: Smartphone, roles: ['admin'] },
        { id: 'backup_audit', label: 'Backup, Audit & Reset DB', icon: DatabaseBackup, roles: ['admin'] },
      ],
    },
  ];

  const isTeacherItemAllowed = (id: NavSection): boolean => {
    if (user.role !== 'teacher') return true;
    const p = user.permissions;
    if (!p) return id !== 'academic';
    switch (id) {
      case 'teacher_profile':
        return true;
      case 'bank':
        return p.canManageQuestionBank;
      case 'orchestrator':
        return p.canManageExams;
      case 'monitor':
        return p.canMonitorLive;
      case 'analytics':
        return p.canGradeAndAnalytics;
      case 'leaderboard':
        return p.canGradeAndAnalytics || p.canMonitorLive;
      case 'simulation':
        return p.canAccessSimulation;
      case 'archive':
        return p.canManageQuestionBank || p.canManageExams;
      case 'academic':
        return p.canManageStudents;
      default:
        return false;
    }
  };

  const allowedGroups = navGroups
    .map((g) => ({
      groupLabel: g.groupLabel,
      items: g.items.filter(
        (item) =>
          item.roles.includes(user.role as 'admin' | 'teacher') && isTeacherItemAllowed(item.id)
      ),
    }))
    .filter((g) => g.items.length > 0);
  const allowedNav = allowedGroups.flatMap((g) => g.items);
  const currentNavMeta =
    activeNav === 'guide'
      ? { id: 'guide' as NavSection, label: 'Panduan CBT' }
      : allowedNav.find((n) => n.id === activeNav) || allowedNav[0];

  return (
    <div className="min-h-screen flex overflow-x-hidden" style={getBrandingBackgroundStyle(branding)}>
      {/* Desktop Collapsible Sidebar (256px <-> 72px) */}
      <aside
        className={`no-print hidden lg:flex shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-200 ${
          sidebarMinimized ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`flex items-center border-b border-slate-200 py-4 ${
            sidebarMinimized ? 'justify-center px-2 flex-col gap-2' : 'justify-between gap-2 px-4'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg text-white"
              style={!branding.schoolLogoUrl ? { backgroundColor: branding.primaryColor } : undefined}
            >
              {branding.schoolLogoUrl ? (
                <img
                  src={branding.schoolLogoUrl}
                  alt={`Logo ${branding.schoolName}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              ) : (
                <ShieldCheck className="h-4.5 w-4.5" />
              )}
            </div>
            {!sidebarMinimized && (
              <div className="min-w-0 leading-tight">
                <span
                  className="block font-display text-sm font-bold tracking-tight truncate"
                  style={{ color: branding.primaryColor }}
                >
                  {branding.appName}
                </span>
                <span className="block text-[10px] text-slate-500 truncate">
                  {branding.schoolName}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebarMinimized}
            title={sidebarMinimized ? 'Perluas Sidebar' : 'Minimize Sidebar ke Ikon'}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer shrink-0"
          >
            {sidebarMinimized ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className={`flex-1 overflow-y-auto ${sidebarMinimized ? 'p-2 space-y-2' : 'p-3 space-y-3'}`}>
          {allowedGroups.map((group) => {
            const isCollapsed = !sidebarMinimized && Boolean(collapsedGroups[group.groupLabel]);
            return (
              <div
                key={group.groupLabel}
                className={sidebarMinimized ? 'space-y-1 border-b border-slate-100 pb-2 last:border-b-0' : 'space-y-1'}
              >
                {!sidebarMinimized && (
                  <button
                    type="button"
                    onClick={() => toggleNavGroup(group.groupLabel)}
                    className="flex w-full items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="truncate">{group.groupLabel}</span>
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    )}
                  </button>
                )}
                {!isCollapsed &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={sidebarMinimized ? item.label : undefined}
                        onClick={() => setActiveNav(item.id)}
                        className={`flex w-full items-center rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          sidebarMinimized ? 'justify-center px-2' : 'gap-2.5 px-3 text-left'
                        } ${
                          active
                            ? 'bg-[#0F294D] text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!sidebarMinimized && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        <div className={`border-t border-slate-200 space-y-2 ${sidebarMinimized ? 'p-2' : 'p-4'}`}>
          {!sidebarMinimized && (
            <div>
              <p className="text-xs font-bold text-slate-900 truncate">{user.name}</p>
              <p className="text-[11px] text-slate-500 truncate">
                {user.role === 'admin'
                  ? 'Admin & Proktor Utama'
                  : `Guru ${user.subject || 'Mata Pelajaran'}`}
              </p>
            </div>
          )}
          <button
            type="button"
            title="Panduan CBT"
            onClick={() => setActiveNav('guide')}
            className={`flex w-full items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
              activeNav === 'guide'
                ? 'border-[#0F294D] bg-[#0F294D] text-white'
                : 'border-slate-200 text-[#0F294D] hover:bg-slate-50'
            }`}
          >
            <BookMarked className="h-3.5 w-3.5 shrink-0" />
            {!sidebarMinimized && <span>Panduan CBT</span>}
          </button>
          <button
            type="button"
            title="Keluar Akun"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!sidebarMinimized && <span>Keluar Akun</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 bg-white border-r border-slate-200 flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 leading-tight">
                <span
                  className="block font-display text-sm font-bold truncate"
                  style={{ color: branding.primaryColor }}
                >
                  {branding.appName}
                </span>
                <span className="block text-[10px] text-slate-500 truncate">
                  {branding.schoolName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500 cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-4 overflow-y-auto">
              {allowedGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-1">
                  <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {group.groupLabel}
                  </p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveNav(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold ${
                          active ? 'bg-[#0F294D] text-white' : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="border-t border-slate-200 p-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setActiveNav('guide');
                  setMobileMenuOpen(false);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2.5 text-xs font-semibold text-[#0F294D]"
              >
                <BookMarked className="h-3.5 w-3.5" />
                Panduan CBT
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2.5 text-xs font-semibold text-slate-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full">
        {/* Contextual Top Bar */}
        <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs px-3.5 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex items-center justify-center rounded-lg border border-slate-200 h-10 w-10 text-slate-700 cursor-pointer shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="truncate text-xs sm:text-sm text-slate-500">
              <span className="hidden sm:inline">{user.role === 'admin' ? 'Admin Cloud' : 'Ruang Guru'}</span>
              <span className="hidden sm:inline mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{currentNavMeta?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="hidden md:block">
              <NetworkControlBar
                pendingSyncCount={pendingSyncCount}
                isSyncing={isSyncingOutbox}
                onSyncNow={() => void syncOutboxNow()}
              />
            </div>
            {user.role === 'admin' && (
              <button
                type="button"
                role="switch"
                aria-checked={branding.showDemoAccounts}
                disabled={togglingDemoAccounts}
                onClick={() => void handleToggleDemoAccounts()}
                title={
                  branding.showDemoAccounts
                    ? 'One-Click Demo di halaman awal sedang aktif. Klik untuk menonaktifkan.'
                    : 'One-Click Demo di halaman awal sedang nonaktif. Klik untuk mengaktifkan.'
                }
                className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <span className="hidden sm:inline">Fitur Uji Coba</span>
                <span className="sm:hidden">Uji Coba</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    branding.showDemoAccounts ? 'bg-emerald-600' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      branding.showDemoAccounts ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            )}
            <PWAInstallButton />
          </div>
        </header>

        <main
          className={`mx-auto w-full min-w-0 flex-1 p-3.5 sm:p-6 lg:p-8 ${
            activeNav === 'monitor' || sidebarMinimized ? 'max-w-[1720px]' : 'max-w-[1320px]'
          }`}
        >
          <ChunkErrorBoundary>
            <Suspense
              fallback={
                <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-xs font-medium text-slate-500">
                  Memuat modul halaman...
                </div>
              }
            >
          {activeNav === 'overview' && user.role === 'admin' && (
            <AdminOverviewDashboard
              user={user}
              branding={branding}
              wsConnected={wsConnected}
              liveEventCounter={liveEventCounter}
              onNavigate={(section) => setActiveNav(section)}
              onOpenExamMonitor={(examId) => {
                setMonitorExamId(examId);
                setActiveNav('monitor');
              }}
            />
          )}

          {activeNav === 'teacher_profile' && user.role === 'teacher' && (
            <TeacherProfileDashboard
              user={user}
              branding={branding}
              exams={exams}
              onProfileUpdated={(updatedTeacher) => setUser(updatedTeacher)}
              onNavigate={(target) => setActiveNav(target)}
            />
          )}

          {activeNav === 'academic' && (user.role === 'admin' || user.permissions?.canManageStudents) && (
            <AdminAcademicSetup
              exams={exams}
              currentUserId={user.id}
              userRole={user.role as 'admin' | 'teacher'}
              onExamsChanged={() => void loadExams()}
              onOpenQuestionBank={(examId) => {
                setSelectedExamId(examId);
                setActiveNav('bank');
              }}
              onOpenExamManager={() => setActiveNav('orchestrator')}
              onCurrentUserUpdated={(updatedAdmin) => {
                setUser(updatedAdmin);
                void loadBranding();
              }}
            />
          )}

          {activeNav === 'branding' && user.role === 'admin' && (
            <AdminBrandingSettings
              branding={branding}
              currentUser={user}
              onBrandingUpdated={(next) => setBranding(next)}
              onCurrentUserUpdated={(updatedAdmin) => {
                setUser(updatedAdmin);
                void loadBranding();
              }}
            />
          )}

          {activeNav === 'orchestrator' && (
            <AdminCrossGradeOrchestrator
              exams={exams}
              userRole={user.role}
              currentUserId={user.id}
              canManageExams={user.role === 'admin' || user.permissions?.canManageExams !== false}
              liveEventCounter={liveEventCounter}
              preselectedBankId={preselectedBankId}
              onConsumePreselectedBank={() => setPreselectedBankId(null)}
              onExamsChanged={() => void loadExams()}
              onOpenMonitor={(examId, gradeLevel) => {
                setMonitorExamId(examId);
                setMonitorGradeFilter(gradeLevel);
                setActiveNav('monitor');
              }}
              onOpenQuestionBank={() => setActiveNav('bank')}
            />
          )}

          {activeNav === 'monitor' && (
            <AdminCloudMonitor
              exams={exams}
              selectedExamId={monitorExamId}
              onSelectExam={setMonitorExamId}
              initialGradeFilter={monitorGradeFilter}
              onExamsChanged={() => void loadExams()}
              wsConnected={wsConnected}
              liveEventCounter={liveEventCounter}
              latestWsSession={latestWsSession}
              latestWsLog={latestWsLog}
            />
          )}

          {activeNav === 'analytics' && (
            <TeacherAnalyticsAndGrading
              exams={exams}
              selectedExamId={selectedExamId}
              onSelectExam={setSelectedExamId}
              branding={branding}
              userRole={user.role}
              onExamsChanged={() => void loadExams()}
            />
          )}

          {activeNav === 'leaderboard' && (
            <LeaderboardPage
              mode="dashboard"
              branding={branding}
              userRole={user.role}
              exams={exams}
              onBrandingUpdated={(next) => setBranding(next)}
              onExamsChanged={() => void loadExams()}
            />
          )}

          {activeNav === 'bank' && (
            <TeacherQuestionBank
              currentUserId={user.id}
              userRole={user.role}
              onScheduleBank={
                user.role === 'admin' || user.permissions?.canManageExams !== false
                  ? (bankId) => {
                      setPreselectedBankId(bankId);
                      setActiveNav('orchestrator');
                    }
                  : undefined
              }
              onBanksChanged={() => void loadExams()}
            />
          )}

          {activeNav === 'simulation' && (
            <AdminSimulationCenter
              userRole={user.role as 'admin' | 'teacher'}
              onSimulationsChanged={() => void loadExams()}
            />
          )}

          {activeNav === 'qr_cards' && user.role === 'admin' && (
            <AdminDocumentsCenter
              user={user}
              branding={branding}
              exams={exams}
              selectedExamId={selectedExamId}
              onSelectExam={setSelectedExamId}
              mode="qr_cards"
            />
          )}

          {activeNav === 'documents' && user.role === 'admin' && (
            <AdminDocumentsCenter
              user={user}
              branding={branding}
              exams={exams}
              selectedExamId={selectedExamId}
              onSelectExam={setSelectedExamId}
              mode="admin_docs"
            />
          )}

          {activeNav === 'backup_audit' && user.role === 'admin' && (
            <AdminBackupAuditCenter
              branding={branding}
              onDataRestored={(nextBranding) => {
                if (nextBranding) setBranding(nextBranding);
                void loadBranding();
                void loadExams();
              }}
            />
          )}

          {activeNav === 'archive' && (user.role === 'admin' || user.permissions?.canManageQuestionBank || user.permissions?.canManageExams) && (
            <AdminArchiveCenter
              exams={exams}
              currentUserId={user.id}
              userRole={user.role}
              onExamsChanged={() => void loadExams()}
              onRestoreBankNavigate={(bankId) => {
                setPreselectedBankId(bankId);
                setActiveNav('bank');
              }}
            />
          )}

          {activeNav === 'ai_integration' && user.role === 'admin' && <AdminAiIntegration />}

          {activeNav === 'exambrowser' && user.role === 'admin' && (
            <AdminExamBrowserCenter branding={branding} />
          )}

          {activeNav === 'guide' && (
            <CbtStepByStepGuide
              defaultRole={user.role}
              onNavigateSection={(target) => {
                if ((target === 'ai_integration' || target === 'academic') && user.role !== 'admin') return;
                setActiveNav(target);
              }}
            />
          )}
            </Suspense>
          </ChunkErrorBoundary>
        </main>
      </div>
    </div>
  );
}
