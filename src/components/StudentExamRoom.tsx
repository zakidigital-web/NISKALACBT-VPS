import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Flag,
  LayoutGrid,
  Lock,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  ScanFace,
  Wifi,
  X,
} from 'lucide-react';
import { apiFetch, isEffectivelyOnline, isSimulatedOffline, setSimulatedOffline } from '../lib/apiClient';
import { requestCameraStream } from '../lib/cameraHelper';
import { encryptExamPayloadE2EE } from '../lib/e2eeClient';
import {
  clearExamDraft,
  enqueueEncryptedSubmission,
  loadExamDraft,
  saveExamDraft,
} from '../lib/offlineStore';
import { useOnlineStatus } from '../hooks/usePWA';
import { getBrandingBackgroundStyle } from '../lib/brandingDefaults';
import { MathText } from './MathText';
import type { AiProctoringVerdict, Exam, Question, SchoolBranding, UserProfile } from '../types/cbt';

interface StudentExamRoomProps {
  user: UserProfile;
  branding?: SchoolBranding;
  sessionId: string;
  exam: Exam;
  questions: Question[];
  publicKeyPem: string;
  initialViolations: number;
  initialLocked: boolean;
  initialExtraMinutes?: number;
  proctorCommand: {
    command: string;
    message: string;
    addedMinutes?: number;
    totalExtraMinutes?: number;
    timestamp: number;
  } | null;
  onExamCompleted: (summary: {
    submittedOnline: boolean;
    percentage?: number;
    passedKkm?: boolean;
    showScoreToStudent?: boolean;
    e2eeDigest: string;
    essayGraded?: boolean;
  }) => void;
  onExitToDashboard: () => void;
}

export const StudentExamRoom: React.FC<StudentExamRoomProps> = ({
  user,
  branding,
  sessionId,
  exam,
  questions,
  publicKeyPem,
  initialViolations,
  initialLocked,
  initialExtraMinutes = 0,
  proctorCommand,
  onExamCompleted,
  onExitToDashboard,
}) => {
  const isOnline = useOnlineStatus();
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(
    (exam.durationMinutes + initialExtraMinutes) * 60
  );
  const appliedExtraMinutesRef = useRef<number>(initialExtraMinutes);
  const [extraTimeBanner, setExtraTimeBanner] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<'normal' | 'large'>('normal');

  // Anti-cheat & AI Proctoring states
  const [violationsCount, setViolationsCount] = useState(initialViolations);
  const [lockCount, setLockCount] = useState(0);
  const [isLocked, setIsLocked] = useState(initialLocked);
  const [integrityScore, setIntegrityScore] = useState(Math.max(20, 100 - initialViolations * 18));
  const [warningModal, setWarningModal] = useState<{ title: string; message: string } | null>(null);
  const [offlineViolations, setOfflineViolations] = useState<
    Array<{ eventType: string; description: string; timestamp: string }>
  >([]);

  // Webcam & AI Vision states
  const cameraRequired = exam.proctoringEnabled !== false;
  const aiVisionEnabled = cameraRequired && exam.aiProctoringEnabled !== false;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [aiScanning, setAiScanning] = useState(false);
  const [aiStatusText, setAiStatusText] = useState(() =>
    !cameraRequired
      ? 'Pengawasan kamera dinonaktifkan oleh Admin · Anti-Cheat browser tetap aktif'
      : aiVisionEnabled
        ? 'Menunggu verifikasi kamera AI Proctoring...'
        : 'Menghubungkan kamera pengawas (Non-AI)...'
  );
  const [aiErrorText, setAiErrorText] = useState<string | null>(null);

  // Submission & Mobile Sheet states
  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [showFlaggedWarningModal, setShowFlaggedWarningModal] = useState(false);
  const [autoUnlockInfo, setAutoUnlockInfo] = useState<{
    mode: 'manual' | 'custom' | 'progressive';
    intervalMinutes: number;
    lockCount: number;
    unlockAtMs: number | null;
    remainingSeconds: number | null;
  }>({ mode: 'manual', intervalMinutes: 0, lockCount: 0, unlockAtMs: null, remainingSeconds: null });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastSavedText, setLastSavedText] = useState('Tersimpan lokal (IndexedDB)');
  const [mobileSheet, setMobileSheet] = useState<'none' | 'nav' | 'proctor'>('none');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const isLockedRef = useRef(isLocked);
  isLockedRef.current = isLocked;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const lastViolationTsRef = useRef(0);
  const lastFrameSigRef = useRef<Uint8Array | null>(null);
  const lastAiVerdictNormalRef = useRef(true);
  const consecutiveSkipsRef = useRef(0);
  const getFullscreenElement = () =>
    typeof document !== 'undefined'
      ? document.fullscreenElement ||
        (document as unknown as { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
      : null;

  const canUseFullscreenApi =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement.requestFullscreen ||
        (document.documentElement as unknown as { webkitRequestFullscreen?: () => Promise<void> })
          .webkitRequestFullscreen
    );

  const [isFullscreen, setIsFullscreen] = useState<boolean>(Boolean(getFullscreenElement()));

  const wasFullscreenRef = useRef<boolean>(Boolean(getFullscreenElement()));

  useEffect(() => {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (!getFullscreenElement()) {
      if (docEl.requestFullscreen) {
        void docEl.requestFullscreen().catch(() => {});
      } else if (docEl.webkitRequestFullscreen) {
        void Promise.resolve(docEl.webkitRequestFullscreen()).catch(() => {});
      }
    }
    const handleFsChange = () => {
      const nowFs = Boolean(getFullscreenElement());
      setIsFullscreen(nowFs);
      if (nowFs) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current && !isLockedRef.current && !submittingRef.current) {
        void recordViolation(
          'fullscreen_exit',
          'Siswa keluar dari mode Layar Penuh saat ujian berlangsung.'
        );
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  // 1. Restore any existing IndexedDB offline draft on mount
  useEffect(() => {
    void (async () => {
      const draft = await loadExamDraft(sessionId);
      if (draft) {
        setAnswers(draft.answers || {});
        setFlaggedIds(draft.flaggedIds || []);
        if (draft.remainingSeconds > 0) setRemainingSeconds(draft.remainingSeconds);
        setOfflineViolations(draft.offlineViolations || []);
      }
    })();
  }, [sessionId]);

  // 2. Persist every change immediately to IndexedDB
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void saveExamDraft({
        sessionId,
        exam,
        questions,
        publicKeyPem,
        answers,
        flaggedIds,
        remainingSeconds,
        offlineViolations,
        updatedAt: new Date().toISOString(),
      }).then(() => {
        setLastSavedText(`Cadangan lokal ${new Date().toLocaleTimeString('id-ID')}`);
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [answers, flaggedIds, remainingSeconds, offlineViolations, sessionId, exam, questions, publicKeyPem]);

  const handleFinalSubmitRef = useRef<() => Promise<void>>(async () => {});

  // 3. Countdown timer + auto-submit when time reaches 0
  useEffect(() => {
    if (isLocked) return;
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isLocked]);

  useEffect(() => {
    if (remainingSeconds === 0 && !isLocked && !submittingRef.current) {
      void handleFinalSubmitRef.current();
    }
  }, [remainingSeconds, isLocked]);

  // 4. React to Admin/Proctor real-time commands via WebSocket
  useEffect(() => {
    if (!proctorCommand) return;
    if (proctorCommand.command === 'unlock') {
      setIsLocked(false);
      setViolationsCount(0);
      setWarningModal({
        title: 'Sesi Dibuka Kembali oleh Pengawas',
        message: proctorCommand.message,
      });
    } else if (proctorCommand.command === 'warn') {
      setWarningModal({
        title: 'Peringatan Langsung dari Pengawas',
        message: proctorCommand.message,
      });
    } else if (proctorCommand.command === 'extra_time') {
      const added = Math.max(0, Number(proctorCommand.addedMinutes || 0));
      const totalExtra = Number(proctorCommand.totalExtraMinutes || 0);
      if (added > 0) {
        if (totalExtra > appliedExtraMinutesRef.current) {
          const deltaMin = totalExtra - appliedExtraMinutesRef.current;
          appliedExtraMinutesRef.current = totalExtra;
          setRemainingSeconds((prev) => prev + deltaMin * 60);
        } else if (totalExtra === 0) {
          appliedExtraMinutesRef.current += added;
          setRemainingSeconds((prev) => prev + added * 60);
        }
        setExtraTimeBanner(proctorCommand.message || `Pengawas menambahkan waktu ujian +${added} menit.`);
      }
    } else if (proctorCommand.command === 'force_submit') {
      void handleFinalSubmitRef.current();
    } else if (proctorCommand.command === 'reset_session') {
      void (async () => {
        await clearExamDraft(sessionId);
        streamRef.current?.getTracks().forEach((t) => t.stop());
        if (document.fullscreenElement && document.exitFullscreen) {
          void document.exitFullscreen().catch(() => {});
        }
        window.alert(
          proctorCommand.message ||
            'Pengerjaan ujian Anda telah direset dari awal oleh Pengawas/Admin. Silakan mulai ulang ujian.'
        );
        onExitToDashboard();
      })();
    }
  }, [proctorCommand, sessionId, onExitToDashboard]);

  useEffect(() => {
    if (!extraTimeBanner) return;
    const t = window.setTimeout(() => setExtraTimeBanner(null), 9000);
    return () => window.clearTimeout(t);
  }, [extraTimeBanner]);

  // 5. Heartbeat sync to Admin Cloud Monitor every 12 seconds when online
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!isEffectivelyOnline() || submittingRef.current) return;
      const answeredCount = Object.keys(answers).filter((k) => {
        const v = answers[k];
        if (Array.isArray(v)) return v.length > 0;
        if (typeof v === 'object' && v !== null) return Object.keys(v).length > 0;
        return Boolean(v && String(v).trim());
      }).length;

      void apiFetch<{
        session: {
          status: string;
          violationsCount: number;
          integrityScore: number;
          extraMinutes?: number;
        };
        autoUnlockMode?: 'manual' | 'custom' | 'progressive';
        autoUnlockMinutes?: number;
        lockCount?: number;
        unlockAt?: string | null;
      }>(`/api/sessions/${sessionId}/heartbeat`, {
        method: 'POST',
        body: JSON.stringify({ answeredCount, syncStatus: 'synced' }),
      })
        .then((res) => {
          if (res.lockCount !== undefined) {
            setLockCount(Number(res.lockCount || 0));
          }
          if (res.session.status === 'locked') {
            setIsLocked(true);
            const mins = Number(res.autoUnlockMinutes || 0);
            const unlockAtMs = res.unlockAt ? Date.parse(res.unlockAt) : null;
            setAutoUnlockInfo({
              mode: res.autoUnlockMode || (mins > 0 ? 'custom' : 'manual'),
              intervalMinutes: mins,
              lockCount: Number(res.lockCount || 1),
              unlockAtMs: unlockAtMs && !Number.isNaN(unlockAtMs) ? unlockAtMs : null,
              remainingSeconds:
                unlockAtMs && !Number.isNaN(unlockAtMs)
                  ? Math.max(0, Math.ceil((unlockAtMs - Date.now()) / 1000))
                  : null,
            });
          }
          if (res.session.status === 'in_progress' && isLockedRef.current) {
            setIsLocked(false);
            setViolationsCount(res.session.violationsCount);
            setAutoUnlockInfo({
              mode: 'manual',
              intervalMinutes: 0,
              lockCount: 0,
              unlockAtMs: null,
              remainingSeconds: null,
            });
          }
          const serverExtra = Number(res.session.extraMinutes || 0);
          if (serverExtra > appliedExtraMinutesRef.current) {
            const deltaMin = serverExtra - appliedExtraMinutesRef.current;
            appliedExtraMinutesRef.current = serverExtra;
            setRemainingSeconds((prev) => prev + deltaMin * 60);
            setExtraTimeBanner(
              `Pengawas menambahkan waktu ujian +${deltaMin} menit (Total tambahan +${serverExtra} menit).`
            );
          }
          setIntegrityScore(res.session.integrityScore);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('direset') || msg.includes('Sesi tidak ditemukan')) {
            void clearExamDraft(sessionId).then(() => {
              streamRef.current?.getTracks().forEach((t) => t.stop());
              onExitToDashboard();
            });
          }
        });
    }, 12_000);
    return () => window.clearInterval(interval);
  }, [answers, sessionId]);

  // 5b. Live Auto-Unlock Countdown & Status Polling when Student is Locked
  useEffect(() => {
    if (!isLocked) return;

    const checkUnlockStatus = () => {
      if (!isEffectivelyOnline()) return;
      void apiFetch<{
        status: string;
        violationsCount: number;
        lockCount?: number;
        autoUnlockMode?: 'manual' | 'custom' | 'progressive';
        autoUnlockMinutes: number;
        unlockAt: string | null;
      }>(`/api/sessions/${sessionId}/unlock-status`)
        .then((res) => {
          if (res.lockCount !== undefined) {
            setLockCount(Number(res.lockCount || 0));
          }
          if (res.status === 'in_progress') {
            setIsLocked(false);
            setViolationsCount(res.violationsCount);
            setAutoUnlockInfo({
              mode: 'manual',
              intervalMinutes: 0,
              lockCount: 0,
              unlockAtMs: null,
              remainingSeconds: null,
            });
            return;
          }
          const mins = Number(res.autoUnlockMinutes || 0);
          const unlockAtMs = res.unlockAt ? Date.parse(res.unlockAt) : null;
          setAutoUnlockInfo({
            mode: res.autoUnlockMode || (mins > 0 ? 'custom' : 'manual'),
            intervalMinutes: mins,
            lockCount: Number(res.lockCount || 1),
            unlockAtMs: unlockAtMs && !Number.isNaN(unlockAtMs) ? unlockAtMs : null,
            remainingSeconds:
              unlockAtMs && !Number.isNaN(unlockAtMs)
                ? Math.max(0, Math.ceil((unlockAtMs - Date.now()) / 1000))
                : null,
          });
        })
        .catch(() => {
          // ignore transient offline error while locked
        });
    };

    checkUnlockStatus();
    const pollTimer = window.setInterval(checkUnlockStatus, 5000);
    const tickTimer = window.setInterval(() => {
      setAutoUnlockInfo((prev) => {
        if (!prev.unlockAtMs || prev.intervalMinutes <= 0) return prev;
        const rem = Math.max(0, Math.ceil((prev.unlockAtMs - Date.now()) / 1000));
        if (rem === 0 && prev.remainingSeconds !== 0) {
          checkUnlockStatus();
        }
        return { ...prev, remainingSeconds: rem };
      });
    }, 1000);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
    };
  }, [isLocked, sessionId]);

  // 6. Real-time Webcam setup (only when cameraRequired is enabled by Admin)
  const startCamera = useCallback(async () => {
    if (!cameraRequired) return;
    setCameraError(null);
    const camResult = await requestCameraStream({
      facingMode: 'user',
      width: 320,
      height: 240,
    });
    if (!camResult.stream) {
      setCameraActive(false);
      setCameraError(
        camResult.errorMessage ||
          (aiVisionEnabled
            ? 'Izin kamera belum aktif. Izinkan kamera untuk pengawasan AI Proctoring penuh.'
            : 'Izin kamera belum aktif. Izinkan kamera agar pengawas dapat memantau sesi Anda.')
      );
      return;
    }
    streamRef.current = camResult.stream;
    if (videoRef.current) {
      videoRef.current.srcObject = camResult.stream;
    }
    setCameraActive(true);
    setAiStatusText(
      aiVisionEnabled
        ? 'Kamera aktif · AI Proctoring siap memindai'
        : 'Kamera pengawas aktif (Non-AI · Dipantau langsung proktor)'
    );
  }, [cameraRequired, aiVisionEnabled]);

  useEffect(() => {
    if (!cameraRequired) return;
    void startCamera();
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraRequired, startCamera]);

  // 7. Record anti-cheat violation (3-step policy -> auto-lock at 3/3)
  const recordViolation = useCallback(
    async (eventType: string, description: string) => {
      if (isLockedRef.current || submittingRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastViolationTsRef.current < 2500) return; // debounce duplicate blur+visibility
      lastViolationTsRef.current = nowMs;

      if (!isEffectivelyOnline()) {
        const nextCount = violationsCount + 1;
        setViolationsCount(nextCount);
        setIntegrityScore((prev) => Math.max(10, prev - 18));
        setOfflineViolations((prev) => [
          ...prev,
          { eventType, description, timestamp: new Date().toISOString() },
        ]);
        if (nextCount >= exam.maxViolations) {
          setIsLocked(true);
        } else {
          setWarningModal({
            title: `Peringatan Anti-Cheat (${nextCount}/${exam.maxViolations})`,
            message: `${description} Jika mencapai ${exam.maxViolations} pelanggaran, ujian akan terkunci otomatis.`,
          });
        }
        return;
      }

      try {
        const res = await apiFetch<{
          session: { violationsCount: number; integrityScore: number };
          locked: boolean;
          lockCount?: number;
          autoUnlockMode?: 'manual' | 'custom' | 'progressive';
          autoUnlockMinutes?: number;
          unlockAt?: string | null;
        }>(`/api/sessions/${sessionId}/violation`, {
          method: 'POST',
          body: JSON.stringify({ eventType, description }),
        });
        setViolationsCount(res.session.violationsCount);
        setIntegrityScore(res.session.integrityScore);
        if (res.lockCount !== undefined) {
          setLockCount(Number(res.lockCount || 0));
        }
        if (res.locked) {
          setIsLocked(true);
          setWarningModal(null);
          const mins = Number(res.autoUnlockMinutes || 0);
          const unlockAtMs = res.unlockAt ? Date.parse(res.unlockAt) : null;
          setAutoUnlockInfo({
            mode: res.autoUnlockMode || (mins > 0 ? 'custom' : 'manual'),
            intervalMinutes: mins,
            lockCount: Number(res.lockCount || 1),
            unlockAtMs: unlockAtMs && !Number.isNaN(unlockAtMs) ? unlockAtMs : null,
            remainingSeconds:
              unlockAtMs && !Number.isNaN(unlockAtMs)
                ? Math.max(0, Math.ceil((unlockAtMs - Date.now()) / 1000))
                : null,
          });
        } else {
          setWarningModal({
            title: `Peringatan Anti-Cheat (${res.session.violationsCount}/${exam.maxViolations})`,
            message: `${description} Pelanggaran tercatat di dasbor pengawas. Pelanggaran ke-${exam.maxViolations} akan mengunci sesi ujian secara otomatis.`,
          });
        }
      } catch {
        // fallback local count
      }
    },
    [exam.maxViolations, sessionId, violationsCount]
  );

  // 8. Hardened Cross-Browser Anti-Cheat Listeners (without SEB)
  useEffect(() => {
    const initialWidth = window.innerWidth;
    const initialHeight = window.innerHeight;
    let resizeCheckTimer: number | null = null;

    const handleVisibility = () => {
      if (document.hidden) {
        void recordViolation(
          'tab_switch',
          'Terdeteksi berpindah tab, membuka aplikasi lain, atau meminimalkan jendela ujian.'
        );
      }
    };
    const handleBlur = () => {
      void recordViolation(
        'window_blur',
        'Fokus jendela ujian berpindah ke aplikasi lain, floating app, atau jendela lain.'
      );
    };
    const handleResize = () => {
      if (resizeCheckTimer) window.clearTimeout(resizeCheckTimer);
      resizeCheckTimer = window.setTimeout(() => {
        if (isLockedRef.current || submittingRef.current) return;
        const wRatio = window.innerWidth / Math.max(1, initialWidth);
        const hRatio = window.innerHeight / Math.max(1, initialHeight);
        // Detect split-screen / floating window resize (>25% width drop, or significant height drop on large screens)
        if (wRatio < 0.75 || (initialWidth >= 768 && hRatio < 0.7)) {
          void recordViolation(
            'split_screen_resize',
            `Ukuran layar menyusut drastis (${window.innerWidth}x${window.innerHeight}), terindikasi split-screen atau jendela mengambang.`
          );
        }
      }, 450);
    };
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const handleSelectStart = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      e.preventDefault();
    };
    const handleDragStart = (e: DragEvent) => {
      e.preventDefault();
    };
    const handleClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      void recordViolation('copy_paste_attempt', 'Percobaan menyalin/memotong/menempel teks soal diblokir sistem.');
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const upper = e.key.toUpperCase();
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'J', 'C', 'S'].includes(upper)) ||
        ((e.ctrlKey || e.metaKey) && ['U', 'C', 'V', 'X', 'P', 'S'].includes(upper))
      ) {
        e.preventDefault();
        const label = upper === 'P' ? 'Print/Cetak' : upper === 'S' ? 'Simpan/Screenshot' : e.key;
        void recordViolation('forbidden_shortcut', `Pintasan terlarang (${label}) terdeteksi saat ujian.`);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (
        e.key === 'PrintScreen' ||
        (e.metaKey && e.shiftKey && ['3', '4', '5', 'S'].includes(e.key.toUpperCase()))
      ) {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
        void recordViolation(
          'screenshot_shortcut',
          'Terdeteksi penekanan tombol tangkap layar (PrintScreen / Screenshot shortcut).'
        );
      }
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittingRef.current && !isLockedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    // Multi-tab detection using BroadcastChannel
    let bc: BroadcastChannel | null = null;
    const tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(`niskala_exam_lock_${sessionId}`);
      bc.postMessage({ type: 'tab_opened', tabId });
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'tab_opened' && ev.data?.tabId !== tabId) {
          void recordViolation(
            'multi_tab_attempt',
            'Terdeteksi upaya membuka sesi ujian yang sama pada tab/jendela browser ganda.'
          );
        }
      };
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('resize', handleResize);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('selectstart', handleSelectStart);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      if (resizeCheckTimer) window.clearTimeout(resizeCheckTimer);
      if (bc) bc.close();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('selectstart', handleSelectStart);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [recordViolation, sessionId]);

  // 9. Periodic Real-Time Camera Snapshot / AI Proctoring Frame Check
  const runAiCameraScan = useCallback(async () => {
    if (!cameraRequired || !cameraActive || !videoRef.current || !canvasRef.current || isLockedRef.current) return;
    if (!isEffectivelyOnline()) {
      setAiStatusText(
        aiVisionEnabled
          ? 'Mode offline — pemindaian AI ditunda hingga online'
          : 'Mode offline — pengiriman snapshot kamera ditunda hingga online'
      );
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return;

    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Lightweight 16x12 luminance signature to skip redundant AI Vision calls on static scenes
    let skipAi = false;
    try {
      const imgData = ctx.getImageData(0, 0, 256, 192).data;
      const sig = new Uint8Array(192);
      let k = 0;
      for (let y = 0; y < 192; y += 16) {
        for (let x = 0; x < 256; x += 16) {
          const i = (y * 256 + x) * 4;
          sig[k++] = (imgData[i] * 77 + imgData[i + 1] * 150 + imgData[i + 2] * 29) >> 8;
        }
      }
      if (lastFrameSigRef.current && lastAiVerdictNormalRef.current && consecutiveSkipsRef.current < 2) {
        let diffSum = 0;
        for (let idx = 0; idx < sig.length; idx++) {
          diffSum += Math.abs(sig[idx] - lastFrameSigRef.current[idx]);
        }
        if (diffSum / sig.length < 4.0) {
          skipAi = true;
          consecutiveSkipsRef.current += 1;
        }
      }
      if (!skipAi) {
        lastFrameSigRef.current = sig;
        consecutiveSkipsRef.current = 0;
      }
    } catch {
      skipAi = false;
    }

    const imageDataUrl = canvas.toDataURL('image/jpeg', 0.42);

    setAiScanning(true);
    setAiErrorText(null);
    try {
      const res = await apiFetch<{
        verdict: AiProctoringVerdict;
        session: { violationsCount: number; integrityScore: number };
        locked: boolean;
        aiUsed?: boolean;
      }>(`/api/sessions/${sessionId}/proctor-frame`, {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl, skipAi }),
      });

      if (res.aiUsed !== false) {
        lastAiVerdictNormalRef.current = !res.verdict.anomalyDetected;
      }

      if (res.aiUsed === false || !aiVisionEnabled) {
        setAiStatusText(res.verdict.summary || 'Kamera pengawas aktif (Non-AI · Dipantau proktor)');
      } else {
        setAiStatusText(
          `${res.verdict.summary} (${Math.round(res.verdict.confidence * 100)}%)`
        );
      }
      setViolationsCount(res.session.violationsCount);
      setIntegrityScore(res.session.integrityScore);

      if (res.locked) {
        setIsLocked(true);
        setWarningModal(null);
      } else if (res.verdict.shouldCountViolation) {
        setWarningModal({
          title: `Temuan AI Proctoring (${res.session.violationsCount}/${exam.maxViolations})`,
          message: `${res.verdict.summary} Pastikan hanya Anda di depan layar tanpa gawai atau catatan tambahan.`,
        });
      }
    } catch (err) {
      setAiErrorText(
        err instanceof Error
          ? err.message
          : aiVisionEnabled
            ? 'Gagal menghubungi layanan AI Proctoring.'
            : 'Gagal mengirim snapshot kamera ke server pengawas.'
      );
    } finally {
      setAiScanning(false);
    }
  }, [cameraRequired, cameraActive, aiVisionEnabled, exam.maxViolations, sessionId]);

  useEffect(() => {
    if (!cameraRequired || !cameraActive) return;
    const initialTimer = window.setTimeout(() => {
      void runAiCameraScan();
    }, 3000);
    const intervalMs = aiVisionEnabled ? 45_000 : 20_000;
    const timer = window.setInterval(() => {
      void runAiCameraScan();
    }, intervalMs);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, [cameraRequired, cameraActive, aiVisionEnabled, runAiCameraScan]);

  // 10. E2EE Encrypted Submission (Online direct OR Offline IndexedDB Outbox) with LAN HTTP fallback
  const handleFinalSubmit = async () => {
    if (submittingRef.current) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const canUseWebCrypto =
        typeof window !== 'undefined' &&
        Boolean(window.crypto?.subtle) &&
        Boolean(publicKeyPem && publicKeyPem.includes('BEGIN PUBLIC KEY'));

      if (canUseWebCrypto) {
        const envelope = await encryptExamPayloadE2EE(
          {
            sessionId,
            examId: exam.id,
            studentId: user.id,
            answers,
            offlineViolations,
          },
          publicKeyPem
        );

        if (!isEffectivelyOnline()) {
          await enqueueEncryptedSubmission({
            sessionId,
            examTitle: exam.title,
            envelope,
            queuedAt: new Date().toISOString(),
          });
          await clearExamDraft(sessionId);
          streamRef.current?.getTracks().forEach((t) => t.stop());
          onExamCompleted({
            submittedOnline: false,
            e2eeDigest: envelope.sha256,
          });
          return;
        }

        const res = await apiFetch<{
          submission: {
            percentage: number;
            passedKkm: boolean;
            showScoreToStudent?: boolean;
            e2eeDigest: string;
            essayGraded: boolean;
          };
        }>(`/api/sessions/${sessionId}/submit-encrypted`, {
          method: 'POST',
          body: JSON.stringify({ envelope, syncedFromOffline: false }),
        });

        await clearExamDraft(sessionId);
        streamRef.current?.getTracks().forEach((t) => t.stop());
        if (document.fullscreenElement && document.exitFullscreen) {
          void document.exitFullscreen().catch(() => {});
        }
        onExamCompleted({
          submittedOnline: true,
          percentage: res.submission.percentage,
          passedKkm: res.submission.passedKkm,
          showScoreToStudent: res.submission.showScoreToStudent,
          e2eeDigest: res.submission.e2eeDigest,
          essayGraded: res.submission.essayGraded,
        });
        return;
      }

      // Fallback for non-HTTPS LAN access where window.crypto.subtle is unavailable
      if (!isEffectivelyOnline()) {
        throw new Error(
          'Koneksi terputus pada akses HTTP LAN. Hubungkan kembali ke jaringan sekolah lalu kirim ulang jawaban.'
        );
      }

      const res = await apiFetch<{
        submission: {
          percentage: number;
          passedKkm: boolean;
          showScoreToStudent?: boolean;
          e2eeDigest: string;
          essayGraded: boolean;
        };
      }>(`/api/sessions/${sessionId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers, offlineViolations, syncedFromOffline: false }),
      });

      await clearExamDraft(sessionId);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
      onExamCompleted({
        submittedOnline: true,
        percentage: res.submission.percentage,
        passedKkm: res.submission.passedKkm,
        showScoreToStudent: res.submission.showScoreToStudent,
        e2eeDigest: res.submission.e2eeDigest,
        essayGraded: res.submission.essayGraded,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal mengenkripsi/mengirim ujian.');
      setSubmitting(false);
    }
  };
  handleFinalSubmitRef.current = handleFinalSubmit;

  const currentQ = questions[currentIdx];
  const isAnswered = (qId: string): boolean => {
    const val = answers[qId];
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object' && val !== null) return Object.keys(val).length > 0;
    return Boolean(val && String(val).trim());
  };

  const answeredTotal = questions.filter((q) => isAnswered(q.id)).length;
  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const timerStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const isFlagged = currentQ ? flaggedIds.includes(currentQ.id) : false;

  const toggleFlag = () => {
    if (!currentQ) return;
    setFlaggedIds((prev) =>
      prev.includes(currentQ.id) ? prev.filter((id) => id !== currentQ.id) : [...prev, currentQ.id]
    );
  };

  const flaggedQuestionsMeta = questions
    .map((q, idx) => ({ id: q.id, number: idx + 1, idx, answered: isAnswered(q.id) }))
    .filter((item) => flaggedIds.includes(item.id));

  const handleRequestFinish = () => {
    if (flaggedQuestionsMeta.length > 0) {
      setShowFlaggedWarningModal(true);
      return;
    }
    setShowConfirmSubmit(true);
  };

  const requestFullscreen = () => {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (docEl.requestFullscreen) {
      void docEl.requestFullscreen().catch(() => {});
    } else if (docEl.webkitRequestFullscreen) {
      void Promise.resolve(docEl.webkitRequestFullscreen()).catch(() => {});
    }
  };

  const fullscreenBlocked =
    Boolean(exam.requireFullscreen) && canUseFullscreenApi && !isFullscreen && !isLocked;

  const typeLabel: Record<string, string> = {
    single_choice: 'Pilihan Ganda',
    complex_choice: 'Pilihan Ganda Kompleks',
    true_false: 'Benar / Salah',
    matching: 'Menjodohkan',
    essay: 'Esai / Uraian',
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement;
    if (['TEXTAREA', 'INPUT', 'SELECT'].includes(target.tagName)) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && currentIdx < questions.length - 1) {
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      } else if (dx > 0 && currentIdx > 0) {
        setCurrentIdx((i) => Math.max(0, i - 1));
      }
    }
  };

  const progressPercent =
    questions.length > 0 ? Math.round((answeredTotal / questions.length) * 100) : 0;

  return (
    <div
      className="exam-room-protected relative min-h-screen flex flex-col select-none"
      style={getBrandingBackgroundStyle(branding)}
    >
      {/* Anti-print CSS & Subtle Identity Watermark */}
      <style>{`@media print { .exam-room-protected { display: none !important; } }`}</style>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-20 overflow-hidden opacity-[0.045] select-none"
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-12 -rotate-12 scale-125 py-10">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="text-center font-mono text-xs font-bold text-slate-900 whitespace-nowrap">
              {user.name} · {user.nisnOrNip} · {exam.subject}
            </div>
          ))}
        </div>
      </div>
      {/* Compact Sticky Exam Top Bar (~52px on mobile, <= 15% aggregate with bottom thumb bar) */}
      {fullscreenBlocked && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-[#B45309]">
              <Maximize2 className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-[#0F294D]">
              Mode Wajib Fullscreen Aktif
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Ujian ini mewajibkan mode layar penuh. Anda tidak dapat mengklik atau mengubah jawaban sebelum kembali masuk ke mode layar penuh.
            </p>
            <button
              type="button"
              onClick={requestFullscreen}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F294D] px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#173a6b] cursor-pointer"
            >
              <Maximize2 className="h-4 w-4" />
              Masuk Layar Penuh untuk Menjawab
            </button>
          </div>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        {!isFullscreen && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-[#92400E]">
            <span>Mode Layar Penuh diperlukan selama ujian berlangsung agar fokus dan mencegah kecurangan.</span>
            <button
              type="button"
              onClick={requestFullscreen}
              className="inline-flex items-center gap-1 rounded-md bg-[#0F294D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#173a6b] shrink-0 cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
              Masuk Layar Penuh
            </button>
          </div>
        )}
        {extraTimeBanner && (
          <div className="flex items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-[#15803D]">
            <span>{extraTimeBanner}</span>
            <button
              type="button"
              onClick={() => setExtraTimeBanner(null)}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer shrink-0"
              aria-label="Tutup pemberitahuan tambahan waktu"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-3.5 sm:px-6 h-13 sm:h-15">
          <div className="min-w-0">
            <p className="truncate font-display text-sm sm:text-base font-bold text-[#0F294D]">
              {exam.subject}
              <span className="hidden sm:inline font-normal text-slate-400"> · {exam.title}</span>
            </p>
            <p className="truncate text-[11px] sm:text-xs text-slate-500">
              <span className="sm:hidden font-mono tabular-nums">
                Soal {currentIdx + 1}/{questions.length} · {answeredTotal} terjawab
                {!isOnline ? ' · Offline' : ''}
              </span>
              <span className="hidden sm:inline">
                {user.name} · {user.className} · {lastSavedText}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${
                violationsCount === 0 && lockCount === 0
                  ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                  : violationsCount >= exam.maxViolations
                    ? 'border-red-200 bg-red-50 text-[#B91C1C]'
                    : 'border-amber-200 bg-amber-50 text-[#B45309]'
              }`}
              title="Jumlah pelanggaran saat ini dan total reset kunci otomatis/admin"
            >
              <span>
                Pelanggaran {violationsCount}/{exam.maxViolations}
              </span>
              <span className="text-slate-300">|</span>
              <span>Reset {lockCount}x</span>
            </div>

            <div
              className={`font-mono text-sm sm:text-lg font-bold tabular-nums px-2 py-1 rounded-md ${
                remainingSeconds < 300
                  ? 'bg-red-50 text-[#B91C1C]'
                  : 'bg-slate-100 sm:bg-transparent text-[#0F294D]'
              }`}
              aria-label="Sisa waktu ujian"
            >
              {timerStr}
            </div>

            <button
              type="button"
              onClick={requestFullscreen}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Layar Penuh
            </button>

            <button
              type="button"
              onClick={handleRequestFinish}
              disabled={isLocked}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 sm:px-3.5 min-h-[38px] text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Selesai
            </button>
          </div>
        </div>

        {/* Reading & Answering Progress Bar */}
        <div className="h-1 w-full bg-slate-100">
          <div
            className="h-full bg-[#1D4ED8] transition-all duration-200"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      {/* Two-Zone Exam Stage (Mobile Full-Width + Swipe / Desktop 70% Question Canvas + 30% Proctoring Rail) */}
      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 px-3 sm:px-6 pt-4 sm:pt-6 pb-20 lg:pb-6">
        {/* Left: Question Stage */}
        <section
          className="lg:col-span-8 flex flex-col"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {currentQ && (
            <div className="flex-1 rounded-2xl lg:rounded-xl border border-slate-200 bg-white p-4 sm:p-8 flex flex-col">
              {/* Question Header */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3.5">
                <div className="text-xs text-slate-500">
                  <span className="font-mono font-bold text-[#0F294D] tabular-nums">
                    Soal {currentIdx + 1} / {questions.length}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-medium text-slate-700">{typeLabel[currentQ.type]}</span>
                  <span className="hidden sm:inline" aria-hidden="true"> · </span>
                  <span className="hidden sm:inline">{currentQ.topic}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">{currentQ.points} poin</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFontSize((f) => (f === 'normal' ? 'large' : 'normal'))}
                    className="rounded-lg border border-slate-200 px-3 min-h-[38px] text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {fontSize === 'normal' ? 'A+' : 'A-'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleFlag}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 min-h-[38px] text-xs font-semibold cursor-pointer ${
                      isFlagged
                        ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {isFlagged ? 'Ragu' : 'Tandai'}
                  </button>
                </div>
              </div>

              {/* Question Prompt & Optional Image */}
              <div className="mt-5 flex-1 space-y-5">
                <p
                  className={`text-slate-900 leading-relaxed max-w-3xl ${
                    fontSize === 'large' ? 'text-lg sm:text-xl' : 'text-[15.5px] sm:text-base'
                  }`}
                >
                  <MathText text={currentQ.prompt} />
                </p>

                {currentQ.imageUrl && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white max-w-xl">
                    <img
                      src={currentQ.imageUrl}
                      alt={`Ilustrasi soal nomor ${currentIdx + 1}`}
                      referrerPolicy="no-referrer"
                      className="max-h-64 sm:max-h-72 w-full object-contain bg-white p-2"
                    />
                  </div>
                )}

                {/* Answer Controls by Question Type (44px–52px+ Touch Targets) */}
                <div className="pt-1">
                  {currentQ.type === 'single_choice' && currentQ.options && (
                    <div className="space-y-3">
                      {currentQ.options.map((opt) => {
                        const selected = answers[currentQ.id] === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [currentQ.id]: opt.id }))
                            }
                            className={`flex w-full min-h-[52px] items-start gap-3.5 rounded-xl border p-4 text-left transition-all active:scale-[0.99] cursor-pointer ${
                              selected
                                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                                selected
                                  ? 'bg-[#1D4ED8] text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {opt.label}
                            </span>
                            <span
                              className={`pt-0.5 leading-snug ${
                                fontSize === 'large' ? 'text-base sm:text-lg' : 'text-[15px]'
                              }`}
                            >
                              <MathText text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentQ.type === 'complex_choice' && currentQ.options && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-medium text-slate-500">
                        Pilih semua jawaban yang benar (dapat memilih lebih dari satu opsi).
                      </p>
                      {currentQ.options.map((opt) => {
                        const chosenList = Array.isArray(answers[currentQ.id])
                          ? (answers[currentQ.id] as string[])
                          : [];
                        const checked = chosenList.includes(opt.id);
                        const toggleOpt = () => {
                          const next = checked
                            ? chosenList.filter((id) => id !== opt.id)
                            : [...chosenList, opt.id];
                          setAnswers((prev) => ({ ...prev, [currentQ.id]: next }));
                        };
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={toggleOpt}
                            className={`flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                              checked
                                ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F294D]'
                                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${
                                checked
                                  ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            <span className={fontSize === 'large' ? 'text-base' : 'text-sm'}>
                              <strong className="font-mono mr-1.5">{opt.label}.</strong>
                              <MathText text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentQ.type === 'true_false' && currentQ.statements && (
                    <>
                      {/* Mobile-First Stacked Cards (Zero horizontal scrolling, 44px+ buttons) */}
                      <div className="sm:hidden space-y-3">
                        {currentQ.statements.map((stmt, idx) => {
                          const map = (answers[currentQ.id] || {}) as Record<string, boolean>;
                          const val = map[stmt.id];
                          const setVal = (v: boolean) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQ.id]: { ...map, [stmt.id]: v },
                            }));
                          return (
                            <div
                              key={stmt.id}
                              className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-3"
                            >
                              <p className="text-sm text-slate-900 leading-relaxed">
                                <span className="font-mono text-xs font-bold text-slate-500 mr-1.5">
                                  {idx + 1}.
                                </span>
                                <MathText text={stmt.text} />
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setVal(true)}
                                  className={`min-h-[44px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                    val === true
                                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                      : 'border-slate-200 bg-white text-slate-700'
                                  }`}
                                >
                                  Benar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setVal(false)}
                                  className={`min-h-[44px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                    val === false
                                      ? 'border-[#0F294D] bg-[#0F294D] text-white'
                                      : 'border-slate-200 bg-white text-slate-700'
                                  }`}
                                >
                                  Salah
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop / Tablet Structured Table */}
                      <div className="hidden sm:block overflow-hidden rounded-xl border border-slate-200">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-slate-600">
                            <tr>
                              <th className="px-4 py-3">Pernyataan</th>
                              <th className="px-4 py-3 text-center w-44">Pilihan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {currentQ.statements.map((stmt) => {
                              const map = (answers[currentQ.id] || {}) as Record<string, boolean>;
                              const val = map[stmt.id];
                              const setVal = (v: boolean) =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [currentQ.id]: { ...map, [stmt.id]: v },
                                }));
                              return (
                                <tr key={stmt.id}>
                                  <td className="px-4 py-3.5 text-slate-800">
                                    <MathText text={stmt.text} />
                                  </td>
                                  <td className="px-4 py-3.5">
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setVal(true)}
                                        className={`rounded-lg py-2 text-xs font-semibold border cursor-pointer ${
                                          val === true
                                            ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                      >
                                        Benar
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setVal(false)}
                                        className={`rounded-lg py-2 text-xs font-semibold border cursor-pointer ${
                                          val === false
                                            ? 'border-[#0F294D] bg-[#0F294D] text-white'
                                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                        }`}
                                      >
                                        Salah
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  {currentQ.type === 'matching' && currentQ.matchingPairs && (
                    <div className="space-y-3">
                      {currentQ.matchingPairs.map((pair, idx) => {
                        const map = (answers[currentQ.id] || {}) as Record<string, string>;
                        const selectedRight = map[pair.id] || '';
                        return (
                          <div
                            key={pair.id}
                            className="grid grid-cols-1 sm:grid-cols-12 items-center gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5"
                          >
                            <div className="sm:col-span-6 text-sm font-medium text-slate-900">
                              <span className="font-mono text-xs text-slate-500 mr-2">
                                {idx + 1}.
                              </span>
                              <MathText text={pair.left} />
                            </div>
                            <div className="sm:col-span-6">
                              <select
                                value={selectedRight}
                                onChange={(e) =>
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [currentQ.id]: { ...map, [pair.id]: e.target.value },
                                  }))
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                              >
                                <option value="">— Pilih pasangan jawaban —</option>
                                {(currentQ.matchingRightChoices || []).map((choice) => (
                                  <option key={choice} value={choice}>
                                    {choice}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {currentQ.type === 'essay' && (
                    <div className="space-y-2">
                      <textarea
                        rows={7}
                        value={String(answers[currentQ.id] || '')}
                        onChange={(e) =>
                          setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                        }
                        placeholder="Tuliskan jawaban uraian Anda dengan jelas dan sistematis..."
                        className="w-full rounded-xl border border-slate-200 bg-white p-4 text-base sm:text-sm text-slate-900 leading-relaxed focus:border-[#1D4ED8] focus:outline-none select-text"
                      />
                      <p className="text-right font-mono text-xs text-slate-500 tabular-nums">
                        {String(answers[currentQ.id] || '')
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean).length}{' '}
                        kata
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Desktop Bottom Navigation Controls (mobile uses ergonomic fixed thumb bar below) */}
              <div className="mt-8 hidden lg:flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  disabled={currentIdx === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Sebelumnya
                </button>

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer"
                  >
                    Soal Berikutnya
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestFinish}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Kumpulkan Jawaban
                  </button>
                )}
              </div>

              {/* Subtle mobile swipe hint */}
              <p className="mt-5 lg:hidden text-center text-[11px] text-slate-400">
                Geser kiri/kanan pada layar atau gunakan tombol di bawah untuk berpindah soal
              </p>
            </div>
          )}
        </section>

        {/* Right Rail on Desktop / Always-Mounted Camera & Status Bottom Sheet on Mobile */}
        {mobileSheet === 'proctor' && (
          <div
            className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMobileSheet('none')}
          />
        )}
        <aside
          className={`lg:col-span-4 space-y-5 lg:static lg:block lg:translate-y-0 lg:opacity-100 lg:pointer-events-auto transition-transform duration-200 ${
            mobileSheet === 'proctor'
              ? 'fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-[#F8FAFC] p-5 pb-8 shadow-2xl translate-y-0 opacity-100 pointer-events-auto lg:p-0 lg:bg-transparent lg:shadow-none lg:max-h-none'
              : 'fixed inset-x-0 bottom-0 z-50 translate-y-full opacity-0 pointer-events-none lg:opacity-100 lg:pointer-events-auto lg:translate-y-0'
          }`}
        >
          {/* Mobile Sheet Header Handle */}
          <div className="lg:hidden mb-2">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#0F294D]">
                {!cameraRequired
                  ? 'Anti-Cheat Browser & Status Koneksi'
                  : aiVisionEnabled
                    ? 'Kamera AI Proctoring & Status Koneksi'
                    : 'Kamera Pengawas (Non-AI) & Status Koneksi'}
              </span>
              <button
                type="button"
                onClick={() => setMobileSheet('none')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 cursor-pointer"
                aria-label="Tutup panel pengawasan"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          {/* Proctoring / Anti-Cheat Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F294D]">
                {cameraRequired ? (
                  <Camera className="h-4 w-4 text-[#1D4ED8]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                )}
                {!cameraRequired
                  ? 'Anti-Cheat Browser (Tanpa Kamera)'
                  : aiVisionEnabled
                    ? 'Pengawasan AI Proctoring'
                    : 'Kamera Pengawas (Non-AI)'}
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                Integritas {integrityScore}/100
              </span>
            </div>

            {cameraRequired ? (
              <div className="mt-3 relative overflow-hidden rounded-lg bg-slate-900 aspect-[4/3]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />
                <canvas ref={canvasRef} className="hidden" />
                {!cameraActive && (
                  <div className="flex h-full flex-col items-center justify-center p-4 text-center text-xs text-slate-300">
                    <CameraOff className="h-7 w-7 text-slate-400 mb-2" />
                    <p>{cameraError || 'Menghubungkan kamera...'}</p>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="mt-2.5 rounded-md bg-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/25 cursor-pointer"
                    >
                      Aktifkan Kamera
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs text-slate-600 leading-relaxed">
                Admin menonaktifkan kamera pengawas untuk ujian ini. Sistem tetap menjaga integritas melalui deteksi perpindahan tab, larangan salin-tempel, dan enkripsi E2EE.
              </div>
            )}

            <div className="mt-3 space-y-2 text-xs">
              <p className="text-slate-700 leading-snug">{aiStatusText}</p>
              {aiErrorText && <p className="text-[#B91C1C] font-medium">{aiErrorText}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <div className="space-y-0.5">
                  <span
                    className={`block font-mono font-semibold tabular-nums ${
                      violationsCount === 0
                        ? 'text-[#15803D]'
                        : violationsCount < exam.maxViolations
                          ? 'text-[#B45309]'
                          : 'text-[#B91C1C]'
                    }`}
                  >
                    Pelanggaran: {violationsCount} / {exam.maxViolations}
                  </span>
                  <span className="block font-mono text-[11px] font-medium text-slate-600 tabular-nums">
                    Total Reset Otomatis / Admin: {lockCount}x
                  </span>
                </div>

                {cameraRequired && aiVisionEnabled && (
                  <button
                    type="button"
                    onClick={() => void runAiCameraScan()}
                    disabled={!cameraActive || aiScanning || !isOnline}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#0F294D] hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
                  >
                    <ScanFace className="h-3.5 w-3.5" />
                    {aiScanning ? 'Memindai...' : 'Pindai AI'}
                  </button>
                )}
                {cameraRequired && !aiVisionEnabled && (
                  <span className="text-[11px] font-medium text-slate-500">
                    Mode Manual Proktor
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Question Navigator Grid */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">Navigasi Nomor Soal</span>
              <span className="font-mono text-slate-600 tabular-nums">
                {answeredTotal}/{questions.length} terjawab
              </span>
            </div>

            <div className="mt-3 grid grid-cols-5 sm:grid-cols-6 gap-2">
              {questions.map((q, idx) => {
                const answered = isAnswered(q.id);
                const flagged = flaggedIds.includes(q.id);
                const active = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : flagged
                          ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                          : answered
                            ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              <span>Hijau: Terjawab</span>
              <span>·</span>
              <span>Kuning: Ragu-ragu</span>
              <span>·</span>
              <span>Biru: Aktif</span>
            </div>
          </div>

          {/* Offline & E2EE Security Status Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                {isOnline ? (
                  <>
                    <Wifi className="h-3.5 w-3.5 text-[#15803D]" />
                    Terhubung ke Server
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5 text-[#B45309]" />
                    Mode Offline Aktif
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={() => setSimulatedOffline(!isSimulatedOffline())}
                className="text-[#1D4ED8] font-medium hover:underline cursor-pointer"
              >
                {isSimulatedOffline() ? 'Onlinekan' : 'Uji Offline'}
              </button>
            </div>
            <p className="text-slate-600 leading-relaxed">
              Seluruh jawaban disimpan otomatis ke penyimpanan lokal terisolasi dan dienkripsi{' '}
              <span className="font-mono text-slate-800">RSA-OAEP + AES-256-GCM</span> saat dikumpulkan.
            </p>
          </div>
        </aside>
      </main>

      {/* Mobile Bottom Sheet: Question Navigator Grid (44px+ Touch Targets) */}
      {mobileSheet === 'nav' && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileSheet('none')}
        >
          <div
            className="w-full max-h-[80vh] overflow-y-auto rounded-t-3xl bg-white p-5 pb-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-[#0F294D]">Navigasi Nomor Soal</h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {answeredTotal} dari {questions.length} soal terjawab · {flaggedIds.length} ragu-ragu
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheet('none')}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 cursor-pointer"
                aria-label="Tutup daftar soal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-2.5">
              {questions.map((q, idx) => {
                const answered = isAnswered(q.id);
                const flagged = flaggedIds.includes(q.id);
                const active = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setMobileSheet('none');
                    }}
                    className={`min-h-[46px] rounded-xl border font-mono text-sm font-bold tabular-nums transition-colors cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : flagged
                          ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                          : answered
                            ? 'border-emerald-200 bg-emerald-50 text-[#15803D]'
                            : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
              <span>Hijau: Terjawab · Kuning: Ragu · Biru: Aktif</span>
              <button
                type="button"
                onClick={() => {
                  setMobileSheet('none');
                  handleRequestFinish();
                }}
                className="font-semibold text-[#1D4ED8] cursor-pointer"
              >
                Kumpulkan Ujian
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ergonomic Mobile Bottom Thumb Navigation Bar (56px height, total sticky <= 14%) */}
      <nav
        aria-label="Navigasi soal cepat"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 border-t border-slate-200 bg-white/95 backdrop-blur-xs px-2.5 grid grid-cols-4 items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          disabled={currentIdx === 0}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-35 active:scale-[0.98] cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="h-4 w-4" />
          Prev
        </button>

        <button
          type="button"
          onClick={() => setMobileSheet('nav')}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-semibold text-[#0F294D] active:scale-[0.98] cursor-pointer whitespace-nowrap font-mono tabular-nums"
        >
          <LayoutGrid className="h-3.5 w-3.5 text-[#1D4ED8]" />
          {currentIdx + 1}/{questions.length}
        </button>

        <button
          type="button"
          onClick={() => setMobileSheet('proctor')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-semibold active:scale-[0.98] cursor-pointer whitespace-nowrap ${
            violationsCount > 0 || !isOnline
              ? 'border-amber-300 bg-amber-50 text-[#B45309]'
              : 'border-slate-200 bg-[#F8FAFC] text-slate-700'
          }`}
        >
          {isOnline ? <Camera className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          <span className="font-mono tabular-nums">
            {violationsCount}/{exam.maxViolations}
            {lockCount > 0 ? ` · R${lockCount}` : ''}
          </span>
        </button>

        {currentIdx < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#0F294D] text-xs font-semibold text-white active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            Lanjut
            <ChevronRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleRequestFinish}
            className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#1D4ED8] text-xs font-semibold text-white active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            Kumpul
          </button>
        )}
      </nav>

      {/* Warning Modal (Violation 1/3 or 2/3 or Proctor Warning) */}
      {warningModal && !isLocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-6">
            <div className="flex items-center gap-2.5 text-[#B45309]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">{warningModal.title}</h3>
            </div>
            <p className="mt-3 text-sm text-slate-700 leading-relaxed">{warningModal.message}</p>
            <button
              type="button"
              onClick={() => setWarningModal(null)}
              className="mt-5 w-full rounded-lg bg-[#0F294D] py-2.5 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer"
            >
              Saya Mengerti & Kembali ke Ujian
            </button>
          </div>
        </div>
      )}

      {/* Stage 3 Auto-Lock Overlay (Requires Admin/Proctor Unlock!) */}
      {isLocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4">
          <div className="w-full max-w-lg rounded-xl border border-red-200 bg-white p-7 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[#B91C1C]">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-slate-900">
              Sesi Ujian Terkunci Otomatis ({violationsCount}/{exam.maxViolations})
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Sistem anti-cheat & AI Proctoring mencatat batas pelanggaran telah tercapai. Jawaban Anda tetap aman tersimpan. Hubungi Proktor/Pengawas untuk melakukan <strong>Buka Kunci / Reset Perangkat</strong> dari Dasbor Pemantauan Cloud.
            </p>
            <div className="mt-5 space-y-2.5">
              {autoUnlockInfo.intervalMinutes > 0 && autoUnlockInfo.remainingSeconds !== null ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center space-y-1">
                  <p className="text-xs font-semibold text-amber-800">
                    {autoUnlockInfo.mode === 'progressive'
                      ? `Buka Kunci Otomatis Bertahap · Penguncian ke-${autoUnlockInfo.lockCount} (${autoUnlockInfo.intervalMinutes} Menit)`
                      : `Buka Kunci Otomatis Aktif (${autoUnlockInfo.intervalMinutes} Menit)`}
                  </p>
                  <p className="font-mono text-2xl font-bold text-[#0F294D] tabular-nums">
                    {String(Math.floor(autoUnlockInfo.remainingSeconds / 60)).padStart(2, '0')}:
                    {String(autoUnlockInfo.remainingSeconds % 60).padStart(2, '0')}
                  </p>
                  <p className="text-[11px] text-amber-700">
                    Ujian akan otomatis terbuka kembali saat hitung mundur mencapai 00:00, atau lebih cepat jika Proktor membuka kunci manual.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-3 text-xs text-slate-600">
                  Layar ini akan otomatis terbuka kembali seketika setelah Proktor menekan tombol Buka Kunci.
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onExitToDashboard}
              className="mt-5 rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Kembali ke Beranda Siswa
            </button>
          </div>
        </div>
      )}

      {/* Ragu-Ragu Blocking Warning Modal */}
      {showFlaggedWarningModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-[#B45309]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-bold text-slate-900">
                Masih Ada {flaggedQuestionsMeta.length} Soal Ragu-Ragu
              </h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda belum dapat menyelesaikan ujian karena masih ada soal bertanda{' '}
              <strong className="text-amber-700">Ragu-ragu</strong>. Periksa kembali dan hilangkan tanda Ragu-ragu pada soal berikut:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {flaggedQuestionsMeta.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCurrentIdx(item.idx);
                    setShowFlaggedWarningModal(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold cursor-pointer ${
                    item.answered
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                  }`}
                  title={item.answered ? 'Sudah diisi (Ragu-ragu)' : 'Belum dijawab (Ragu-ragu)'}
                >
                  No. {item.number} {!item.answered ? '(Kosong)' : ''}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Catatan: Jika waktu ujian habis otomatis, soal ragu-ragu yang sudah diisi tetap dihitung sebagai jawaban, sedangkan yang kosong tetap dihitung belum terjawab.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowFlaggedWarningModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Tutup
              </button>
              {flaggedQuestionsMeta[0] && (
                <button
                  type="button"
                  onClick={() => {
                    setCurrentIdx(flaggedQuestionsMeta[0].idx);
                    setShowFlaggedWarningModal(false);
                  }}
                  className="rounded-lg bg-[#B45309] px-4 py-2 text-xs font-semibold text-white hover:bg-[#92400E] cursor-pointer"
                >
                  Periksa Soal No. {flaggedQuestionsMeta[0].number}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {showConfirmSubmit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-2 text-[#0F294D]">
              <Lock className="h-5 w-5 text-[#1D4ED8]" />
              <h3 className="text-lg font-bold">Kumpulkan & Enkripsi Ujian?</h3>
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Anda telah menjawab{' '}
              <strong className="font-mono text-slate-900">
                {answeredTotal} dari {questions.length}
              </strong>{' '}
              soal. Seluruh jawaban akan dienkripsi end-to-end sebelum dikirim.
            </p>
            {!isOnline && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-[#B45309]">
                Koneksi sedang <strong>Offline</strong>. Paket hasil ujian terenkripsi akan disimpan ke antrean perangkat dan otomatis terkirim saat internet kembali stabil.
              </div>
            )}
            {submitError && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#B91C1C]">
                {submitError}
              </div>
            )}
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmSubmit(false)}
                disabled={submitting}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Periksa Kembali
              </button>
              <button
                type="button"
                onClick={() => void handleFinalSubmit()}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {submitting ? 'Mengenkripsi E2EE...' : isOnline ? 'Enkripsi & Kirim' : 'Enkripsi & Simpan Offline'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
