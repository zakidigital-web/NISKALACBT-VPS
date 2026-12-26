import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { WebSocketServer, WebSocket } from 'ws';
import {
  decryptE2EEEnvelope,
  getPublicKeyPem,
  hashApiKey,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/cryptoEngine.ts';
import {
  db,
  DEFAULT_TEACHER_PERMISSIONS,
  initializeDatabase,
  mapQuestionRow,
  mapUserRow,
  normalizeTeacherPermissions,
  parseTeacherSubjects,
} from './server/database.ts';
import {
  analyzeProctoringFrame,
  deleteProviderSecret,
  generateSmpQuestions,
  getAiIntegrationState,
  saveProviderSecret,
  suggestEssayGrade,
  testAiProviderConnection,
  updateAiIntegrationConfig,
} from './server/geminiService.ts';
import { computeExamAnalytics, gradeObjectiveAnswers, mapExamRow } from './server/scoringEngine.ts';
import {
  applyRemedialScoringPolicy,
  buildSchoolBackupArchive,
  getBackupOverview,
  recordAuditLog,
  resetDatabaseToDefault,
  restoreSchoolBackupArchive,
  validateSchoolBackupArchive,
} from './server/committeeTools.ts';
import { DEFAULT_SCHOOL_BRANDING } from './src/lib/brandingDefaults.ts';
import { normalizeUniversalClassAndGrade } from './src/lib/gradeLevels.ts';
import type {
  AiProviderId,
  AttemptType,
  AuditLogCategory,
  E2EEEnvelope,
  ExamSession,
  LegerExamColumn,
  LegerStudentRow,
  LegerStudentScoreCell,
  Question,
  RemedialPolicy,
  SchoolBranding,
  UserProfile,
  UserRole,
} from './src/types/cbt.ts';

initializeDatabase();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));

// Lightweight built-in gzip compression for API JSON & text assets on VPS
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || req.path === '/ws') {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const jsonStr = JSON.stringify(body);
    if (jsonStr.length < 1024) {
      return origJson(body);
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    const compressed = zlib.gzipSync(jsonStr, { level: 6 });
    return res.send(compressed);
  }) as typeof res.json;
  next();
});

// Security headers suitable for preview iframe & standalone operation
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ========================
// WebSocket Real-Time Hub
// ========================
interface WsClientMeta {
  ws: WebSocket;
  userId: string;
  role: UserRole;
}

const wsClients = new Set<WsClientMeta>();

function broadcastToRoles(roles: UserRole[], event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const client of wsClients) {
    if (roles.includes(client.role) && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function sendToUser(userId: string, event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
  for (const client of wsClients) {
    if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

// ========================
// Auth & RBAC Middleware
// ========================
interface AuthRequest extends express.Request {
  user?: UserProfile;
}

function requireAuth(roles?: UserRole[]) {
  return (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Sesi autentikasi diperlukan. Silakan masuk kembali.' });
      return;
    }

    const decoded = verifySessionToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Token sesi tidak valid atau sudah kedaluwarsa.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(decoded.userId) as
      | Record<string, unknown>
      | undefined;
    if (!userRow) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }

    const profile = mapUserRow(userRow);
    if (roles && !roles.includes(profile.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk fitur ini.' });
      return;
    }

    req.user = profile;
    next();
  };
}

function requireLmsApiKey(req: express.Request, res: express.Response, next: express.NextFunction) {
  const rawKey = String(req.headers['x-api-key'] || '').trim();
  if (!rawKey) {
    res.status(401).json({ error: 'Header X-API-Key diperlukan untuk akses REST API LMS.' });
    return;
  }
  const hashed = hashApiKey(rawKey);
  const keyRow = db
    .prepare('SELECT id FROM lms_api_keys WHERE key_hash = ? AND active = 1')
    .get(hashed) as { id: string } | undefined;

  if (!keyRow) {
    res.status(403).json({ error: 'API Key LMS tidak valid atau telah dinonaktifkan.' });
    return;
  }

  db.prepare('UPDATE lms_api_keys SET last_used_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    keyRow.id
  );
  next();
}

// ========================
// Helper Queries & Hooks
// ========================
function getEnrichedSession(sessionId: string): ExamSession | null {
  const r = db
    .prepare(`
      SELECT es.*, u.name as student_name, u.class_name as student_class, u.room as student_room,
             u.nisn_or_nip as student_nisn, e.title as exam_title, e.subject as exam_subject,
             e.grade_level as exam_grade_level, e.batch_id as exam_batch_id
      FROM exam_sessions es
      JOIN users u ON u.id = es.student_id
      JOIN exams e ON e.id = es.exam_id
      WHERE es.id = ?
    `)
    .get(sessionId) as Record<string, unknown> | undefined;

  if (!r) return null;
  return {
    id: String(r.id),
    examId: String(r.exam_id),
    examTitle: String(r.exam_title),
    examSubject: String(r.exam_subject),
    examGradeLevel: String(r.exam_grade_level || ''),
    examBatchId: String(r.exam_batch_id || ''),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    studentClass: String(r.student_class),
    studentRoom: String(r.student_room),
    studentNisn: String(r.student_nisn),
    status: r.status as ExamSession['status'],
    answeredCount: Number(r.answered_count),
    totalQuestions: Number(r.total_questions),
    violationsCount: Number(r.violations_count),
    maxViolations: Number(r.max_violations),
    integrityScore: Number(r.integrity_score),
    deviceInfo: String(r.device_info),
    clientIp: r.client_ip ? String(r.client_ip) : '',
    locationLat:
      r.location_lat !== null && r.location_lat !== undefined ? Number(r.location_lat) : null,
    locationLng:
      r.location_lng !== null && r.location_lng !== undefined ? Number(r.location_lng) : null,
    locationAccuracy:
      r.location_accuracy !== null && r.location_accuracy !== undefined
        ? Number(r.location_accuracy)
        : null,
    locationDistanceM:
      r.location_distance_m !== null && r.location_distance_m !== undefined
        ? Number(r.location_distance_m)
        : null,
    lastHeartbeatAt: String(r.last_heartbeat_at),
    startedAt: r.started_at ? String(r.started_at) : null,
    submittedAt: r.submitted_at ? String(r.submitted_at) : null,
    lockedAt: r.locked_at ? String(r.locked_at) : null,
    lockCount: Number(r.lock_count || 0),
    lastSnapshot: r.last_snapshot ? String(r.last_snapshot) : null,
    lastAiSummary: r.last_ai_summary ? String(r.last_ai_summary) : null,
    syncStatus: (r.sync_status as ExamSession['syncStatus']) || 'synced',
    extraMinutes: Number(r.extra_minutes || 0),
    attemptType: (String(r.attempt_type || 'reguler') as AttemptType) || 'reguler',
    attemptNumber: Number(r.attempt_number || 1),
    remedialPolicy: (String(r.remedial_policy || 'best_score') as RemedialPolicy) || 'best_score',
    previousBestScore:
      r.previous_best_score !== null && r.previous_best_score !== undefined
        ? Number(r.previous_best_score)
        : null,
    followupNote: String(r.followup_note || ''),
  };
}

function createNotification(
  userId: string,
  title: string,
  message: string,
  category: 'grade_published' | 'proctor_alert' | 'sync_complete' | 'system',
  metadata: Record<string, unknown> = {}
) {
  const id = `notif-${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, is_read, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(id, userId, title, message, category, JSON.stringify(metadata), createdAt);

  const notif = {
    id,
    userId,
    title,
    message,
    category,
    isRead: false,
    metadata,
    createdAt,
  };
  sendToUser(userId, 'notification:new', notif);
  return notif;
}

function normalizeSmpClassAndGrade(rawClass: string): { className: string; gradeLevel: string } {
  return normalizeUniversalClassAndGrade(rawClass);
}

function normalizeTargetClassesString(raw?: string): string {
  const parts = String(raw || '')
    .split(/[,;/|&+]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  const unique = Array.from(new Set(parts.map((p) => normalizeSmpClassAndGrade(p).className)));
  return unique.join(', ');
}

function isStudentEligibleForExam(
  studentClassName: string,
  examGradeLevel: string,
  examTargetClasses?: string
): boolean {
  const normalizedStudent = normalizeSmpClassAndGrade(studentClassName || '');
  const cleanExamGrade = String(examGradeLevel || '').trim().toUpperCase();
  const studentGradeUpper = normalizedStudent.gradeLevel.toUpperCase();

  // 1. Strict grade-level isolation (Kelas VII vs VIII vs IX), unless 'Semua Jenjang'
  if (
    cleanExamGrade &&
    cleanExamGrade !== 'SEMUA JENJANG' &&
    cleanExamGrade !== 'ALL' &&
    cleanExamGrade !== studentGradeUpper
  ) {
    return false;
  }

  // 2. Strict class-level isolation (e.g. IX-A cannot access IX-B-only exams)
  const rawTargets = String(examTargetClasses || '')
    .split(/[,;/|&+]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (rawTargets.length === 0) {
    return true;
  }

  const normalizedTargets = rawTargets.map((t) => normalizeSmpClassAndGrade(t).className);
  return normalizedTargets.includes(normalizedStudent.className);
}

function sanitizeQuestionImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/src/assets/') && !trimmed.includes('..')) {
    return trimmed;
  }
  if (trimmed.startsWith('https://') && trimmed.length <= 2048) {
    return trimmed;
  }
  if (
    trimmed.length <= 2_000_000 &&
    /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/.test(trimmed)
  ) {
    const clean = trimmed.replace(/\s+/g, '');
    if (clean.startsWith('data:image/svg+xml;base64,')) {
      try {
        const decoded = Buffer.from(clean.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
        if (/<script|foreignobject|javascript:|\son[a-z]+\s*=/i.test(decoded)) {
          return null;
        }
      } catch {
        return null;
      }
    }
    return clean;
  }
  return null;
}

function sanitizeAutoUnlockMinutes(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.floor(num);
  if (rounded < 0 || rounded > 120) return null;
  return rounded;
}

type AutoUnlockMode = 'manual' | 'custom' | 'progressive';

function getAutoUnlockConfig(): {
  mode: AutoUnlockMode;
  intervalMinutes: number;
  updatedAt: string | null;
} {
  const row = db
    .prepare("SELECT value FROM system_config WHERE key = 'proctoring_auto_unlock'")
    .get() as { value: string } | undefined;
  if (!row) return { mode: 'manual', intervalMinutes: 0, updatedAt: null };
  try {
    const parsed = JSON.parse(row.value) as {
      mode?: AutoUnlockMode;
      intervalMinutes?: number;
      updatedAt?: string;
    };
    const val = sanitizeAutoUnlockMinutes(parsed.intervalMinutes) ?? 0;
    const mode: AutoUnlockMode =
      parsed.mode === 'manual' || parsed.mode === 'custom' || parsed.mode === 'progressive'
        ? parsed.mode
        : val > 0
          ? 'custom'
          : 'manual';
    return {
      mode,
      intervalMinutes: mode === 'manual' ? 0 : Math.max(1, val || 5),
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return { mode: 'manual', intervalMinutes: 0, updatedAt: null };
  }
}

function saveAutoUnlockConfig(
  mode: AutoUnlockMode,
  intervalMinutes: number
): {
  mode: AutoUnlockMode;
  intervalMinutes: number;
  updatedAt: string;
} {
  const safeVal =
    mode === 'manual' ? 0 : Math.max(1, sanitizeAutoUnlockMinutes(intervalMinutes) ?? 5);
  const updatedAt = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO system_config (key, value) VALUES ('proctoring_auto_unlock', ?)"
  ).run(JSON.stringify({ mode, intervalMinutes: safeVal, updatedAt }));
  return { mode, intervalMinutes: safeVal, updatedAt };
}

function computeSessionAutoUnlockMinutes(
  cfg: { mode: AutoUnlockMode; intervalMinutes: number },
  lockCount: number
): number {
  if (cfg.mode === 'manual' || cfg.intervalMinutes <= 0) return 0;
  if (cfg.mode === 'progressive') {
    return Math.min(240, Math.max(1, lockCount || 1) * cfg.intervalMinutes);
  }
  return cfg.intervalMinutes;
}

function getSessionUnlockAtIso(
  cfg: { mode: AutoUnlockMode; intervalMinutes: number },
  status: string,
  lockedAt: string | null | undefined,
  lockCount: number
): { autoUnlockMinutes: number; unlockAt: string | null } {
  const mins = computeSessionAutoUnlockMinutes(cfg, lockCount);
  if (status !== 'locked' || !lockedAt || mins <= 0) {
    return { autoUnlockMinutes: mins, unlockAt: null };
  }
  const lockedMs = Date.parse(lockedAt);
  if (Number.isNaN(lockedMs)) return { autoUnlockMinutes: mins, unlockAt: null };
  return {
    autoUnlockMinutes: mins,
    unlockAt: new Date(lockedMs + mins * 60_000).toISOString(),
  };
}

function unlockSessionsTransaction(
  sessionRows: Array<Record<string, unknown>>,
  actorLabel: string,
  eventType: 'bulk_unlock' | 'auto_unlock',
  studentMessage: string
): ExamSession[] {
  if (sessionRows.length === 0) return [];
  const now = new Date().toISOString();
  const updateStmt = db.prepare(`
    UPDATE exam_sessions
    SET status = 'in_progress', violations_count = 0, locked_at = NULL, last_heartbeat_at = ?,
        last_ai_summary = ?
    WHERE id = ? AND status = 'locked'
  `);
  const insertLogStmt = db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, 'proctor_action', 'info', ?, ?, 1.0, ?)
  `);

  const unlockedMeta: Array<{
    sessionId: string;
    studentId: string;
    examId: string;
    logId: string;
    logDesc: string;
  }> = [];

  const tx = db.transaction(() => {
    for (const row of sessionRows) {
      const sessionId = String(row.id);
      const studentId = String(row.student_id);
      const examId = String(row.exam_id);
      const summary =
        eventType === 'auto_unlock'
          ? `Sesi dibuka otomatis (${actorLabel})`
          : `Sesi dibuka massal oleh ${actorLabel}`;
      const res = updateStmt.run(now, summary, sessionId);
      if (res.changes > 0) {
        const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
        const logDesc =
          eventType === 'auto_unlock'
            ? `Buka kunci otomatis terjadwal (${actorLabel}) membuka sesi peserta & mereset pelanggaran 0/${Number(row.max_violations || 3)}.`
            : `Pengawas (${actorLabel}) membuka kunci sesi peserta melalui aksi pilih massal.`;
        insertLogStmt.run(logId, sessionId, studentId, examId, eventType, logDesc, now);
        unlockedMeta.push({ sessionId, studentId, examId, logId, logDesc });
      }
    }
  });
  tx();

  const updatedSessions: ExamSession[] = [];
  for (const item of unlockedMeta) {
    const session = getEnrichedSession(item.sessionId);
    if (!session) continue;
    updatedSessions.push(session);
    sendToUser(item.studentId, 'proctor:command', {
      sessionId: item.sessionId,
      command: 'unlock',
      message: studentMessage,
    });
    broadcastToRoles(['admin', 'teacher'], 'session:updated', session);
    broadcastToRoles(['admin', 'teacher'], 'proctoring:log', {
      id: item.logId,
      sessionId: item.sessionId,
      studentId: item.studentId,
      studentName: session.studentName,
      examId: item.examId,
      source: 'proctor_action',
      severity: 'info',
      eventType,
      description: item.logDesc,
      confidence: 1.0,
      createdAt: now,
    });
  }
  return updatedSessions;
}

function runAutoUnlockSweep(): number {
  const cfg = getAutoUnlockConfig();
  if (cfg.mode === 'manual' || cfg.intervalMinutes <= 0) return 0;

  const nowMs = Date.now();
  const lockedRows = db
    .prepare("SELECT * FROM exam_sessions WHERE status = 'locked'")
    .all() as Array<Record<string, unknown>>;

  const dueRows = lockedRows.filter((row) => {
    const refTs = Date.parse(String(row.locked_at || row.last_heartbeat_at || ''));
    if (Number.isNaN(refTs)) return false;
    const waitMins = computeSessionAutoUnlockMinutes(cfg, Number(row.lock_count || 1));
    return waitMins > 0 && nowMs - refTs >= waitMins * 60_000;
  });

  if (dueRows.length === 0) return 0;
  const unlocked = unlockSessionsTransaction(
    dueRows,
    cfg.mode === 'progressive'
      ? `Auto-Unlock Bertahap (basis ${cfg.intervalMinutes} mnt)`
      : `Auto-Unlock ${cfg.intervalMinutes} Menit`,
    'auto_unlock',
    'Kunci sesi Anda telah dibuka otomatis sesuai jadwal tunggu. Silakan lanjutkan ujian dengan tertib.'
  );
  return unlocked.length;
}

// ========================
// White-Label School Branding Config
// ========================
const BRANDING_CONFIG_KEY = 'school_branding_json';

function sanitizeBrandImageUrl(input: unknown, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.length > 4_000_000) return fallback;
  if ((trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) && !trimmed.includes('..')) {
    return trimmed;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return fallback;
}

function sanitizeHexColor(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function sanitizeBgPattern(input: unknown, fallback: SchoolBranding['bgPattern'] = 'default'): NonNullable<SchoolBranding['bgPattern']> {
  return input === 'default' || input === 'plain' || input === 'grid' || input === 'dots' || input === 'gradient'
    ? input
    : fallback || 'default';
}

function sanitizeShortText(input: unknown, fallback: string, maxLen: number): string {
  if (typeof input !== 'string') return fallback;
  const clean = input.trim().slice(0, maxLen);
  return clean;
}

function getSchoolBranding(): SchoolBranding {
  let saved: Partial<SchoolBranding> = {};
  try {
    const row = db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(BRANDING_CONFIG_KEY) as { value: string } | undefined;
    if (row?.value) {
      saved = JSON.parse(row.value) as Partial<SchoolBranding>;
    }
  } catch {
    saved = {};
  }

  const primaryAdmin = db
    .prepare("SELECT name FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
    .get() as { name: string } | undefined;

  return {
    ...DEFAULT_SCHOOL_BRANDING,
    ...saved,
    primaryColor: sanitizeHexColor(saved.primaryColor, DEFAULT_SCHOOL_BRANDING.primaryColor),
    accentColor: sanitizeHexColor(saved.accentColor, DEFAULT_SCHOOL_BRANDING.accentColor),
    bgPattern: sanitizeBgPattern(saved.bgPattern, DEFAULT_SCHOOL_BRANDING.bgPattern),
    schoolLogoUrl:
      saved.schoolLogoUrl !== undefined
        ? sanitizeBrandImageUrl(saved.schoolLogoUrl, '')
        : DEFAULT_SCHOOL_BRANDING.schoolLogoUrl,
    loginHeroImageUrl:
      saved.loginHeroImageUrl !== undefined
        ? sanitizeBrandImageUrl(saved.loginHeroImageUrl, DEFAULT_SCHOOL_BRANDING.loginHeroImageUrl)
        : DEFAULT_SCHOOL_BRANDING.loginHeroImageUrl,
    showDemoAccounts:
      typeof saved.showDemoAccounts === 'boolean'
        ? saved.showDemoAccounts
        : DEFAULT_SCHOOL_BRANDING.showDemoAccounts,
    showCreatedBy:
      typeof saved.showCreatedBy === 'boolean'
        ? saved.showCreatedBy
        : DEFAULT_SCHOOL_BRANDING.showCreatedBy,
    leaderboardPageEnabled:
      typeof saved.leaderboardPageEnabled === 'boolean'
        ? saved.leaderboardPageEnabled
        : DEFAULT_SCHOOL_BRANDING.leaderboardPageEnabled,
    geofenceEnabled:
      typeof saved.geofenceEnabled === 'boolean'
        ? saved.geofenceEnabled
        : DEFAULT_SCHOOL_BRANDING.geofenceEnabled,
    geofenceLat:
      typeof saved.geofenceLat === 'number' && Number.isFinite(saved.geofenceLat)
        ? saved.geofenceLat
        : null,
    geofenceLng:
      typeof saved.geofenceLng === 'number' && Number.isFinite(saved.geofenceLng)
        ? saved.geofenceLng
        : null,
    geofenceRadiusMeters:
      typeof saved.geofenceRadiusMeters === 'number' && Number.isFinite(saved.geofenceRadiusMeters)
        ? Math.max(20, Math.min(50_000, Math.round(saved.geofenceRadiusMeters)))
        : 200,
    geofenceAllowedIps:
      typeof saved.geofenceAllowedIps === 'string' ? saved.geofenceAllowedIps : '',
    demoAdminName: primaryAdmin?.name || 'Admin Utama',
  };
}

function saveSchoolBranding(next: SchoolBranding): void {
  const { demoAdminName: _ignored, ...persistable } = next;
  db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
    BRANDING_CONFIG_KEY,
    JSON.stringify(persistable)
  );
}

// ========================
// Public & Auth Routes
// ========================
function extractClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '';
  const candidate = (raw || req.socket?.remoteAddress || '').trim();
  return candidate.replace(/^::ffff:/i, '');
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function isIpInGeofenceWhitelist(clientIp: string, allowedIpsRaw?: string): boolean {
  if (!clientIp || !allowedIpsRaw) return false;
  const tokens = allowedIpsRaw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens.some((token) => clientIp === token || clientIp.startsWith(token));
}

function evaluateStudentGeofence(
  branding: SchoolBranding,
  clientIp: string,
  location?: { lat?: unknown; lng?: unknown; accuracy?: unknown } | null
): {
  allowed: boolean;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  distanceM: number | null;
  reason?: string;
} {
  const rawLat = location?.lat !== undefined && location?.lat !== null ? Number(location.lat) : NaN;
  const rawLng = location?.lng !== undefined && location?.lng !== null ? Number(location.lng) : NaN;
  const rawAcc =
    location?.accuracy !== undefined && location?.accuracy !== null
      ? Math.round(Number(location.accuracy))
      : NaN;
  const hasCoords =
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    Math.abs(rawLat) <= 90 &&
    Math.abs(rawLng) <= 180;
  const lat = hasCoords ? Number(rawLat.toFixed(6)) : null;
  const lng = hasCoords ? Number(rawLng.toFixed(6)) : null;
  const accuracy = Number.isFinite(rawAcc) && rawAcc >= 0 ? rawAcc : null;

  const hasSchoolCenter =
    typeof branding.geofenceLat === 'number' &&
    typeof branding.geofenceLng === 'number' &&
    Number.isFinite(branding.geofenceLat) &&
    Number.isFinite(branding.geofenceLng);
  const distanceM =
    hasCoords && hasSchoolCenter
      ? haversineMeters(lat!, lng!, branding.geofenceLat!, branding.geofenceLng!)
      : null;

  if (!branding.geofenceEnabled || !hasSchoolCenter) {
    return { allowed: true, lat, lng, accuracy, distanceM };
  }

  if (isIpInGeofenceWhitelist(clientIp, branding.geofenceAllowedIps)) {
    return { allowed: true, lat, lng, accuracy, distanceM };
  }

  const maxRadius = Math.max(20, Math.min(50_000, Number(branding.geofenceRadiusMeters || 200)));
  if (!hasCoords || distanceM === null) {
    return {
      allowed: false,
      lat: null,
      lng: null,
      accuracy: null,
      distanceM: null,
      reason: `Akses ujian dibatasi di area sekolah (radius ${maxRadius} m). Aktifkan GPS & izinkan akses lokasi pada browser Anda.`,
    };
  }

  if (distanceM > maxRadius) {
    return {
      allowed: false,
      lat,
      lng,
      accuracy,
      distanceM,
      reason: `Anda berada di luar area sekolah (${distanceM} m dari titik sekolah, batas maksimal ${maxRadius} m).`,
    };
  }

  return { allowed: true, lat, lng, accuracy, distanceM };
}

app.get('/api/branding', (req, res) => {
  res.json({ branding: getSchoolBranding(), clientIp: extractClientIp(req) });
});

app.put('/api/branding', requireAuth(['admin']), (req: AuthRequest, res) => {
  const body = req.body as Partial<SchoolBranding> & { reset?: boolean };
  if (body.reset) {
    db.prepare('DELETE FROM system_config WHERE key = ?').run(BRANDING_CONFIG_KEY);
    const fresh = getSchoolBranding();
    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'branding',
      action: 'Mereset Pengaturan Identitas & White Label ke Default',
      targetLabel: fresh.schoolName,
    });
    broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', fresh);
    res.json({ branding: fresh });
    return;
  }

  const current = getSchoolBranding();
  const next: SchoolBranding = {
    appName:
      body.appName !== undefined
        ? sanitizeShortText(body.appName, current.appName, 80) || DEFAULT_SCHOOL_BRANDING.appName
        : current.appName,
    schoolName:
      body.schoolName !== undefined
        ? sanitizeShortText(body.schoolName, current.schoolName, 120) || DEFAULT_SCHOOL_BRANDING.schoolName
        : current.schoolName,
    schoolSubtitle:
      body.schoolSubtitle !== undefined
        ? sanitizeShortText(body.schoolSubtitle, current.schoolSubtitle, 160)
        : current.schoolSubtitle,
    npsn:
      body.npsn !== undefined ? sanitizeShortText(body.npsn, current.npsn, 32) : current.npsn,
    schoolAddress:
      body.schoolAddress !== undefined
        ? sanitizeShortText(body.schoolAddress, current.schoolAddress, 220)
        : current.schoolAddress,
    academicYear:
      body.academicYear !== undefined
        ? sanitizeShortText(body.academicYear, current.academicYear, 40)
        : current.academicYear,
    principalName:
      body.principalName !== undefined
        ? sanitizeShortText(body.principalName, current.principalName, 100)
        : current.principalName,
    schoolLogoUrl:
      body.schoolLogoUrl !== undefined
        ? sanitizeBrandImageUrl(body.schoolLogoUrl, current.schoolLogoUrl)
        : current.schoolLogoUrl,
    loginHeroImageUrl:
      body.loginHeroImageUrl !== undefined
        ? sanitizeBrandImageUrl(body.loginHeroImageUrl, DEFAULT_SCHOOL_BRANDING.loginHeroImageUrl)
        : current.loginHeroImageUrl,
    loginSubheadline:
      body.loginSubheadline !== undefined
        ? sanitizeShortText(body.loginSubheadline, current.loginSubheadline, 140)
        : current.loginSubheadline,
    loginHeadline:
      body.loginHeadline !== undefined
        ? sanitizeShortText(body.loginHeadline, current.loginHeadline, 180)
        : current.loginHeadline,
    loginFormTitle:
      body.loginFormTitle !== undefined
        ? sanitizeShortText(body.loginFormTitle, current.loginFormTitle, 120)
        : current.loginFormTitle,
    loginFormSubtitle:
      body.loginFormSubtitle !== undefined
        ? sanitizeShortText(body.loginFormSubtitle, current.loginFormSubtitle, 260)
        : current.loginFormSubtitle,
    cardHeaderTitle:
      body.cardHeaderTitle !== undefined
        ? sanitizeShortText(body.cardHeaderTitle, current.cardHeaderTitle, 90) ||
          DEFAULT_SCHOOL_BRANDING.cardHeaderTitle
        : current.cardHeaderTitle,
    primaryColor: sanitizeHexColor(body.primaryColor, current.primaryColor),
    accentColor: sanitizeHexColor(body.accentColor, current.accentColor),
    bgPattern:
      body.bgPattern !== undefined
        ? sanitizeBgPattern(body.bgPattern, current.bgPattern)
        : sanitizeBgPattern(current.bgPattern, DEFAULT_SCHOOL_BRANDING.bgPattern),
    showDemoAccounts:
      typeof body.showDemoAccounts === 'boolean'
        ? body.showDemoAccounts
        : current.showDemoAccounts,
    showCreatedBy:
      typeof body.showCreatedBy === 'boolean'
        ? body.showCreatedBy
        : current.showCreatedBy,
    leaderboardPageEnabled:
      typeof body.leaderboardPageEnabled === 'boolean'
        ? body.leaderboardPageEnabled
        : current.leaderboardPageEnabled,
    geofenceEnabled:
      typeof body.geofenceEnabled === 'boolean'
        ? body.geofenceEnabled
        : current.geofenceEnabled,
    geofenceLat:
      body.geofenceLat === null
        ? null
        : typeof body.geofenceLat === 'number' && Number.isFinite(body.geofenceLat)
          ? Number(body.geofenceLat.toFixed(6))
          : current.geofenceLat ?? null,
    geofenceLng:
      body.geofenceLng === null
        ? null
        : typeof body.geofenceLng === 'number' && Number.isFinite(body.geofenceLng)
          ? Number(body.geofenceLng.toFixed(6))
          : current.geofenceLng ?? null,
    geofenceRadiusMeters:
      typeof body.geofenceRadiusMeters === 'number' && Number.isFinite(body.geofenceRadiusMeters)
        ? Math.max(20, Math.min(50_000, Math.round(body.geofenceRadiusMeters)))
        : current.geofenceRadiusMeters ?? 200,
    geofenceAllowedIps:
      typeof body.geofenceAllowedIps === 'string'
        ? sanitizeShortText(body.geofenceAllowedIps, '', 500)
        : current.geofenceAllowedIps ?? '',
  };

  saveSchoolBranding(next);
  const resolved = getSchoolBranding();
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'branding',
    action: 'Memperbarui Identitas Sekolah & White Label',
    targetLabel: resolved.schoolName,
    details: { appName: resolved.appName, academicYear: resolved.academicYear },
  });
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', resolved);
  res.json({ branding: resolved });
});

const EXAMBROWSER_CONFIG_KEY = 'exambrowser_config';

function getExamBrowserConfig(fallbackOrigin = ''): {
  enabled: boolean;
  serverUrl: string;
  kioskPin: string;
  blockScreenshot: boolean;
  lockTaskMode: boolean;
  blockStatusBar: boolean;
  requireExamBrowser: boolean;
  androidApkUrl: string;
  windowsExeUrl: string;
  updatedAt: string;
} {
  let saved: Record<string, unknown> = {};
  try {
    const row = db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .get(EXAMBROWSER_CONFIG_KEY) as { value?: string } | undefined;
    if (row?.value) {
      saved = JSON.parse(row.value) as Record<string, unknown>;
    }
  } catch {
    saved = {};
  }
  return {
    enabled: typeof saved.enabled === 'boolean' ? saved.enabled : true,
    serverUrl:
      typeof saved.serverUrl === 'string' && saved.serverUrl.trim()
        ? saved.serverUrl.trim()
        : fallbackOrigin,
    kioskPin:
      typeof saved.kioskPin === 'string' && saved.kioskPin.trim()
        ? saved.kioskPin.trim()
        : '202699',
    blockScreenshot:
      typeof saved.blockScreenshot === 'boolean' ? saved.blockScreenshot : true,
    lockTaskMode: typeof saved.lockTaskMode === 'boolean' ? saved.lockTaskMode : true,
    blockStatusBar:
      typeof saved.blockStatusBar === 'boolean' ? saved.blockStatusBar : true,
    requireExamBrowser:
      typeof saved.requireExamBrowser === 'boolean' ? saved.requireExamBrowser : false,
    androidApkUrl:
      typeof saved.androidApkUrl === 'string' ? saved.androidApkUrl.trim() : '',
    windowsExeUrl:
      typeof saved.windowsExeUrl === 'string' ? saved.windowsExeUrl.trim() : '',
    updatedAt:
      typeof saved.updatedAt === 'string' ? saved.updatedAt : new Date().toISOString(),
  };
}

app.get('/api/exambrowser/config', (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const origin = host ? `${proto}://${host}` : '';
  const cfg = getExamBrowserConfig(origin);
  const branding = getSchoolBranding();
  res.json({
    config: {
      ...cfg,
      kioskPin: '******',
    },
    schoolName: branding.schoolName,
    appName: branding.appName,
  });
});

app.get('/api/admin/exambrowser/config', requireAuth(['admin']), (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const origin = host ? `${proto}://${host}` : '';
  res.json({ config: getExamBrowserConfig(origin) });
});

app.put('/api/admin/exambrowser/config', requireAuth(['admin']), (req: AuthRequest, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const origin = host ? `${proto}://${host}` : '';
  const current = getExamBrowserConfig(origin);
  const body = (req.body || {}) as Record<string, unknown>;
  const next = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
    serverUrl:
      typeof body.serverUrl === 'string'
        ? body.serverUrl.trim().replace(/\/+$/, '') || origin
        : current.serverUrl,
    kioskPin:
      typeof body.kioskPin === 'string' && body.kioskPin.trim()
        ? body.kioskPin.trim().slice(0, 12)
        : current.kioskPin,
    blockScreenshot:
      typeof body.blockScreenshot === 'boolean'
        ? body.blockScreenshot
        : current.blockScreenshot,
    lockTaskMode:
      typeof body.lockTaskMode === 'boolean' ? body.lockTaskMode : current.lockTaskMode,
    blockStatusBar:
      typeof body.blockStatusBar === 'boolean' ? body.blockStatusBar : current.blockStatusBar,
    requireExamBrowser:
      typeof body.requireExamBrowser === 'boolean'
        ? body.requireExamBrowser
        : current.requireExamBrowser,
    androidApkUrl:
      typeof body.androidApkUrl === 'string'
        ? body.androidApkUrl.trim().slice(0, 500)
        : current.androidApkUrl,
    windowsExeUrl:
      typeof body.windowsExeUrl === 'string'
        ? body.windowsExeUrl.trim().slice(0, 500)
        : current.windowsExeUrl,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(`
    INSERT INTO system_config (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(EXAMBROWSER_CONFIG_KEY, JSON.stringify(next));

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'branding',
    action: 'Memperbarui Konfigurasi Exam Browser & Kiosk',
    targetLabel: next.serverUrl || 'Exam Browser',
    details: {
      enabled: next.enabled,
      blockScreenshot: next.blockScreenshot,
      lockTaskMode: next.lockTaskMode,
      blockStatusBar: next.blockStatusBar,
      requireExamBrowser: next.requireExamBrowser,
    },
  });
  res.json({ config: next });
});

app.get('/api/exambrowser/config.niskala', (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const origin = host ? `${proto}://${host}` : '';
  const cfg = getExamBrowserConfig(origin);
  const branding = getSchoolBranding();
  const payload = {
    schema: 'niskala-exambrowser/v1',
    appName: branding.appName,
    schoolName: branding.schoolName,
    serverUrl: cfg.serverUrl || origin,
    kioskPin: cfg.kioskPin,
    blockScreenshot: cfg.blockScreenshot,
    lockTaskMode: cfg.lockTaskMode,
    blockStatusBar: cfg.blockStatusBar,
    userAgentTag: 'NiskalaExamBrowser/1.0',
    generatedAt: new Date().toISOString(),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="niskala-exambrowser.niskala-cbt.json"');
  res.send(JSON.stringify(payload, null, 2));
});

app.get('/api/crypto/public-key', (_req, res) => {
  res.json({
    algorithm: 'RSA-OAEP-256+AES-256-GCM',
    publicKeyPem: getPublicKeyPem(),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password, qrCodeToken, demoRole, location } = req.body as {
    username?: string;
    password?: string;
    qrCodeToken?: string;
    demoRole?: UserRole;
    location?: { lat?: number; lng?: number; accuracy?: number } | null;
  };

  let userRow: Record<string, unknown> | undefined;

  if (demoRole && ['admin', 'teacher', 'student'].includes(demoRole)) {
    const branding = getSchoolBranding();
    if (!branding.showDemoAccounts) {
      res.status(403).json({
        error: 'Akses One-Click Demo sedang dinonaktifkan oleh admin.',
      });
      return;
    }
    const defaultUserByRole: Record<UserRole, string> = {
      admin: 'admin',
      teacher: 'guru01',
      student: '0091234561',
    };
    userRow =
      (db
        .prepare('SELECT * FROM users WHERE username = ?')
        .get(defaultUserByRole[demoRole]) as Record<string, unknown> | undefined) ||
      (db
        .prepare('SELECT * FROM users WHERE role = ? ORDER BY id ASC LIMIT 1')
        .get(demoRole) as Record<string, unknown> | undefined);
  } else if (qrCodeToken && qrCodeToken.trim()) {
    userRow = db
      .prepare('SELECT * FROM users WHERE qr_code_token = ?')
      .get(qrCodeToken.trim().toUpperCase()) as Record<string, unknown> | undefined;
    if (!userRow) {
      res.status(401).json({ error: 'Kode QR Kartu Peserta tidak terdaftar dalam sistem.' });
      return;
    }
  } else {
    if (!username || !password) {
      res.status(400).json({ error: 'Masukkan NISN/NIP dan kata sandi dengan lengkap.' });
      return;
    }
    userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as
      | Record<string, unknown>
      | undefined;

    if (!userRow) {
      res.status(401).json({ error: 'NISN/NIP atau kata sandi tidak sesuai.' });
      return;
    }

    const envAdminOverride = process.env.CBT_ADMIN_PASSCODE?.trim();
    const isAdminOverrideMatch =
      userRow.role === 'admin' && envAdminOverride && password === envAdminOverride;

    if (!isAdminOverrideMatch && !verifyPassword(password, String(userRow.password_hash))) {
      res.status(401).json({ error: 'NISN/NIP atau kata sandi tidak sesuai.' });
      return;
    }
  }

  if (!userRow) {
    res.status(401).json({ error: 'Akun tidak ditemukan.' });
    return;
  }

  const profile = mapUserRow(userRow);
  const clientIp = extractClientIp(req);
  const branding = getSchoolBranding();
  if (profile.role === 'student') {
    const geo = evaluateStudentGeofence(branding, clientIp, location);
    if (!geo.allowed) {
      res.status(403).json({ error: geo.reason || 'Akses dibatasi di luar area sekolah.' });
      return;
    }
    if (geo.lat !== null && geo.lng !== null) {
      recordAuditLog({
        actorId: profile.id,
        actorName: profile.name,
        actorRole: 'student',
        category: 'auth',
        action: 'Login Siswa dengan Titik Lokasi',
        targetLabel: profile.username,
        details: {
          ip: clientIp,
          lat: geo.lat,
          lng: geo.lng,
          distanceM: geo.distanceM,
        },
      });
    }
  }
  const token = signSessionToken({
    userId: profile.id,
    role: profile.role,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });

  res.json({ token, user: profile });
});

app.get('/api/auth/me', requireAuth(), (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/change-password', requireAuth(), (req: AuthRequest, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  const cleanCurrent = String(currentPassword || '');
  const cleanNew = String(newPassword || '').trim();

  if (!cleanCurrent) {
    res.status(400).json({ error: 'Kata sandi saat ini wajib diisi.' });
    return;
  }
  if (cleanNew.length < 6 || cleanNew.length > 100) {
    res.status(400).json({ error: 'Kata sandi baru harus terdiri dari 6 hingga 100 karakter.' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'Akun tidak ditemukan.' });
    return;
  }

  if (!verifyPassword(cleanCurrent, String(userRow.password_hash))) {
    res.status(401).json({ error: 'Kata sandi saat ini tidak cocok.' });
    return;
  }

  const nextHash = hashPassword(cleanNew);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, req.user!.id);

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'auth',
    action: 'Mengubah Kata Sandi Akun Sendiri',
    targetLabel: req.user!.username,
  });

  res.json({ updated: true });
});

app.patch('/api/auth/profile', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Akun tidak ditemukan.' });
    return;
  }

  const { name, username, nisnOrNip, room } = req.body as Record<string, unknown>;
  const cleanName = name !== undefined ? String(name).trim() : String(existing.name || '');
  const cleanUsername =
    username !== undefined ? String(username).trim() : String(existing.username || '');
  const cleanNip =
    nisnOrNip !== undefined ? String(nisnOrNip).trim() : String(existing.nisn_or_nip || '');
  const cleanRoom = room !== undefined ? String(room).trim() : String(existing.room || '');

  if (!cleanName || !cleanUsername) {
    res.status(400).json({ error: 'Nama lengkap dan username wajib diisi.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
    .get(cleanUsername, req.user!.id);
  if (dup) {
    res.status(409).json({ error: `Username "${cleanUsername}" sudah digunakan oleh akun lain.` });
    return;
  }

  db.prepare(
    'UPDATE users SET name = ?, username = ?, nisn_or_nip = ?, room = ? WHERE id = ?'
  ).run(cleanName, cleanUsername, cleanNip, cleanRoom, req.user!.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<
    string,
    unknown
  >;

  recordAuditLog({
    actorId: req.user!.id,
    actorName: cleanName,
    actorRole: req.user!.role,
    category: 'auth',
    action: 'Memperbarui Identitas Profil Sendiri',
    targetLabel: cleanUsername,
  });

  res.json({ user: mapUserRow(updated) });
});

// ========================
// Users / Students & School Classes Management (Admin CRUD)
// ========================
function getTeacherPerms(user: UserProfile) {
  return user.permissions || DEFAULT_TEACHER_PERMISSIONS;
}

function teacherCanAccessClass(user: UserProfile, className: string): boolean {
  if (user.role !== 'teacher') return true;
  const allowed = getTeacherPerms(user).allowedClasses;
  if (!allowed || allowed.length === 0) return true;
  return allowed.some((c) => c.toLowerCase() === String(className || '').trim().toLowerCase());
}

function teacherCanAccessSubject(user: UserProfile, subject: string, createdBy?: string): boolean {
  if (user.role !== 'teacher') return true;
  if (!getTeacherPerms(user).onlyOwnSubject) return true;
  if (createdBy && createdBy === user.id) return true;
  const mySubs = parseTeacherSubjects(user.subjects?.length ? user.subjects : user.subject).map((s) =>
    s.toLowerCase()
  );
  if (mySubs.length === 0) return false;
  return mySubs.includes(String(subject || '').trim().toLowerCase());
}

app.get('/api/users/students', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const className = typeof req.query.className === 'string' ? req.query.className.trim() : '';
  const rawLimit = Number(req.query.limit || 0);
  const rawOffset = Math.max(0, Math.floor(Number(req.query.offset || 0)));

  const whereParts: string[] = ["role = 'student'"];
  const params: unknown[] = [];

  if (className && className !== 'all') {
    whereParts.push('class_name = ?');
    params.push(className);
  }
  if (search) {
    whereParts.push('(LOWER(name) LIKE ? OR LOWER(nisn_or_nip) LIKE ? OR LOWER(class_name) LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  let sql = `SELECT * FROM users WHERE ${whereParts.join(' AND ')} ORDER BY class_name ASC, name ASC`;
  if (Number.isFinite(rawLimit) && rawLimit > 0) {
    const safeLimit = Math.min(5000, Math.floor(rawLimit));
    sql += ' LIMIT ? OFFSET ?';
    params.push(safeLimit, rawOffset);
  }

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  let students = rows.map(mapUserRow);
  if (req.user!.role === 'teacher') {
    students = students.filter((s) => teacherCanAccessClass(req.user!, s.className));
  }
  res.json({ students });
});

app.post('/api/users/students', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  if (req.user!.role === 'teacher' && !getTeacherPerms(req.user!).canManageStudents) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menambah data siswa.' });
    return;
  }
  const { name, nisnOrNip, className, room, password } = req.body as Record<string, unknown>;
  const cleanName = String(name || '').trim();
  const cleanNisn = String(nisnOrNip || '').trim();
  const cleanClass = String(className || '').trim();

  if (!cleanName || !cleanNisn || !cleanClass) {
    res.status(400).json({ error: 'Nama lengkap, NISN, dan kelas siswa wajib diisi.' });
    return;
  }
  if (req.user!.role === 'teacher' && !teacherCanAccessClass(req.user!, cleanClass)) {
    res.status(403).json({ error: `Anda hanya diizinkan mengelola kelas: ${getTeacherPerms(req.user!).allowedClasses.join(', ')}.` });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE username = ? OR nisn_or_nip = ?')
    .get(cleanNisn, cleanNisn);
  if (dup) {
    res.status(409).json({ error: `NISN ${cleanNisn} sudah terdaftar pada akun lain.` });
    return;
  }

  let resolvedRoom = String(room || '').trim();
  if (!resolvedRoom) {
    const clsRow = db
      .prepare('SELECT default_room FROM classes WHERE name = ?')
      .get(cleanClass) as { default_room: string } | undefined;
    resolvedRoom = clsRow?.default_room || 'Lab Komputer 01';
  }

  const id = `usr-stu-${crypto.randomUUID().slice(0, 8)}`;
  const rawPass = String(password || '').trim() || cleanNisn;
  const passHash = hashPassword(rawPass);
  const classCode = cleanClass.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'SMP';
  const qrToken = `QR-SMP-${classCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  db.prepare(`
    INSERT INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject)
    VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, '')
  `).run(id, cleanNisn, passHash, cleanName, cleanClass, resolvedRoom, cleanNisn, qrToken);

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ student: mapUserRow(created) });
});

app.patch('/api/users/students/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  if (req.user!.role === 'teacher' && !getTeacherPerms(req.user!).canManageStudents) {
    res.status(403).json({ error: 'Anda tidak memiliki izin mengubah data siswa.' });
    return;
  }
  const studentId = req.params.id;
  const existing = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'student'")
    .get(studentId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'teacher' && !teacherCanAccessClass(req.user!, String(existing.class_name || ''))) {
    res.status(403).json({ error: 'Siswa ini berada di luar kelas yang diizinkan untuk Anda.' });
    return;
  }

  const { name, nisnOrNip, className, room, password } = req.body as Record<string, unknown>;
  const cleanName = name !== undefined ? String(name).trim() : String(existing.name);
  const cleanNisn = nisnOrNip !== undefined ? String(nisnOrNip).trim() : String(existing.nisn_or_nip);
  const cleanClass = className !== undefined ? String(className).trim() : String(existing.class_name);
  const cleanRoom = room !== undefined ? String(room).trim() : String(existing.room);

  if (!cleanName || !cleanNisn || !cleanClass) {
    res.status(400).json({ error: 'Nama, NISN, dan kelas siswa tidak boleh kosong.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE (username = ? OR nisn_or_nip = ?) AND id != ?')
    .get(cleanNisn, cleanNisn, studentId);
  if (dup) {
    res.status(409).json({ error: `NISN ${cleanNisn} sudah digunakan oleh peserta lain.` });
    return;
  }

  const nextHash =
    typeof password === 'string' && password.trim().length > 0
      ? hashPassword(password.trim())
      : String(existing.password_hash);

  db.prepare(`
    UPDATE users
    SET username = ?, password_hash = ?, name = ?, class_name = ?, room = ?, nisn_or_nip = ?
    WHERE id = ? AND role = 'student'
  `).run(cleanNisn, nextHash, cleanName, cleanClass, cleanRoom, cleanNisn, studentId);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(studentId) as Record<
    string,
    unknown
  >;
  res.json({ student: mapUserRow(updated) });
});

function getStudentHistoryCounts(studentId: string) {
  const sessionsCount = (
    db.prepare('SELECT COUNT(*) as c FROM exam_sessions WHERE student_id = ?').get(studentId) as {
      c: number;
    }
  ).c;
  const submissionsCount = (
    db.prepare('SELECT COUNT(*) as c FROM submissions WHERE student_id = ?').get(studentId) as {
      c: number;
    }
  ).c;
  const attemptsCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM submission_attempts WHERE student_id = ?')
      .get(studentId) as { c: number }
  ).c;
  const logsCount = (
    db.prepare('SELECT COUNT(*) as c FROM proctoring_logs WHERE student_id = ?').get(studentId) as {
      c: number;
    }
  ).c;
  return {
    sessionsCount,
    submissionsCount,
    attemptsCount,
    logsCount,
    hasHistory: sessionsCount > 0 || submissionsCount > 0 || attemptsCount > 0,
  };
}

app.get('/api/users/students/:id/history-summary', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  if (req.user!.role === 'teacher' && !getTeacherPerms(req.user!).canManageStudents) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const target = db
    .prepare("SELECT id, name, username, class_name FROM users WHERE id = ? AND role = 'student'")
    .get(req.params.id) as { id: string; name: string; username: string; class_name: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'teacher' && !teacherCanAccessClass(req.user!, target.class_name)) {
    res.status(403).json({ error: 'Siswa ini berada di luar kelas Anda.' });
    return;
  }
  res.json({
    student: target,
    history: getStudentHistoryCounts(target.id),
  });
});

app.get('/api/admin/students/:id/progress', requireAuth(['admin']), (req, res) => {
  const studentId = req.params.id;
  const student = db
    .prepare("SELECT id, name, username, class_name, room, nisn_or_nip FROM users WHERE id = ? AND role = 'student'")
    .get(studentId) as Record<string, unknown> | undefined;
  if (!student) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  const sessionRows = db
    .prepare(
      `SELECT es.*, e.title AS exam_title, e.subject AS exam_subject, e.grade_level AS exam_grade_level, e.kkm AS exam_kkm
       FROM exam_sessions es
       JOIN exams e ON e.id = es.exam_id
       WHERE es.student_id = ?
       ORDER BY es.last_heartbeat_at DESC`
    )
    .all(studentId) as Array<Record<string, unknown>>;

  const submissionRows = db
    .prepare(
      `SELECT s.*, e.title AS exam_title, e.subject AS exam_subject, e.kkm AS exam_kkm
       FROM submissions s
       JOIN exams e ON e.id = s.exam_id
       WHERE s.student_id = ?
       ORDER BY s.submitted_at DESC`
    )
    .all(studentId) as Array<Record<string, unknown>>;

  const subBySession = new Map<string, Record<string, unknown>>();
  for (const sub of submissionRows) {
    subBySession.set(String(sub.session_id), sub);
  }

  const items = sessionRows.map((r) => {
    const sid = String(r.id);
    const sub = subBySession.get(sid);
    return {
      sessionId: sid,
      examId: String(r.exam_id),
      examTitle: String(r.exam_title),
      examSubject: String(r.exam_subject),
      examGradeLevel: String(r.exam_grade_level || ''),
      examKkm: Number(r.exam_kkm || 75),
      status: String(r.status),
      answeredCount: Number(r.answered_count || 0),
      totalQuestions: Number(r.total_questions || 0),
      violationsCount: Number(r.violations_count || 0),
      maxViolations: Number(r.max_violations || 3),
      integrityScore: Number(r.integrity_score ?? 100),
      extraMinutes: Number(r.extra_minutes || 0),
      lockCount: Number(r.lock_count || 0),
      followupNote: String(r.followup_note || ''),
      startedAt: r.started_at ? String(r.started_at) : null,
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      lastHeartbeatAt: String(r.last_heartbeat_at),
      submission: sub
        ? {
            id: String(sub.id),
            objectiveScore: Number(sub.objective_score || 0),
            essayScore: Number(sub.essay_score || 0),
            totalScore: Number(sub.total_score || 0),
            maxScore: Number(sub.max_score || 100),
            percentage: Number(sub.percentage || 0),
            passedKkm: Boolean(sub.passed_kkm),
            teacherFeedback: String(sub.teacher_feedback || ''),
            submittedAt: String(sub.submitted_at),
          }
        : null,
    };
  });

  res.json({
    student: {
      id: String(student.id),
      name: String(student.name),
      username: String(student.username),
      className: String(student.class_name || ''),
      room: String(student.room || ''),
      nisnOrNip: String(student.nisn_or_nip || ''),
    },
    items,
  });
});

app.patch('/api/admin/sessions/:sessionId/progress', requireAuth(['admin']), (req: AuthRequest, res) => {
  const sessionId = req.params.sessionId;
  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  const {
    status,
    answeredCount,
    violationsCount,
    integrityScore,
    extraMinutes,
    lockCount,
    followupNote,
    submissionPercentage,
    submissionFeedback,
  } = req.body as Record<string, unknown>;

  const validStatuses = ['ready', 'in_progress', 'locked', 'submitted', 'graded'];
  const nextStatus =
    typeof status === 'string' && validStatuses.includes(status)
      ? status
      : String(existing.status);
  const totalQ = Math.max(0, Number(existing.total_questions || 0));
  const maxViol = Math.max(1, Number(existing.max_violations || 3));
  const nextAnswered =
    answeredCount !== undefined
      ? Math.max(0, Math.min(totalQ || 9999, Math.floor(Number(answeredCount) || 0)))
      : Number(existing.answered_count || 0);
  const nextViolations =
    violationsCount !== undefined
      ? Math.max(0, Math.min(maxViol, Math.floor(Number(violationsCount) || 0)))
      : Number(existing.violations_count || 0);
  const nextIntegrity =
    integrityScore !== undefined
      ? Math.max(0, Math.min(100, Math.floor(Number(integrityScore) || 0)))
      : Number(existing.integrity_score ?? 100);
  const nextExtra =
    extraMinutes !== undefined
      ? Math.max(0, Math.min(240, Math.floor(Number(extraMinutes) || 0)))
      : Number(existing.extra_minutes || 0);
  const nextLockCount =
    lockCount !== undefined
      ? Math.max(0, Math.min(99, Math.floor(Number(lockCount) || 0)))
      : Number(existing.lock_count || 0);
  const nextNote =
    followupNote !== undefined ? String(followupNote).trim() : String(existing.followup_note || '');
  const now = new Date().toISOString();
  const nextLockedAt =
    nextStatus === 'locked'
      ? existing.locked_at
        ? String(existing.locked_at)
        : now
      : null;

  db.prepare(`
    UPDATE exam_sessions
    SET status = ?, answered_count = ?, violations_count = ?, integrity_score = ?,
        extra_minutes = ?, lock_count = ?, followup_note = ?, locked_at = ?, last_heartbeat_at = ?
    WHERE id = ?
  `).run(
    nextStatus,
    nextAnswered,
    nextViolations,
    nextIntegrity,
    nextExtra,
    nextLockCount,
    nextNote,
    nextLockedAt,
    now,
    sessionId
  );

  // Also update submission score/feedback if provided and submission exists
  if (submissionPercentage !== undefined || submissionFeedback !== undefined) {
    const subRow = db.prepare('SELECT * FROM submissions WHERE session_id = ?').get(sessionId) as
      | Record<string, unknown>
      | undefined;
    if (subRow) {
      const examRow = db
        .prepare('SELECT kkm FROM exams WHERE id = ?')
        .get(String(existing.exam_id)) as { kkm?: number } | undefined;
      const kkmVal = Number(examRow?.kkm || 75);
      const nextPct =
        submissionPercentage !== undefined
          ? Math.max(0, Math.min(100, Math.round(Number(submissionPercentage) * 10) / 10))
          : Number(subRow.percentage || 0);
      const maxScore = Number(subRow.max_score || 100);
      const nextTotal = Math.round(((nextPct / 100) * maxScore) * 100) / 100;
      const nextPassed = nextPct >= kkmVal ? 1 : 0;
      const nextFb =
        submissionFeedback !== undefined
          ? String(submissionFeedback).trim()
          : String(subRow.teacher_feedback || '');
      db.prepare(`
        UPDATE submissions
        SET percentage = ?, total_score = ?, passed_kkm = ?, teacher_feedback = ?, graded_at = ?
        WHERE id = ?
      `).run(nextPct, nextTotal, nextPassed, nextFb, now, String(subRow.id));
    }
  }

  const updated = getEnrichedSession(sessionId)!;
  broadcastToRoles(['admin', 'teacher'], 'session:updated', updated);
  if (nextStatus === 'in_progress' && String(existing.status) === 'locked') {
    sendToUser(String(existing.student_id), 'proctor:command', {
      sessionId,
      command: 'unlock',
      message: 'Status sesi Anda telah diperbarui oleh Admin.',
    });
  }

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action: 'Memodifikasi Progress Sesi Siswa',
    targetLabel: `${updated.studentName} · ${updated.examTitle}`,
    details: { sessionId, status: nextStatus, answeredCount: nextAnswered, violationsCount: nextViolations },
  });

  res.json({ session: updated });
});

app.delete('/api/admin/sessions/:sessionId/progress', requireAuth(['admin']), (req: AuthRequest, res) => {
  const sessionId = req.params.sessionId;
  const existing = getEnrichedSession(sessionId);
  if (!existing) {
    res.status(404).json({ error: 'Progress sesi ujian tidak ditemukan.' });
    return;
  }

  db.transaction(() => {
    db.prepare('DELETE FROM submissions WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM proctoring_logs WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM exam_sessions WHERE id = ?').run(sessionId);
  })();

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action: 'Menghapus Progress Ujian Siswa',
    targetLabel: `${existing.studentName} · ${existing.examTitle}`,
    details: { sessionId, examId: existing.examId, studentId: existing.studentId },
  });

  sendToUser(existing.studentId, 'proctor:command', {
    sessionId,
    command: 'reset_session',
    message: 'Progress ujian Anda telah dihapus oleh Admin.',
  });
  broadcastToRoles(['admin', 'teacher'], 'session:reset', { sessionId });

  res.json({ deleted: true, sessionId });
});

app.post('/api/admin/progress/bulk-reset', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { scope, examId, startDate, endDate, dryRun } = req.body as {
    scope?: 'all' | 'exam' | 'date_range';
    examId?: string;
    startDate?: string;
    endDate?: string;
    dryRun?: boolean;
  };

  if (scope !== 'all' && scope !== 'exam' && scope !== 'date_range') {
    res.status(400).json({ error: 'Pilih cakupan reset: all, exam, atau date_range.' });
    return;
  }

  const cleanExamId = String(examId || '').trim();
  if (scope === 'exam' && !cleanExamId) {
    res.status(400).json({ error: 'Pilih proses ujian yang akan direset.' });
    return;
  }

  let startIso = '';
  let endIso = '';
  if (scope === 'date_range') {
    if (
      !startDate ||
      !endDate ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate)
    ) {
      res.status(400).json({ error: 'Tanggal mulai dan tanggal akhir wajib berformat YYYY-MM-DD.' });
      return;
    }
    const sDate = new Date(`${startDate}T00:00:00`);
    const eDate = new Date(`${endDate}T23:59:59.999`);
    if (Number.isNaN(sDate.getTime()) || Number.isNaN(eDate.getTime()) || sDate.getTime() > eDate.getTime()) {
      res.status(400).json({ error: 'Rentang tanggal tidak valid.' });
      return;
    }
    startIso = sDate.toISOString();
    endIso = eDate.toISOString();
  }

  const whereParts: string[] = [];
  const params: unknown[] = [];

  if (cleanExamId && (scope === 'exam' || scope === 'date_range')) {
    whereParts.push('exam_id = ?');
    params.push(cleanExamId);
  }
  if (scope === 'date_range') {
    whereParts.push('COALESCE(submitted_at, started_at, last_heartbeat_at) >= ?');
    whereParts.push('COALESCE(submitted_at, started_at, last_heartbeat_at) <= ?');
    params.push(startIso, endIso);
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const targetSessions = db
    .prepare(`SELECT id, exam_id, student_id FROM exam_sessions ${whereSql}`)
    .all(...params) as Array<{ id: string; exam_id: string; student_id: string }>;

  const sessionIds = targetSessions.map((s) => String(s.id));

  let submissionsCount = 0;
  let attemptsCount = 0;
  if (scope === 'all') {
    submissionsCount = (db.prepare('SELECT COUNT(*) as c FROM submissions').get() as { c: number }).c;
    attemptsCount = (db.prepare('SELECT COUNT(*) as c FROM submission_attempts').get() as { c: number }).c;
  } else if (scope === 'exam') {
    submissionsCount = (
      db.prepare('SELECT COUNT(*) as c FROM submissions WHERE exam_id = ?').get(cleanExamId) as { c: number }
    ).c;
    attemptsCount = (
      db.prepare('SELECT COUNT(*) as c FROM submission_attempts WHERE exam_id = ?').get(cleanExamId) as {
        c: number;
      }
    ).c;
  } else {
    const attemptWhere = cleanExamId
      ? 'WHERE exam_id = ? AND submitted_at >= ? AND submitted_at <= ?'
      : 'WHERE submitted_at >= ? AND submitted_at <= ?';
    const attemptParams = cleanExamId ? [cleanExamId, startIso, endIso] : [startIso, endIso];
    attemptsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM submission_attempts ${attemptWhere}`).get(...attemptParams) as {
        c: number;
      }
    ).c;
    for (let i = 0; i < sessionIds.length; i += 500) {
      const chunk = sessionIds.slice(i, i + 500);
      const ph = chunk.map(() => '?').join(',');
      submissionsCount += (
        db.prepare(`SELECT COUNT(*) as c FROM submissions WHERE session_id IN (${ph})`).get(...chunk) as {
          c: number;
        }
      ).c;
    }
  }

  if (dryRun) {
    res.json({
      dryRun: true,
      sessionsCount: sessionIds.length,
      submissionsCount,
      attemptsCount,
    });
    return;
  }

  db.transaction(() => {
    if (scope === 'all') {
      db.prepare('DELETE FROM submissions').run();
      db.prepare('DELETE FROM submission_attempts').run();
      db.prepare('DELETE FROM proctoring_logs').run();
      db.prepare('DELETE FROM exam_sessions').run();
    } else if (scope === 'exam') {
      db.prepare('DELETE FROM submissions WHERE exam_id = ?').run(cleanExamId);
      db.prepare('DELETE FROM submission_attempts WHERE exam_id = ?').run(cleanExamId);
      db.prepare('DELETE FROM proctoring_logs WHERE exam_id = ?').run(cleanExamId);
      db.prepare('DELETE FROM exam_sessions WHERE exam_id = ?').run(cleanExamId);
    } else {
      const attemptWhere = cleanExamId
        ? 'WHERE exam_id = ? AND submitted_at >= ? AND submitted_at <= ?'
        : 'WHERE submitted_at >= ? AND submitted_at <= ?';
      const attemptParams = cleanExamId ? [cleanExamId, startIso, endIso] : [startIso, endIso];
      db.prepare(`DELETE FROM submission_attempts ${attemptWhere}`).run(...attemptParams);

      for (let i = 0; i < sessionIds.length; i += 500) {
        const chunk = sessionIds.slice(i, i + 500);
        const ph = chunk.map(() => '?').join(',');
        db.prepare(`DELETE FROM submissions WHERE session_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM proctoring_logs WHERE session_id IN (${ph})`).run(...chunk);
        db.prepare(`DELETE FROM exam_sessions WHERE id IN (${ph})`).run(...chunk);
      }
    }
  })();

  const examRow = cleanExamId
    ? (db.prepare('SELECT title FROM exams WHERE id = ?').get(cleanExamId) as { title?: string } | undefined)
    : undefined;

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action: 'Reset Massal Progress Siswa',
    targetLabel:
      scope === 'all'
        ? 'Semua Progress Siswa'
        : scope === 'exam'
          ? `Ujian: ${examRow?.title || cleanExamId}`
          : `Rentang ${startDate} s/d ${endDate}${examRow?.title ? ` (${examRow.title})` : ''}`,
    details: {
      scope,
      examId: cleanExamId || null,
      startDate: startDate || null,
      endDate: endDate || null,
      deletedSessions: sessionIds.length,
      deletedSubmissions: submissionsCount,
      deletedAttempts: attemptsCount,
    },
  });

  for (const s of targetSessions) {
    sendToUser(String(s.student_id), 'proctor:command', {
      sessionId: String(s.id),
      command: 'reset_session',
      message: 'Progress ujian Anda telah direset oleh Admin.',
    });
  }
  broadcastToRoles(['admin', 'teacher'], 'session:reset', {
    bulk: true,
    scope,
    examId: cleanExamId || undefined,
  });

  res.json({
    deleted: true,
    scope,
    deletedSessions: sessionIds.length,
    deletedSubmissions: submissionsCount,
    deletedAttempts: attemptsCount,
  });
});

app.delete('/api/users/students/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  if (req.user!.role === 'teacher' && !getTeacherPerms(req.user!).canManageStudents) {
    res.status(403).json({ error: 'Anda tidak memiliki izin menghapus data siswa.' });
    return;
  }
  const studentId = req.params.id;
  const target = db
    .prepare("SELECT id, name, username, class_name FROM users WHERE id = ? AND role = 'student'")
    .get(studentId) as { id: string; name: string; username: string; class_name: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'teacher' && !teacherCanAccessClass(req.user!, target.class_name)) {
    res.status(403).json({ error: 'Siswa ini berada di luar kelas yang diizinkan untuk Anda.' });
    return;
  }

  const history = getStudentHistoryCounts(studentId);
  const force = req.query.force === 'true';
  if (history.hasHistory && !force) {
    res.status(409).json({
      requiresConfirmation: true,
      history,
      error: `Siswa ${target.name} memiliki riwayat ujian (${history.sessionsCount} sesi, ${history.submissionsCount} nilai). Konfirmasi penghapusan diperlukan.`,
    });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM proctoring_logs WHERE student_id = ?').run(studentId);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(studentId);
    db.prepare('DELETE FROM submission_attempts WHERE student_id = ?').run(studentId);
    db.prepare('DELETE FROM submissions WHERE student_id = ?').run(studentId);
    db.prepare('DELETE FROM exam_sessions WHERE student_id = ?').run(studentId);
    db.prepare("DELETE FROM users WHERE id = ? AND role = 'student'").run(studentId);
  });
  tx();

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'users',
    action: history.hasHistory
      ? `Menghapus Siswa beserta Riwayat Ujian (${history.submissionsCount} nilai)`
      : 'Menghapus Data Siswa',
    targetLabel: `${target.name} (${target.username})`,
    details: history,
  });

  res.json({ deleted: true, deletedHistory: history.hasHistory });
});

// ========================
// Admin Account Management (Teachers CRUD & Password Reset for All Roles)
// ========================
app.get('/api/users/accounts', requireAuth(['admin']), (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM users ORDER BY role ASC, class_name ASC, name ASC')
    .all() as Array<Record<string, unknown>>;
  const mapped = rows.map(mapUserRow);
  res.json({
    students: mapped.filter((u) => u.role === 'student'),
    teachers: mapped.filter((u) => u.role === 'teacher'),
    admins: mapped.filter((u) => u.role === 'admin'),
  });
});

app.post('/api/users/teachers', requireAuth(['admin']), (req, res) => {
  const { name, username, nisnOrNip, subject, subjects, room, password, permissions } = req.body as Record<string, unknown>;
  const cleanName = String(name || '').trim();
  const cleanUsername = String(username || nisnOrNip || '').trim();
  const cleanNip = String(nisnOrNip || username || '').trim();
  const cleanSubjects = parseTeacherSubjects(subjects !== undefined ? subjects : subject);
  const cleanSubject = cleanSubjects.join(', ');
  const cleanRoom = String(room || 'Ruang Guru').trim();
  const rawPass = String(password || '').trim() || 'guru123';
  const cleanPerms = normalizeTeacherPermissions(permissions);

  if (!cleanName || !cleanUsername || cleanSubjects.length === 0) {
    res.status(400).json({ error: 'Nama lengkap guru, username/NIP, dan minimal 1 mata pelajaran wajib diisi.' });
    return;
  }
  if (rawPass.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  const dup = db
    .prepare("SELECT id FROM users WHERE username = ? OR (nisn_or_nip != '' AND nisn_or_nip = ?)")
    .get(cleanUsername, cleanNip);
  if (dup) {
    res.status(409).json({ error: `Username atau NIP "${cleanUsername}" sudah digunakan oleh akun lain.` });
    return;
  }

  const id = `usr-teacher-${crypto.randomUUID().slice(0, 8)}`;
  const passHash = hashPassword(rawPass);
  const qrToken = `QR-GRU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const mgmpLabel = `MGMP ${cleanSubject}`;

  db.prepare(`
    INSERT INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject, permissions_json)
    VALUES (?, ?, ?, ?, 'teacher', ?, ?, ?, ?, ?, ?)
  `).run(id, cleanUsername, passHash, cleanName, mgmpLabel, cleanRoom, cleanNip, qrToken, cleanSubject, JSON.stringify(cleanPerms));

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ teacher: mapUserRow(created) });
});

app.patch('/api/users/teachers/:id', requireAuth(['admin']), (req, res) => {
  const teacherId = req.params.id;
  const existing = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'teacher'")
    .get(teacherId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data akun guru tidak ditemukan.' });
    return;
  }

  const { name, username, nisnOrNip, subject, subjects, room, password, permissions } = req.body as Record<string, unknown>;
  const cleanName = name !== undefined ? String(name).trim() : String(existing.name);
  const cleanUsername = username !== undefined ? String(username).trim() : String(existing.username);
  const cleanNip = nisnOrNip !== undefined ? String(nisnOrNip).trim() : String(existing.nisn_or_nip);
  const cleanSubjects =
    subjects !== undefined || subject !== undefined
      ? parseTeacherSubjects(subjects !== undefined ? subjects : subject)
      : parseTeacherSubjects(existing.subject);
  const cleanSubject = cleanSubjects.join(', ');
  const cleanRoom = room !== undefined ? String(room).trim() : String(existing.room || 'Ruang Guru');

  if (!cleanName || !cleanUsername || cleanSubjects.length === 0) {
    res.status(400).json({ error: 'Nama guru, username/NIP, dan minimal 1 mata pelajaran tidak boleh kosong.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
    .get(cleanUsername, teacherId);
  if (dup) {
    res.status(409).json({ error: `Username "${cleanUsername}" sudah dipakai akun lain.` });
    return;
  }

  let nextHash = String(existing.password_hash);
  if (typeof password === 'string' && password.trim().length > 0) {
    if (password.trim().length < 6) {
      res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }
    nextHash = hashPassword(password.trim());
  }

  const nextPermsJson =
    permissions !== undefined
      ? JSON.stringify(normalizeTeacherPermissions(permissions))
      : String(existing.permissions_json || '{}');

  db.prepare(`
    UPDATE users
    SET username = ?, password_hash = ?, name = ?, class_name = ?, room = ?, nisn_or_nip = ?, subject = ?, permissions_json = ?
    WHERE id = ? AND role = 'teacher'
  `).run(cleanUsername, nextHash, cleanName, `MGMP ${cleanSubject}`, cleanRoom, cleanNip, cleanSubject, nextPermsJson, teacherId);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(teacherId) as Record<string, unknown>;
  res.json({ teacher: mapUserRow(updated) });
});

app.delete('/api/users/teachers/:id', requireAuth(['admin']), (req: AuthRequest, res) => {
  const teacherId = req.params.id;
  if (teacherId === req.user!.id) {
    res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang aktif digunakan.' });
    return;
  }
  const result = db
    .prepare("DELETE FROM users WHERE id = ? AND role = 'teacher'")
    .run(teacherId);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Data akun guru tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});

app.patch('/api/users/admins/:id', requireAuth(['admin']), (req: AuthRequest, res) => {
  const adminId = req.params.id;
  const existing = db
    .prepare("SELECT * FROM users WHERE id = ? AND role = 'admin'")
    .get(adminId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data akun administrator tidak ditemukan.' });
    return;
  }

  const { name, username, nisnOrNip, room } = req.body as Record<string, unknown>;
  const cleanName = name !== undefined ? String(name).trim().slice(0, 120) : String(existing.name);
  const cleanUsername =
    username !== undefined ? String(username).trim().slice(0, 64) : String(existing.username);
  const cleanNip =
    nisnOrNip !== undefined ? String(nisnOrNip).trim().slice(0, 40) : String(existing.nisn_or_nip || '');
  const cleanRoom =
    room !== undefined ? String(room).trim().slice(0, 80) : String(existing.room || 'Ruang Server Utama');

  if (!cleanName || !cleanUsername) {
    res.status(400).json({ error: 'Nama administrator dan username tidak boleh kosong.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
    .get(cleanUsername, adminId);
  if (dup) {
    res.status(409).json({ error: `Username "${cleanUsername}" sudah digunakan oleh akun lain.` });
    return;
  }

  db.prepare(`
    UPDATE users
    SET name = ?, username = ?, nisn_or_nip = ?, room = ?
    WHERE id = ? AND role = 'admin'
  `).run(cleanName, cleanUsername, cleanNip, cleanRoom, adminId);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(adminId) as Record<
    string,
    unknown
  >;
  const mappedAdmin = mapUserRow(updated);
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'users',
    action: 'Memperbarui Profil Akun Administrator',
    targetLabel: `${mappedAdmin.name} (${mappedAdmin.username})`,
    details: { adminId, room: mappedAdmin.room },
  });
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', getSchoolBranding());
  res.json({ admin: mappedAdmin });
});

app.patch('/api/users/:id/password', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const targetId = req.params.id;
  const { newPassword, resetToNisn } = req.body as {
    newPassword?: string;
    resetToNisn?: boolean;
  };

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as
    | Record<string, unknown>
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Akun pengguna tidak ditemukan.' });
    return;
  }

  if (req.user!.role === 'teacher') {
    const perms = getTeacherPerms(req.user!);
    if (!perms.canManageStudents || String(target.role) !== 'student') {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah/mereset sandi akun ini.' });
      return;
    }
    if (!teacherCanAccessClass(req.user!, String(target.class_name || ''))) {
      res.status(403).json({ error: 'Siswa ini berada di luar kelas yang diizinkan untuk Anda.' });
      return;
    }
  }

  const cleanPassword = resetToNisn
    ? String(target.nisn_or_nip || target.username || '').trim()
    : String(newPassword || '').trim();

  if (cleanPassword.length < 4 || cleanPassword.length > 100) {
    res.status(400).json({ error: 'Kata sandi baru harus terdiri dari minimal 4 karakter.' });
    return;
  }

  const nextHash = hashPassword(cleanPassword);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, targetId);

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'users',
    action: resetToNisn ? 'Reset Kata Sandi Siswa ke NISN' : 'Mengubah Kata Sandi Akun Pengguna',
    targetLabel: `${String(target.name)} (${String(target.username)})`,
  });

  res.json({
    updated: true,
    user: mapUserRow(target),
  });
});

app.post('/api/users/students/import', requireAuth(['admin']), (req, res) => {
  const { items, upsertExisting, defaultRoom, autoRoomCapacity, autoRoomPrefix } = req.body as {
    items?: Array<Record<string, unknown>>;
    upsertExisting?: boolean;
    defaultRoom?: string;
    autoRoomCapacity?: number;
    autoRoomPrefix?: string;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Daftar data siswa kosong. Pastikan file Excel berisi minimal 1 baris data.' });
    return;
  }
  if (items.length > 2000) {
    res.status(400).json({ error: 'Maksimal 2.000 siswa per satu kali permintaan impor Excel.' });
    return;
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const autoCreatedClasses: string[] = [];
  const roomCounts = new Map<string, number>();
  const errors: string[] = [];
  const now = new Date().toISOString();
  const fallbackRoom = String(defaultRoom || '').trim() || 'Ruang Ujian 01';
  const cleanAutoPrefix = String(autoRoomPrefix || '').trim() || 'Ruang Ujian';
  const parsedAutoCap =
    typeof autoRoomCapacity === 'number' && autoRoomCapacity > 0
      ? Math.max(1, Math.min(100, Math.floor(autoRoomCapacity)))
      : 0;
  let autoSeatCounter = 0;

  const findClassStmt = db.prepare('SELECT id, name, default_room FROM classes WHERE UPPER(name) = UPPER(?)');
  const insertClassStmt = db.prepare(`
    INSERT INTO classes (id, name, grade_level, homeroom_teacher, default_room, capacity, created_at)
    VALUES (?, ?, ?, ?, ?, 32, ?)
  `);
  const findUserByNisnStmt = db.prepare(
    'SELECT id, role, password_hash FROM users WHERE username = ? OR nisn_or_nip = ?'
  );
  const insertStudentStmt = db.prepare(`
    INSERT INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject)
    VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, '')
  `);
  const updateStudentStmt = db.prepare(`
    UPDATE users
    SET name = ?, class_name = ?, room = ?, password_hash = ?
    WHERE id = ? AND role = 'student'
  `);

  const runImport = db.transaction(() => {
    items.forEach((raw, idx) => {
      const rowNum = idx + 1;
      const cleanName = String(raw.name || '').trim();
      const cleanNisn = String(raw.nisnOrNip || '').trim();
      const rawClass = String(raw.className || '').trim();

      if (!cleanName || !cleanNisn || !rawClass) {
        skippedCount++;
        errors.push(`Baris #${rowNum}: Nama, NISN, dan Kelas wajib terisi.`);
        return;
      }

      const { className, gradeLevel } = normalizeSmpClassAndGrade(rawClass);
      const rawRoom = String(raw.room || '').trim();

      // Ensure academic class (rombel) exists — kept separate from exam room assignment
      let clsRow = findClassStmt.get(className) as
        | { id: string; name: string; default_room: string }
        | undefined;

      if (!clsRow) {
        const newClsId = `cls-${crypto.randomUUID().slice(0, 8)}`;
        insertClassStmt.run(
          newClsId,
          className,
          gradeLevel,
          'Belum ditetapkan',
          `Kelas ${className}`,
          now
        );
        clsRow = { id: newClsId, name: className, default_room: `Kelas ${className}` };
        autoCreatedClasses.push(className);
      }

      // Independent exam room per student: Excel column -> auto capacity partition -> fallbackRoom
      let resolvedRoom = rawRoom;
      if (!resolvedRoom) {
        if (parsedAutoCap > 0) {
          const roomIdx = Math.floor(autoSeatCounter / parsedAutoCap) + 1;
          autoSeatCounter++;
          resolvedRoom = `${cleanAutoPrefix} ${String(roomIdx).padStart(2, '0')}`;
        } else {
          resolvedRoom = fallbackRoom;
        }
      }

      const existingUser = findUserByNisnStmt.get(cleanNisn, cleanNisn) as
        | { id: string; role: string; password_hash: string }
        | undefined;

      if (existingUser) {
        if (existingUser.role !== 'student') {
          skippedCount++;
          errors.push(`Baris #${rowNum}: NISN/Username ${cleanNisn} sudah dipakai akun non-siswa.`);
          return;
        }
        if (upsertExisting) {
          const rawPass = String(raw.password || '').trim();
          const nextHash = rawPass ? hashPassword(rawPass) : existingUser.password_hash;
          updateStudentStmt.run(cleanName, clsRow.name, resolvedRoom, nextHash, existingUser.id);
          updatedCount++;
          roomCounts.set(resolvedRoom, (roomCounts.get(resolvedRoom) || 0) + 1);
        } else {
          skippedCount++;
          errors.push(`Baris #${rowNum}: NISN ${cleanNisn} dilewati karena sudah terdaftar.`);
        }
        return;
      }

      const id = `usr-stu-${crypto.randomUUID().slice(0, 8)}`;
      const rawPass = String(raw.password || '').trim() || cleanNisn;
      const passHash = hashPassword(rawPass);
      const classCode = clsRow.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'SMP';
      const qrToken = `QR-SMP-${classCode}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      insertStudentStmt.run(
        id,
        cleanNisn,
        passHash,
        cleanName,
        clsRow.name,
        resolvedRoom,
        cleanNisn,
        qrToken
      );
      createdCount++;
      roomCounts.set(resolvedRoom, (roomCounts.get(resolvedRoom) || 0) + 1);
    });
  });

  runImport();

  const assignedRooms = Array.from(roomCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([room, count]) => ({ room, count }));

  res.status(201).json({
    createdCount,
    updatedCount,
    skippedCount,
    autoCreatedClasses,
    assignedRooms,
    errors: errors.slice(0, 15),
  });
});

app.get('/api/classes', requireAuth(['admin', 'teacher']), (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM classes ORDER BY grade_level ASC, name ASC')
    .all() as Array<Record<string, unknown>>;
  const countStmt = db.prepare(
    "SELECT COUNT(*) as c FROM users WHERE role = 'student' AND class_name = ?"
  );

  const classes = rows.map((r) => {
    const className = String(r.name);
    const cnt = (countStmt.get(className) as { c: number }).c;
    return {
      id: String(r.id),
      name: className,
      gradeLevel: String(r.grade_level),
      homeroomTeacher: String(r.homeroom_teacher || ''),
      defaultRoom: String(r.default_room || 'Lab Komputer 01'),
      capacity: Number(r.capacity || 32),
      studentCount: cnt,
      createdAt: String(r.created_at),
    };
  });

  res.json({ classes });
});

app.post('/api/classes', requireAuth(['admin']), (req, res) => {
  const { name, gradeLevel, homeroomTeacher, defaultRoom, capacity } = req.body as Record<
    string,
    unknown
  >;
  const cleanName = String(name || '').trim().toUpperCase();
  const cleanGrade = String(gradeLevel || 'Kelas VII').trim();

  if (!cleanName) {
    res.status(400).json({ error: 'Nama kelas (misal VII-C atau IX-C) wajib diisi.' });
    return;
  }

  const dup = db.prepare('SELECT id FROM classes WHERE name = ?').get(cleanName);
  if (dup) {
    res.status(409).json({ error: `Kelas ${cleanName} sudah terdaftar.` });
    return;
  }

  const id = `cls-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const cap = Math.max(1, Math.min(5000, Number(capacity) || 32));
  const roomVal = String(defaultRoom || 'Lab Komputer 01').trim();
  const teacherVal = String(homeroomTeacher || '').trim();

  db.prepare(`
    INSERT INTO classes (id, name, grade_level, homeroom_teacher, default_room, capacity, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, cleanName, cleanGrade, teacherVal, roomVal, cap, now);

  res.status(201).json({
    schoolClass: {
      id,
      name: cleanName,
      gradeLevel: cleanGrade,
      homeroomTeacher: teacherVal,
      defaultRoom: roomVal,
      capacity: cap,
      studentCount: 0,
      createdAt: now,
    },
  });
});

app.post('/api/classes/import', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { items } = req.body as {
    items?: Array<{
      name?: string;
      gradeLevel?: string;
      homeroomTeacher?: string;
      defaultRoom?: string;
      capacity?: number;
    }>;
  };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Daftar kelas impor kosong atau tidak valid.' });
    return;
  }

  let createdCount = 0;
  let updatedCount = 0;
  const now = new Date().toISOString();

  const findStmt = db.prepare('SELECT * FROM classes WHERE name = ?');
  const insertStmt = db.prepare(`
    INSERT INTO classes (id, name, grade_level, homeroom_teacher, default_room, capacity, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE classes
    SET grade_level = ?, homeroom_teacher = ?, default_room = ?, capacity = ?
    WHERE id = ?
  `);

  const tx = db.transaction(() => {
    for (const raw of items) {
      const cleanRaw = String(raw.name || '').trim();
      if (!cleanRaw) continue;
      const normalized = normalizeSmpClassAndGrade(cleanRaw);
      const resolvedGrade =
        raw.gradeLevel && raw.gradeLevel.trim()
          ? raw.gradeLevel.trim()
          : normalized.gradeLevel;
      const cap = Math.max(1, Math.min(5000, Number(raw.capacity) || 32));
      const teacher = String(raw.homeroomTeacher || '').trim();
      const room = String(raw.defaultRoom || 'Lab Komputer 01').trim();

      const existing = findStmt.get(normalized.className) as { id: string } | undefined;
      if (existing) {
        updateStmt.run(resolvedGrade, teacher, room, cap, existing.id);
        updatedCount++;
      } else {
        insertStmt.run(
          `cls-${crypto.randomUUID().slice(0, 8)}`,
          normalized.className,
          resolvedGrade,
          teacher,
          room,
          cap,
          now
        );
        createdCount++;
      }
    }
  });

  tx();

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'users',
    action: `Impor Data Kelas dari Excel (${createdCount} baru, ${updatedCount} diperbarui)`,
    targetLabel: 'Manajemen Kelas',
    details: { createdCount, updatedCount },
  });

  res.status(201).json({ createdCount, updatedCount });
});

app.patch('/api/classes/:id', requireAuth(['admin']), (req, res) => {
  const classId = req.params.id;
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data kelas tidak ditemukan.' });
    return;
  }

  const { name, gradeLevel, homeroomTeacher, defaultRoom, capacity } = req.body as Record<
    string,
    unknown
  >;
  const oldName = String(existing.name);
  const cleanName = name !== undefined ? String(name).trim().toUpperCase() : oldName;
  const cleanGrade =
    gradeLevel !== undefined ? String(gradeLevel).trim() : String(existing.grade_level);
  const teacherVal =
    homeroomTeacher !== undefined
      ? String(homeroomTeacher).trim()
      : String(existing.homeroom_teacher || '');
  const roomVal =
    defaultRoom !== undefined ? String(defaultRoom).trim() : String(existing.default_room || '');
  const cap =
    capacity !== undefined
      ? Math.max(1, Math.min(5000, Number(capacity) || 32))
      : Number(existing.capacity || 32);

  if (!cleanName) {
    res.status(400).json({ error: 'Nama kelas tidak boleh kosong.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM classes WHERE name = ? AND id != ?')
    .get(cleanName, classId);
  if (dup) {
    res.status(409).json({ error: `Nama kelas ${cleanName} sudah digunakan.` });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE classes
      SET name = ?, grade_level = ?, homeroom_teacher = ?, default_room = ?, capacity = ?
      WHERE id = ?
    `).run(cleanName, cleanGrade, teacherVal, roomVal, cap, classId);

    if (cleanName !== oldName) {
      db.prepare("UPDATE users SET class_name = ? WHERE role = 'student' AND class_name = ?").run(
        cleanName,
        oldName
      );
    }
  });
  tx();

  const cnt = (
    db
      .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND class_name = ?")
      .get(cleanName) as { c: number }
  ).c;

  res.json({
    schoolClass: {
      id: classId,
      name: cleanName,
      gradeLevel: cleanGrade,
      homeroomTeacher: teacherVal,
      defaultRoom: roomVal,
      capacity: cap,
      studentCount: cnt,
      createdAt: String(existing.created_at),
    },
  });
});

app.delete('/api/classes/:id', requireAuth(['admin']), (req, res) => {
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Kelas tidak ditemukan.' });
    return;
  }

  const assignedCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'student' AND class_name = ?")
      .get(String(existing.name)) as { c: number }
  ).c;

  if (assignedCount > 0) {
    res.status(400).json({
      error: `Kelas ${String(existing.name)} masih memiliki ${assignedCount} siswa. Pindahkan siswa terlebih dahulu sebelum menghapus kelas.`,
    });
    return;
  }

  db.prepare('DELETE FROM classes WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// ========================
// Question Bank (Paket Bank Soal — Buat Soal Dulu Baru Jadwalkan Ujian)
// ========================
function canModifyQuestionBank(user: UserProfile, bankRow: Record<string, unknown>): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'teacher') {
    return String(bankRow.created_by || '') === user.id;
  }
  return false;
}

function mapQuestionBankRow(row: Record<string, unknown>, questionCount: number) {
  return {
    id: String(row.id),
    title: String(row.title),
    subject: String(row.subject),
    gradeLevel: String(row.grade_level),
    description: String(row.description || ''),
    questionCount,
    archived: Boolean(row.archived),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    createdBy: String(row.created_by || 'usr-admin-1'),
    creatorName: row.creator_name ? String(row.creator_name) : undefined,
    creatorRole: row.creator_role ? (String(row.creator_role) as UserRole) : undefined,
    createdAt: String(row.created_at),
  };
}

function cloneBankQuestionsToExam(bankId: string, examId: string): number {
  const bankQs = db
    .prepare(
      'SELECT * FROM bank_questions WHERE bank_id = ? AND COALESCE(archived, 0) = 0 ORDER BY order_index ASC'
    )
    .all(bankId) as Array<Record<string, unknown>>;

  const insertQ = db.prepare(`
    INSERT INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);

  let order = 1;
  for (const q of bankQs) {
    insertQ.run(
      `q-${crypto.randomUUID().slice(0, 8)}`,
      examId,
      order++,
      String(q.type),
      String(q.prompt),
      q.image_url ? String(q.image_url) : null,
      String(q.topic || 'Umum'),
      String(q.difficulty || 'sedang'),
      Number(q.points || 10),
      q.options_json ? String(q.options_json) : null,
      q.statements_json ? String(q.statements_json) : null,
      q.matching_pairs_json ? String(q.matching_pairs_json) : null,
      q.correct_answer_json ? String(q.correct_answer_json) : null,
      String(q.rubric || '')
    );
  }
  return bankQs.length;
}

app.get('/api/question-banks', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const rows = db
    .prepare(
      `SELECT qb.*, u.name AS creator_name, u.role AS creator_role
       FROM question_banks qb
       LEFT JOIN users u ON u.id = qb.created_by
       ORDER BY qb.archived ASC, qb.grade_level ASC, qb.created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;
  const countStmt = db.prepare(
    'SELECT COUNT(*) as c FROM bank_questions WHERE bank_id = ? AND COALESCE(archived, 0) = 0'
  );
  let banks = rows.map((row) => {
    const cnt = (countStmt.get(String(row.id)) as { c: number }).c;
    return mapQuestionBankRow(row, cnt);
  });
  if (req.user!.role === 'teacher') {
    banks = banks.filter((b) => teacherCanAccessSubject(req.user!, b.subject, b.createdBy));
  }
  res.json({ banks });
});

app.post('/api/question-banks', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const { title, subject, gradeLevel, description } = req.body as Record<string, unknown>;
  if (!title || !String(title).trim() || !subject || !String(subject).trim()) {
    res.status(400).json({ error: 'Nama paket soal dan mata pelajaran wajib diisi.' });
    return;
  }

  const id = `bank-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO question_banks (id, title, subject, grade_level, description, archived, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(
    id,
    String(title).trim(),
    String(subject).trim(),
    String(gradeLevel || 'Kelas IX'),
    String(description || '').trim(),
    req.user!.id,
    now
  );

  const row = db
    .prepare(
      `SELECT qb.*, u.name AS creator_name, u.role AS creator_role
       FROM question_banks qb
       LEFT JOIN users u ON u.id = qb.created_by
       WHERE qb.id = ?`
    )
    .get(id) as Record<string, unknown>;
  res.status(201).json({ bank: mapQuestionBankRow(row, 0) });
});

app.patch('/api/question-banks/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const bankId = req.params.id;
  const existing = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(bankId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Paket bank soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, existing)) {
    res.status(403).json({
      error: 'Bank soal milik Admin atau guru lain tidak dapat diubah/diarsipkan oleh Anda.',
    });
    return;
  }

  const { title, subject, gradeLevel, description, archived } = req.body as Record<
    string,
    unknown
  >;
  const nextArchived =
    archived !== undefined ? (archived ? 1 : 0) : Number(existing.archived || 0);
  const nextArchivedAt =
    archived !== undefined
      ? archived
        ? new Date().toISOString()
        : null
      : existing.archived_at
        ? String(existing.archived_at)
        : null;

  db.prepare(`
    UPDATE question_banks
    SET title = ?, subject = ?, grade_level = ?, description = ?, archived = ?, archived_at = ?
    WHERE id = ?
  `).run(
    title !== undefined && String(title).trim() ? String(title).trim() : String(existing.title),
    subject !== undefined && String(subject).trim()
      ? String(subject).trim()
      : String(existing.subject),
    gradeLevel !== undefined ? String(gradeLevel) : String(existing.grade_level),
    description !== undefined ? String(description).trim() : String(existing.description || ''),
    nextArchived,
    nextArchivedAt,
    bankId
  );

  const updated = db
    .prepare(
      `SELECT qb.*, u.name AS creator_name, u.role AS creator_role
       FROM question_banks qb
       LEFT JOIN users u ON u.id = qb.created_by
       WHERE qb.id = ?`
    )
    .get(bankId) as Record<string, unknown>;
  const cnt = (
    db
      .prepare(
        'SELECT COUNT(*) as c FROM bank_questions WHERE bank_id = ? AND COALESCE(archived, 0) = 0'
      )
      .get(bankId) as { c: number }
  ).c;
  res.json({ bank: mapQuestionBankRow(updated, cnt) });
});

app.post('/api/question-banks/:id/duplicate', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const sourceId = req.params.id;
  const sourceBank = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(sourceId) as
    | Record<string, unknown>
    | undefined;
  if (!sourceBank) {
    res.status(404).json({ error: 'Paket bank soal sumber tidak ditemukan.' });
    return;
  }

  const baseTitle =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 140)
      : String(sourceBank.title).trim().slice(0, 140);

  // Strip trailing "(Salinan...)" when generating next copy number so names stay clean and unique
  const rootTitle = baseTitle.replace(/\s*\(Salinan(?:\s+\d+)?\)\s*$/i, '').trim() || baseTitle;
  const existingTitles = new Set(
    (
      db.prepare('SELECT title FROM question_banks').all() as Array<{ title: string }>
    ).map((r) => String(r.title).trim().toLowerCase())
  );

  let uniqueTitle = `${rootTitle} (Salinan)`;
  if (existingTitles.has(uniqueTitle.toLowerCase())) {
    let copyNum = 2;
    while (existingTitles.has(`${rootTitle} (Salinan ${copyNum})`.toLowerCase())) {
      copyNum++;
    }
    uniqueTitle = `${rootTitle} (Salinan ${copyNum})`;
  }
  const includeArchived = Boolean(req.body?.includeArchived);

  const newBankId = `bank-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const sourceQuestions = db
    .prepare(
      `SELECT * FROM bank_questions WHERE bank_id = ? ${
        includeArchived ? '' : 'AND COALESCE(archived, 0) = 0'
      } ORDER BY order_index ASC`
    )
    .all(sourceId) as Array<Record<string, unknown>>;

  const runDuplicate = db.transaction(() => {
    db.prepare(`
      INSERT INTO question_banks (id, title, subject, grade_level, description, created_by, created_at, archived, archived_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL)
    `).run(
      newBankId,
      uniqueTitle,
      String(sourceBank.subject),
      String(sourceBank.grade_level),
      String(sourceBank.description || ''),
      req.user!.id,
      now
    );

    const insertQStmt = db.prepare(`
      INSERT INTO bank_questions (
        id, bank_id, order_index, type, prompt, image_url, topic, difficulty, points,
        options_json, statements_json, matching_pairs_json, correct_answer_json, rubric,
        archived
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    sourceQuestions.forEach((q, idx) => {
      const qId = `bq-${crypto.randomUUID().slice(0, 8)}`;
      insertQStmt.run(
        qId,
        newBankId,
        idx + 1,
        String(q.type),
        String(q.prompt),
        q.image_url ? String(q.image_url) : null,
        String(q.topic || 'Umum'),
        String(q.difficulty || 'sedang'),
        Number(q.points || 10),
        q.options_json ? String(q.options_json) : null,
        q.statements_json ? String(q.statements_json) : null,
        q.matching_pairs_json ? String(q.matching_pairs_json) : null,
        q.correct_answer_json ? String(q.correct_answer_json) : null,
        String(q.rubric || ''),
        Number(q.archived || 0)
      );
    });
  });

  runDuplicate();

  const createdBank = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(newBankId) as Record<
    string,
    unknown
  >;

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'exam',
    action: 'Menduplikasi Paket Bank Soal',
    targetLabel: uniqueTitle,
    details: { sourceBankId: sourceId, copiedQuestions: sourceQuestions.length },
  });

  res.status(201).json({
    bank: mapQuestionBankRow(createdBank, sourceQuestions.length),
    copiedQuestionsCount: sourceQuestions.length,
  });
});

app.delete('/api/question-banks/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const existing = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Paket bank soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, existing)) {
    res.status(403).json({
      error: 'Bank soal milik Admin atau guru lain tidak dapat dihapus oleh Anda.',
    });
    return;
  }
  db.prepare('DELETE FROM question_banks WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

app.get('/api/question-banks/:id/questions', requireAuth(['admin', 'teacher']), (req, res) => {
  const bankId = req.params.id;
  const rows = db
    .prepare('SELECT * FROM bank_questions WHERE bank_id = ? ORDER BY order_index ASC')
    .all(bankId) as Array<Record<string, unknown>>;
  res.json({ questions: rows.map((r) => mapQuestionRow(r, true)) });
});

app.post('/api/question-banks/:id/questions', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const bankId = req.params.id;
  const bankExists = db.prepare('SELECT id, created_by FROM question_banks WHERE id = ?').get(bankId) as
    | Record<string, unknown>
    | undefined;
  if (!bankExists) {
    res.status(404).json({ error: 'Paket bank soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, bankExists)) {
    res.status(403).json({
      error: 'Anda tidak dapat menambah soal ke bank soal milik Admin atau guru lain.',
    });
    return;
  }

  const {
    type,
    prompt,
    imageUrl,
    topic,
    difficulty,
    points,
    options,
    statements,
    matchingPairs,
    correctAnswer,
    rubric,
  } = req.body as Record<string, unknown>;

  if (!prompt || !type) {
    res.status(400).json({ error: 'Tipe soal dan naskah pertanyaan wajib diisi.' });
    return;
  }

  const safeImageUrl = sanitizeQuestionImageUrl(imageUrl);
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(order_index), 0) as m FROM bank_questions WHERE bank_id = ?')
    .get(bankId) as { m: number };

  const id = `bq-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO bank_questions (
      id, bank_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    id,
    bankId,
    maxOrderRow.m + 1,
    String(type),
    String(prompt).trim(),
    safeImageUrl,
    String(topic || 'Umum').trim(),
    String(difficulty || 'sedang'),
    Math.max(1, Number(points) || 10),
    options ? JSON.stringify(options) : null,
    statements ? JSON.stringify(statements) : null,
    matchingPairs ? JSON.stringify(matchingPairs) : null,
    JSON.stringify(correctAnswer ?? ''),
    String(rubric || '')
  );

  const created = db.prepare('SELECT * FROM bank_questions WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.status(201).json({ question: mapQuestionRow(created, true) });
});

app.post(
  '/api/question-banks/:id/questions/import',
  requireAuth(['admin', 'teacher']),
  (req: AuthRequest, res) => {
    const bankId = req.params.id;
    const bankExists = db.prepare('SELECT id, created_by FROM question_banks WHERE id = ?').get(bankId) as
      | Record<string, unknown>
      | undefined;
    if (!bankExists) {
      res.status(404).json({ error: 'Paket bank soal tidak ditemukan.' });
      return;
    }
    if (!canModifyQuestionBank(req.user!, bankExists)) {
      res.status(403).json({
        error: 'Anda tidak dapat mengimpor soal ke bank soal milik Admin atau guru lain.',
      });
      return;
    }

    const { items } = req.body as { items?: Array<Record<string, unknown>> };
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Daftar soal impor kosong atau tidak valid.' });
      return;
    }

    const maxOrderRow = db
      .prepare('SELECT COALESCE(MAX(order_index), 0) as m FROM bank_questions WHERE bank_id = ?')
      .get(bankId) as { m: number };
    let nextOrder = maxOrderRow.m + 1;

    const insertStmt = db.prepare(`
      INSERT INTO bank_questions (
        id, bank_id, order_index, type, prompt, image_url, topic, difficulty, points,
        options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `);

    const insertedIds: string[] = [];
    const tx = db.transaction(() => {
      for (const item of items.slice(0, 100)) {
        if (!item.prompt) continue;
        const id = `bq-${crypto.randomUUID().slice(0, 8)}`;
        const safeImageUrl = sanitizeQuestionImageUrl(item.imageUrl);
        insertStmt.run(
          id,
          bankId,
          nextOrder++,
          String(item.type || 'single_choice'),
          String(item.prompt).trim(),
          safeImageUrl,
          String(item.topic || 'Umum').trim(),
          String(item.difficulty || 'sedang'),
          Math.max(1, Number(item.points) || 10),
          item.options ? JSON.stringify(item.options) : null,
          item.statements ? JSON.stringify(item.statements) : null,
          item.matchingPairs ? JSON.stringify(item.matchingPairs) : null,
          JSON.stringify(item.correctAnswer ?? ''),
          String(item.rubric || '')
        );
        insertedIds.push(id);
      }
    });
    tx();

    res.status(201).json({ importedCount: insertedIds.length });
  }
);

app.put('/api/bank-questions/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const existing = db
    .prepare(
      `SELECT bq.*, qb.created_by AS bank_created_by
       FROM bank_questions bq
       JOIN question_banks qb ON qb.id = bq.bank_id
       WHERE bq.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, { created_by: existing.bank_created_by })) {
    res.status(403).json({
      error: 'Butir soal pada bank milik Admin atau guru lain tidak dapat diubah oleh Anda.',
    });
    return;
  }

  const body = req.body as Partial<{
    type: string;
    prompt: string;
    imageUrl: string | null;
    topic: string;
    difficulty: string;
    points: number;
    options: unknown;
    statements: unknown;
    matchingPairs: unknown;
    correctAnswer: unknown;
    rubric: string;
  }>;

  if (body.prompt !== undefined && !String(body.prompt).trim()) {
    res.status(400).json({ error: 'Teks pertanyaan tidak boleh kosong.' });
    return;
  }

  const nextType = body.type || String(existing.type);
  const nextPrompt = body.prompt !== undefined ? String(body.prompt).trim() : String(existing.prompt);
  const nextImageUrl =
    body.imageUrl !== undefined
      ? body.imageUrl && String(body.imageUrl).trim()
        ? String(body.imageUrl).trim()
        : null
      : existing.image_url;
  const nextTopic = body.topic !== undefined ? String(body.topic).trim() || 'Umum' : String(existing.topic || 'Umum');
  const nextDifficulty = body.difficulty || String(existing.difficulty || 'sedang');
  const nextPoints = body.points !== undefined ? Math.max(1, Number(body.points) || 10) : Number(existing.points || 10);
  const nextOptionsJson = body.options !== undefined ? (body.options ? JSON.stringify(body.options) : null) : existing.options_json;
  const nextStatementsJson = body.statements !== undefined ? (body.statements ? JSON.stringify(body.statements) : null) : existing.statements_json;
  const nextMatchingJson = body.matchingPairs !== undefined ? (body.matchingPairs ? JSON.stringify(body.matchingPairs) : null) : existing.matching_pairs_json;
  const nextCorrectJson = body.correctAnswer !== undefined ? JSON.stringify(body.correctAnswer) : existing.correct_answer_json;
  const nextRubric = body.rubric !== undefined ? String(body.rubric) : String(existing.rubric || '');

  db.prepare(`
    UPDATE bank_questions
    SET type = ?, prompt = ?, image_url = ?, topic = ?, difficulty = ?, points = ?,
        options_json = ?, statements_json = ?, matching_pairs_json = ?, correct_answer_json = ?, rubric = ?
    WHERE id = ?
  `).run(
    nextType,
    nextPrompt,
    nextImageUrl,
    nextTopic,
    nextDifficulty,
    nextPoints,
    nextOptionsJson,
    nextStatementsJson,
    nextMatchingJson,
    nextCorrectJson,
    nextRubric,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM bank_questions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
  res.json({ question: mapQuestionRow(updated, true) });
});

app.patch('/api/bank-questions/:id/archive', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const existing = db
    .prepare(
      `SELECT bq.*, qb.created_by AS bank_created_by
       FROM bank_questions bq
       JOIN question_banks qb ON qb.id = bq.bank_id
       WHERE bq.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, { created_by: existing.bank_created_by })) {
    res.status(403).json({
      error: 'Butir soal pada bank milik Admin atau guru lain tidak dapat diarsipkan oleh Anda.',
    });
    return;
  }
  const archived = Boolean((req.body as { archived?: boolean }).archived);
  db.prepare('UPDATE bank_questions SET archived = ? WHERE id = ?').run(
    archived ? 1 : 0,
    req.params.id
  );
  const updated = db.prepare('SELECT * FROM bank_questions WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>;
  res.json({ question: mapQuestionRow(updated, true) });
});

app.delete('/api/bank-questions/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const existing = db
    .prepare(
      `SELECT bq.id, qb.created_by AS bank_created_by
       FROM bank_questions bq
       JOIN question_banks qb ON qb.id = bq.bank_id
       WHERE bq.id = ?`
    )
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
    return;
  }
  if (!canModifyQuestionBank(req.user!, { created_by: existing.bank_created_by })) {
    res.status(403).json({
      error: 'Butir soal pada bank milik Admin atau guru lain tidak dapat dihapus oleh Anda.',
    });
    return;
  }
  db.prepare('DELETE FROM bank_questions WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// ========================
// Exam Schedules & Assignments
// ========================
app.get('/api/exams', requireAuth(), (req: AuthRequest, res) => {
  const rows = db
    .prepare(`
      SELECT e.*, qb.title AS source_bank_title
      FROM exams e
      LEFT JOIN question_banks qb ON qb.id = e.source_bank_id
      ORDER BY e.scheduled_at DESC
    `)
    .all() as Array<Record<string, unknown>>;
  const countStmt = db.prepare(
    'SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0'
  );
  let exams = rows.map((row) => {
    const countRow = countStmt.get(String(row.id)) as { c: number };
    return mapExamRow(row, countRow.c);
  });

  // Strict server-side class, grade, and archive isolation for students
  if (req.user!.role === 'student') {
    const assignedRows = db
      .prepare(`
        SELECT exam_id FROM exam_sessions
        WHERE student_id = ?
          AND attempt_type IN ('susulan', 'remedial')
          AND status IN ('ready', 'in_progress', 'locked')
      `)
      .all(req.user!.id) as Array<{ exam_id: string }>;
    const assignedIds = new Set(assignedRows.map((r) => String(r.exam_id)));

    exams = exams.filter(
      (ex) =>
        !ex.archived &&
        (assignedIds.has(ex.id) ||
          isStudentEligibleForExam(req.user!.className, ex.gradeLevel, ex.targetClasses))
    );
  } else if (req.user!.role === 'teacher') {
    exams = exams.filter((ex) => teacherCanAccessSubject(req.user!, ex.subject, ex.createdBy));
  }

  res.json({ exams });
});

app.post('/api/exams', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const {
    title,
    subject,
    gradeLevel,
    durationMinutes,
    kkm,
    maxViolations,
    shuffleQuestions,
    shuffleOptions,
    proctoringEnabled,
    aiProctoringEnabled,
    requireToken,
    showScoreToStudent,
    allowStudentReview,
    showCorrectAnswers,
    requireFullscreen,
    showLeaderboard,
    scheduledAt,
    status,
    batchId,
    sessionSlot,
    roomAssignment,
    targetClasses,
    sourceBankId,
  } = req.body as Record<string, unknown>;

  const cleanSourceBankId = String(sourceBankId || '').trim();
  const bankRow = cleanSourceBankId
    ? (db.prepare('SELECT * FROM question_banks WHERE id = ?').get(cleanSourceBankId) as
        | Record<string, unknown>
        | undefined)
    : undefined;

  if (cleanSourceBankId && !bankRow) {
    res.status(404).json({ error: 'Paket bank soal yang dipilih tidak ditemukan.' });
    return;
  }

  if (req.user!.role === 'teacher') {
    if (!getTeacherPerms(req.user!).canManageExams) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengelola jadwal ujian.' });
      return;
    }
    if (!bankRow) {
      res.status(400).json({ error: 'Guru wajib memilih paket bank soal milik sendiri.' });
      return;
    }
    if (String(bankRow.created_by || '') !== req.user!.id) {
      res.status(403).json({
        error:
          'Guru hanya dapat menjadwalkan ujian menggunakan bank soal buatan sendiri atau hasil duplikasi milik sendiri.',
      });
      return;
    }
  }

  const finalTitle = String(title || bankRow?.title || '').trim();
  const finalSubject = String(subject || bankRow?.subject || '').trim();
  const finalGrade = String(gradeLevel || bankRow?.grade_level || 'Kelas IX');

  if (!finalTitle || !finalSubject) {
    res.status(400).json({ error: 'Pilih paket bank soal atau isi judul dan mata pelajaran ujian.' });
    return;
  }

  const id = `exam-${crypto.randomUUID().slice(0, 8)}`;
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  const parsedDate =
    typeof scheduledAt === 'string' && scheduledAt.trim() && !Number.isNaN(Date.parse(scheduledAt))
      ? new Date(scheduledAt).toISOString()
      : new Date().toISOString();
  const validStatus =
    status === 'draft' || status === 'closed' || status === 'active' ? status : 'active';
  const cameraOn = proctoringEnabled === true ? 1 : 0;
  const aiOn = cameraOn === 0 ? 0 : aiProctoringEnabled === true ? 1 : 0;
  const tokenReq = requireToken === true ? 1 : 0;
  const scoreShown = showScoreToStudent === false ? 0 : 1;
  const reviewAllowed = allowStudentReview === true ? 1 : 0;
  const correctShown = reviewAllowed === 1 && showCorrectAnswers === true ? 1 : 0;
  const fullscreenRequired = requireFullscreen === true ? 1 : 0;
  const leaderboardShown = showLeaderboard === true ? 1 : 0;
  const shuffleOpts = shuffleOptions === true ? 1 : 0;

  let clonedCount = 0;
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO exams (
        id, title, subject, grade_level, duration_minutes, kkm, token, status, max_violations,
        shuffle_questions, shuffle_options, proctoring_enabled, ai_proctoring_enabled, require_token,
        show_score_to_student, allow_student_review, show_correct_answers, require_fullscreen, show_leaderboard, archived,
        scheduled_at, created_by, batch_id, session_slot, room_assignment, target_classes, source_bank_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      finalTitle,
      finalSubject,
      finalGrade,
      Math.max(10, Math.min(240, Number(durationMinutes) || 60)),
      Math.max(50, Math.min(100, Number(kkm) || 75)),
      token,
      validStatus,
      Math.max(1, Math.min(10, Number(maxViolations) || 3)),
      shuffleQuestions ? 1 : 0,
      shuffleOpts,
      cameraOn,
      aiOn,
      tokenReq,
      scoreShown,
      reviewAllowed,
      correctShown,
      fullscreenRequired,
      leaderboardShown,
      parsedDate,
      req.user!.id,
      String(batchId || ''),
      String(sessionSlot || 'Sesi 1'),
      String(roomAssignment || 'Lab Komputer 01-04'),
      normalizeTargetClassesString(String(targetClasses || '')),
      cleanSourceBankId
    );

    if (cleanSourceBankId) {
      clonedCount = cloneBankQuestionsToExam(cleanSourceBankId, id);
    }
  });
  tx();

  const row = db
    .prepare(`
      SELECT e.*, qb.title AS source_bank_title
      FROM exams e
      LEFT JOIN question_banks qb ON qb.id = e.source_bank_id
      WHERE e.id = ?
    `)
    .get(id) as Record<string, unknown>;
  broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { examId: id });
  res.status(201).json({ exam: mapExamRow(row, clonedCount) });
});

// ========================
// Cross-Grade Simultaneous Exam Orchestration (Ujian Serentak Lintas Jenjang)
// ========================
app.get('/api/batches', requireAuth(['admin', 'teacher']), (_req, res) => {
  const batchRows = db
    .prepare('SELECT * FROM exam_batches ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;
  const examRows = db
    .prepare('SELECT * FROM exams WHERE COALESCE(archived, 0) = 0 ORDER BY grade_level ASC, title ASC')
    .all() as Array<Record<string, unknown>>;
  const qCountStmt = db.prepare(
    'SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0'
  );
  const sesStatsStmt = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as active,
      SUM(CASE WHEN status = 'locked' THEN 1 ELSE 0 END) as locked,
      SUM(CASE WHEN status IN ('submitted', 'graded') THEN 1 ELSE 0 END) as completed,
      COALESCE(AVG(integrity_score), 100) as avg_integrity
    FROM exam_sessions
    WHERE exam_id = ?
  `);

  const batches = batchRows.map((b) => {
    const bid = String(b.id);
    const linked = examRows
      .filter((e) => String(e.batch_id || '') === bid)
      .map((e) => {
        const eid = String(e.id);
        const qc = (qCountStmt.get(eid) as { c: number }).c;
        const st = sesStatsStmt.get(eid) as Record<string, number | null>;
        return {
          ...mapExamRow(e, qc),
          totalSessions: Number(st.total || 0),
          activeSessions: Number(st.active || 0),
          lockedSessions: Number(st.locked || 0),
          completedSessions: Number(st.completed || 0),
          avgIntegrity: Math.round(Number(st.avg_integrity ?? 100)),
        };
      });

    return {
      id: bid,
      name: String(b.name),
      academicYear: String(b.academic_year),
      sessionSlot: String(b.session_slot),
      startTime: String(b.start_time),
      endTime: String(b.end_time),
      status: b.status as 'scheduled' | 'active' | 'closed',
      unifiedTokenMode: Boolean(b.unified_token_mode),
      createdAt: String(b.created_at),
      exams: linked,
    };
  });

  res.json({ batches });
});

app.post('/api/batches', requireAuth(['admin']), (req: AuthRequest, res) => {
  const {
    name,
    sessionSlot,
    scheduledDate,
    startTime,
    endTime,
    unifiedTokenMode,
    proctoringEnabled,
    aiProctoringEnabled,
    requireToken,
    showScoreToStudent,
    allowStudentReview,
    showCorrectAnswers,
    requireFullscreen,
    showLeaderboard,
    shuffleQuestions,
    shuffleOptions,
    status,
    gradeConfigs,
  } = req.body as {
    name?: string;
    sessionSlot?: string;
    scheduledDate?: string;
    startTime?: string;
    endTime?: string;
    unifiedTokenMode?: boolean;
    proctoringEnabled?: boolean;
    aiProctoringEnabled?: boolean;
    requireToken?: boolean;
    showScoreToStudent?: boolean;
    allowStudentReview?: boolean;
    showCorrectAnswers?: boolean;
    requireFullscreen?: boolean;
    showLeaderboard?: boolean;
    shuffleQuestions?: boolean;
    shuffleOptions?: boolean;
    status?: 'active' | 'draft';
    gradeConfigs?: Array<{
      gradeLevel: string;
      subject?: string;
      title?: string;
      targetClasses?: string;
      durationMinutes?: number;
      kkm?: number;
      roomAssignment?: string;
      sourceBankId?: string;
    }>;
  };

  if (!name || !name.trim()) {
    res.status(400).json({ error: 'Nama paket ujian serentak wajib diisi.' });
    return;
  }

  const configs = Array.isArray(gradeConfigs)
    ? gradeConfigs.filter((c) => Boolean(c.sourceBankId?.trim() || c.subject?.trim()))
    : [];
  if (configs.length === 0) {
    res.status(400).json({
      error: 'Pilih minimal satu jenjang kelas (VII, VIII, atau IX) beserta paket soalnya.',
    });
    return;
  }

  const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const slot = String(sessionSlot || 'Sesi 1');
  const cleanStart = String(startTime || '07:30');
  const cleanEnd = String(endTime || '09:00');
  const batchStatus = status === 'draft' ? 'scheduled' : 'active';
  const examStatus = status === 'draft' ? 'draft' : 'active';
  const useCamera = proctoringEnabled === true ? 1 : 0;
  const useAiProctoring = useCamera === 1 && aiProctoringEnabled === true ? 1 : 0;
  const needToken = requireToken === true ? 1 : 0;
  const showScore = showScoreToStudent === false ? 0 : 1;
  const allowReview = allowStudentReview === true ? 1 : 0;
  const showCorrect = allowReview === 1 && showCorrectAnswers === true ? 1 : 0;
  const needFullscreen = requireFullscreen === true ? 1 : 0;
  const showLeader = showLeaderboard === true ? 1 : 0;
  const needShuffleQ = shuffleQuestions === true ? 1 : 0;
  const needShuffleOpts = shuffleOptions === true ? 1 : 0;

  let scheduledAtIso = now;
  if (scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) {
    const parsed = new Date(`${scheduledDate}T${cleanStart}:00`);
    if (!Number.isNaN(parsed.getTime())) {
      scheduledAtIso = parsed.toISOString();
    }
  }

  const sharedToken = crypto.randomBytes(3).toString('hex').toUpperCase();

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO exam_batches (id, name, academic_year, session_slot, start_time, end_time, status, unified_token_mode, created_at)
      VALUES (?, ?, '2026/2027', ?, ?, ?, ?, ?, ?)
    `).run(
      batchId,
      name.trim(),
      slot,
      cleanStart,
      cleanEnd,
      batchStatus,
      unifiedTokenMode ? 1 : 0,
      now
    );

    const insertExam = db.prepare(`
      INSERT INTO exams (
        id, title, subject, grade_level, target_classes, duration_minutes, kkm, token, status, max_violations,
        shuffle_questions, shuffle_options, proctoring_enabled, ai_proctoring_enabled, require_token,
        show_score_to_student, allow_student_review, show_correct_answers, require_fullscreen, show_leaderboard,
        scheduled_at, created_by, batch_id, session_slot, room_assignment, source_bank_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const findBank = db.prepare('SELECT * FROM question_banks WHERE id = ?');

    for (const cfg of configs) {
      const eid = `exam-${crypto.randomUUID().slice(0, 8)}`;
      const examToken = unifiedTokenMode
        ? sharedToken
        : crypto.randomBytes(3).toString('hex').toUpperCase();
      const bankId = String(cfg.sourceBankId || '').trim();
      const bankRow = bankId ? (findBank.get(bankId) as Record<string, unknown> | undefined) : undefined;
      const subjectLabel = String(cfg.subject || bankRow?.subject || 'Mapel Umum').trim();
      const examTitle = (cfg.title || `${name.trim()} — ${subjectLabel}`).trim();

      insertExam.run(
        eid,
        examTitle,
        subjectLabel,
        cfg.gradeLevel,
        normalizeTargetClassesString(String(cfg.targetClasses || '')),
        Math.max(15, Math.min(180, Number(cfg.durationMinutes) || 60)),
        Math.max(50, Math.min(100, Number(cfg.kkm) || 75)),
        examToken,
        examStatus,
        needShuffleQ,
        needShuffleOpts,
        useCamera,
        useAiProctoring,
        needToken,
        showScore,
        allowReview,
        showCorrect,
        needFullscreen,
        showLeader,
        scheduledAtIso,
        req.user!.id,
        batchId,
        slot,
        String(cfg.roomAssignment || 'Lab Komputer Terjadwal'),
        bankRow ? bankId : ''
      );

      if (bankRow) {
        cloneBankQuestionsToExam(bankId, eid);
      }
    }
  });

  tx();
  broadcastToRoles(['admin', 'teacher'], 'batch:updated', { batchId });
  res.status(201).json({ batchId });
});

app.post('/api/batches/:id/bulk-action', requireAuth(['admin']), (req: AuthRequest, res) => {
  const batchId = req.params.id;
  const batchRow = db.prepare('SELECT * FROM exam_batches WHERE id = ?').get(batchId) as
    | Record<string, unknown>
    | undefined;
  if (!batchRow) {
    res.status(404).json({ error: 'Gelombang ujian serentak tidak ditemukan.' });
    return;
  }

  const { action, message, unifiedToken } = req.body as {
    action: 'activate_all' | 'close_all' | 'rotate_all_tokens' | 'broadcast_announcement';
    message?: string;
    unifiedToken?: boolean;
  };

  const linkedExams = db
    .prepare('SELECT id, title, grade_level FROM exams WHERE batch_id = ?')
    .all(batchId) as Array<{ id: string; title: string; grade_level: string }>;

  if (action === 'activate_all') {
    db.prepare("UPDATE exam_batches SET status = 'active' WHERE id = ?").run(batchId);
    db.prepare("UPDATE exams SET status = 'active' WHERE batch_id = ?").run(batchId);
    broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { batchId, status: 'active' });
    res.json({ ok: true, affectedExams: linkedExams.length });
    return;
  }

  if (action === 'close_all') {
    db.prepare("UPDATE exam_batches SET status = 'closed' WHERE id = ?").run(batchId);
    db.prepare("UPDATE exams SET status = 'closed' WHERE batch_id = ?").run(batchId);
    broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { batchId, status: 'closed' });
    res.json({ ok: true, affectedExams: linkedExams.length });
    return;
  }

  if (action === 'rotate_all_tokens') {
    const shared = crypto.randomBytes(3).toString('hex').toUpperCase();
    const useUnified = unifiedToken ?? Boolean(batchRow.unified_token_mode);
    const updatedTokens: Array<{ examId: string; gradeLevel: string; token: string }> = [];
    const stmt = db.prepare('UPDATE exams SET token = ? WHERE id = ?');
    for (const ex of linkedExams) {
      const nextToken = useUnified ? shared : crypto.randomBytes(3).toString('hex').toUpperCase();
      stmt.run(nextToken, ex.id);
      updatedTokens.push({ examId: ex.id, gradeLevel: ex.grade_level, token: nextToken });
    }
    db.prepare('UPDATE exam_batches SET unified_token_mode = ? WHERE id = ?').run(
      useUnified ? 1 : 0,
      batchId
    );
    broadcastToRoles(['admin', 'teacher'], 'exam:token_rotated', { batchId, updatedTokens });
    res.json({ ok: true, updatedTokens });
    return;
  }

  if (action === 'broadcast_announcement') {
    const text = (message || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Isi pengumuman serentak wajib diisi.' });
      return;
    }

    const students = db.prepare("SELECT id FROM users WHERE role = 'student'").all() as Array<{
      id: string;
    }>;
    for (const stu of students) {
      createNotification(
        stu.id,
        `Pengumuman Serentak — ${String(batchRow.name)}`,
        text,
        'proctor_alert',
        { batchId, from: req.user!.name }
      );
    }
    broadcastToRoles(['student'], 'proctor:command', {
      sessionId: 'ALL',
      command: 'warn',
      message: `[Pengumuman Serentak Lintas Jenjang] ${text}`,
    });
    res.json({ ok: true, notifiedStudents: students.length });
    return;
  }

  res.status(400).json({ error: 'Aksi serentak tidak dikenal.' });
});

app.patch('/api/exams/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const examId = req.params.id;
  const existing = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'teacher') {
    if (!getTeacherPerms(req.user!).canManageExams) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah jadwal ujian.' });
      return;
    }
    if (String(existing.created_by || '') !== req.user!.id) {
      res.status(403).json({ error: 'Guru hanya dapat mengubah jadwal ujian yang dibuatnya sendiri.' });
      return;
    }
  }

  const {
    rotateToken,
    status,
    kkm,
    durationMinutes,
    maxViolations,
    title,
    subject,
    gradeLevel,
    scheduledAt,
    sessionSlot,
    roomAssignment,
    targetClasses,
    shuffleQuestions,
    shuffleOptions,
    proctoringEnabled,
    aiProctoringEnabled,
    requireToken,
    showScoreToStudent,
    allowStudentReview,
    showCorrectAnswers,
    requireFullscreen,
    showLeaderboard,
    archived,
    sourceBankId,
  } = req.body as Record<string, unknown>;

  const newToken = rotateToken
    ? crypto.randomBytes(3).toString('hex').toUpperCase()
    : String(existing.token);

  const nextScheduledAt =
    typeof scheduledAt === 'string' && scheduledAt.trim() && !Number.isNaN(Date.parse(scheduledAt))
      ? new Date(scheduledAt).toISOString()
      : String(existing.scheduled_at);

  const nextProctoring =
    proctoringEnabled !== undefined
      ? proctoringEnabled
        ? 1
        : 0
      : Number(existing.proctoring_enabled);
  const nextAiProctoring =
    nextProctoring === 0
      ? 0
      : aiProctoringEnabled !== undefined
        ? aiProctoringEnabled
          ? 1
          : 0
        : existing.ai_proctoring_enabled === undefined
          ? 1
          : Number(existing.ai_proctoring_enabled);
  const nextRequireToken =
    requireToken !== undefined
      ? requireToken
        ? 1
        : 0
      : existing.require_token === undefined
        ? 0
        : Number(existing.require_token);
  const nextShowScore =
    showScoreToStudent !== undefined
      ? showScoreToStudent
        ? 1
        : 0
      : existing.show_score_to_student === undefined
        ? 1
        : Number(existing.show_score_to_student);
  const nextAllowReview =
    allowStudentReview !== undefined
      ? allowStudentReview
        ? 1
        : 0
      : Number(existing.allow_student_review || 0);
  const nextShowCorrect =
    showCorrectAnswers !== undefined
      ? showCorrectAnswers
        ? 1
        : 0
      : Number(existing.show_correct_answers || 0);
  const nextRequireFullscreen =
    requireFullscreen !== undefined
      ? requireFullscreen
        ? 1
        : 0
      : Number(existing.require_fullscreen || 0);
  if (showLeaderboard !== undefined && req.user!.role !== 'admin') {
    res.status(403).json({
      error: 'Hanya admin yang dapat mengaktifkan atau menonaktifkan papan peringkat ujian.',
    });
    return;
  }
  const nextShowLeaderboard =
    showLeaderboard !== undefined
      ? showLeaderboard
        ? 1
        : 0
      : Number(existing.show_leaderboard || 0);
  const nextArchived =
    archived !== undefined ? (archived ? 1 : 0) : Number(existing.archived || 0);
  const nextArchivedAt =
    archived !== undefined
      ? archived
        ? new Date().toISOString()
        : null
      : existing.archived_at
        ? String(existing.archived_at)
        : null;
  const nextStatus =
    nextArchived === 1 ? 'closed' : status ? String(status) : String(existing.status);

  const nextSourceBankId =
    sourceBankId !== undefined ? String(sourceBankId || '').trim() : String(existing.source_bank_id || '');
  const shouldSyncBank =
    sourceBankId !== undefined &&
    nextSourceBankId !== '' &&
    nextSourceBankId !== String(existing.source_bank_id || '');

  if (shouldSyncBank) {
    const bankExists = db
      .prepare('SELECT id, created_by FROM question_banks WHERE id = ?')
      .get(nextSourceBankId) as { id: string; created_by?: string } | undefined;
    if (!bankExists) {
      res.status(404).json({ error: 'Paket bank soal tidak ditemukan.' });
      return;
    }
    if (req.user!.role === 'teacher' && String(bankExists.created_by || '') !== req.user!.id) {
      res.status(403).json({
        error:
          'Guru hanya dapat menggunakan paket bank soal buatan sendiri atau hasil duplikasi milik sendiri.',
      });
      return;
    }
    const subCnt = (
      db.prepare('SELECT COUNT(*) as c FROM submissions WHERE exam_id = ?').get(examId) as {
        c: number;
      }
    ).c;
    if (subCnt > 0) {
      res.status(400).json({
        error: 'Paket soal tidak dapat diganti karena sudah ada siswa yang mengumpulkan ujian ini.',
      });
      return;
    }
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE exams
      SET token = ?, status = ?, kkm = ?, duration_minutes = ?, max_violations = ?,
          title = ?, subject = ?, grade_level = ?, scheduled_at = ?, session_slot = ?,
          room_assignment = ?, target_classes = ?, shuffle_questions = ?, shuffle_options = ?, proctoring_enabled = ?,
          ai_proctoring_enabled = ?, require_token = ?, show_score_to_student = ?,
          allow_student_review = ?, show_correct_answers = ?, require_fullscreen = ?, show_leaderboard = ?, archived = ?, archived_at = ?, source_bank_id = ?
      WHERE id = ?
    `).run(
      newToken,
      nextStatus,
      kkm !== undefined ? Math.max(50, Math.min(100, Number(kkm))) : Number(existing.kkm),
      durationMinutes !== undefined
        ? Math.max(10, Math.min(240, Number(durationMinutes)))
        : Number(existing.duration_minutes),
      maxViolations !== undefined
        ? Math.max(1, Math.min(10, Number(maxViolations)))
        : Number(existing.max_violations),
      title !== undefined ? String(title).trim() : String(existing.title),
      subject !== undefined ? String(subject).trim() : String(existing.subject),
      gradeLevel !== undefined ? String(gradeLevel).trim() : String(existing.grade_level),
      nextScheduledAt,
      sessionSlot !== undefined ? String(sessionSlot).trim() : String(existing.session_slot || 'Sesi 1'),
      roomAssignment !== undefined
        ? String(roomAssignment).trim()
        : String(existing.room_assignment || ''),
      targetClasses !== undefined
        ? normalizeTargetClassesString(String(targetClasses))
        : String(existing.target_classes || ''),
      shuffleQuestions !== undefined ? (shuffleQuestions ? 1 : 0) : Number(existing.shuffle_questions),
      shuffleOptions !== undefined ? (shuffleOptions ? 1 : 0) : Number(existing.shuffle_options || 0),
      nextProctoring,
      nextAiProctoring,
      nextRequireToken,
      nextShowScore,
      nextAllowReview,
      nextShowCorrect,
      nextRequireFullscreen,
      nextShowLeaderboard,
      nextArchived,
      nextArchivedAt,
      nextSourceBankId,
      examId
    );

    if (shouldSyncBank) {
      db.prepare('DELETE FROM questions WHERE exam_id = ?').run(examId);
      cloneBankQuestionsToExam(nextSourceBankId, examId);
    }
  });
  tx();

  const updated = db
    .prepare(`
      SELECT e.*, qb.title AS source_bank_title
      FROM exams e
      LEFT JOIN question_banks qb ON qb.id = e.source_bank_id
      WHERE e.id = ?
    `)
    .get(examId) as Record<string, unknown>;
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0')
    .get(examId) as { c: number };
  const exam = mapExamRow(updated, countRow.c);

  if (rotateToken) {
    broadcastToRoles(['admin', 'teacher'], 'exam:token_rotated', { examId, token: newToken });
  } else {
    broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { examId });
  }

  res.json({ exam });
});

app.get('/api/exams/:examId/leaderboard', requireAuth(['admin', 'teacher', 'student']), (req: AuthRequest, res) => {
  const examId = req.params.examId;
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  const showLeaderboard = Boolean(examRow.show_leaderboard);
  if (req.user!.role === 'student' && !showLeaderboard) {
    res.status(403).json({ error: 'Leaderboard tidak diaktifkan untuk ujian ini.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT s.student_id, s.percentage AS final_score, s.passed_kkm, s.submitted_at,
             u.name AS student_name, u.class_name AS student_class, u.room AS student_room
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      WHERE s.exam_id = ?
      ORDER BY s.percentage DESC, s.submitted_at ASC
      LIMIT 100
    `)
    .all(examId) as Array<Record<string, unknown>>;

  const entries = rows.map((r, idx) => ({
    rank: idx + 1,
    studentId: String(r.student_id),
    studentName: String(r.student_name || 'Peserta'),
    studentClass: String(r.student_class || ''),
    studentRoom: String(r.student_room || ''),
    finalScore: Number(r.final_score || 0),
    passedKkm: Boolean(r.passed_kkm),
    submittedAt: String(r.submitted_at || ''),
    isMe: String(r.student_id) === req.user!.id,
  }));

  res.json({
    examId,
    examTitle: String(examRow.title),
    examSubject: String(examRow.subject),
    gradeLevel: String(examRow.grade_level),
    showLeaderboard,
    entries,
  });
});

app.post('/api/admin/leaderboard-page', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { enabled } = req.body as { enabled?: boolean };
  const current = getSchoolBranding();
  const next: SchoolBranding = {
    ...current,
    leaderboardPageEnabled: enabled === true,
  };
  saveSchoolBranding(next);
  const resolved = getSchoolBranding();
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'branding',
    action: resolved.leaderboardPageEnabled
      ? 'Mengaktifkan Halaman Leaderboard Tryout Publik'
      : 'Menonaktifkan Halaman Leaderboard Tryout Publik',
    targetLabel: 'Halaman Leaderboard',
    details: { leaderboardPageEnabled: resolved.leaderboardPageEnabled },
  });
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', resolved);
  res.json({ branding: resolved });
});

app.get('/api/leaderboard/public', (req, res) => {
  const branding = getSchoolBranding();
  if (branding.leaderboardPageEnabled === false) {
    res.json({
      enabled: false,
      exams: [],
      selectedExamId: null,
      exam: null,
      entries: [],
    });
    return;
  }

  const publicExams = db
    .prepare(`
      SELECT id, title, subject, grade_level, kkm, scheduled_at, status
      FROM exams
      WHERE archived = 0 AND show_leaderboard = 1
      ORDER BY scheduled_at DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const requestedId = String(req.query.examId || '').trim();
  const selectedRow =
    (requestedId ? publicExams.find((e) => String(e.id) === requestedId) : undefined) ||
    publicExams[0];

  if (!selectedRow) {
    res.json({
      enabled: true,
      exams: [],
      selectedExamId: null,
      exam: null,
      entries: [],
    });
    return;
  }

  const examId = String(selectedRow.id);
  const rows = db
    .prepare(`
      SELECT s.student_id, s.percentage AS final_score, s.passed_kkm, s.submitted_at,
             u.name AS student_name, u.class_name AS student_class, u.room AS student_room
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      WHERE s.exam_id = ?
      ORDER BY s.percentage DESC, s.submitted_at ASC
      LIMIT 100
    `)
    .all(examId) as Array<Record<string, unknown>>;

  res.json({
    enabled: true,
    exams: publicExams.map((e) => ({
      id: String(e.id),
      title: String(e.title),
      subject: String(e.subject),
      gradeLevel: String(e.grade_level),
      kkm: Number(e.kkm || 75),
      status: String(e.status || 'active'),
    })),
    selectedExamId: examId,
    exam: {
      id: examId,
      title: String(selectedRow.title),
      subject: String(selectedRow.subject),
      gradeLevel: String(selectedRow.grade_level),
      kkm: Number(selectedRow.kkm || 75),
    },
    entries: rows.map((r, idx) => ({
      rank: idx + 1,
      studentId: String(r.student_id),
      studentName: String(r.student_name || 'Peserta'),
      studentClass: String(r.student_class || ''),
      studentRoom: String(r.student_room || ''),
      finalScore: Number(r.final_score || 0),
      passedKkm: Boolean(r.passed_kkm),
      submittedAt: String(r.submitted_at || ''),
    })),
  });
});

app.patch('/api/exams/:id/archive', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const examId = req.params.id;
  const existing = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  if (req.user!.role === 'teacher') {
    if (!getTeacherPerms(req.user!).canManageExams || String(existing.created_by || '') !== req.user!.id) {
      res.status(403).json({ error: 'Guru hanya dapat mengarsipkan jadwal ujian yang dibuatnya sendiri.' });
      return;
    }
  }

  const archived = Boolean((req.body as { archived?: boolean }).archived);
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE exams
    SET archived = ?, archived_at = ?, status = CASE WHEN ? = 1 THEN 'closed' ELSE status END
    WHERE id = ?
  `).run(archived ? 1 : 0, archived ? now : null, archived ? 1 : 0, examId);

  const updated = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<
    string,
    unknown
  >;
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0')
    .get(examId) as { c: number };
  broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { examId, archived });
  res.json({ exam: mapExamRow(updated, countRow.c) });
});

app.delete('/api/exams/:id', requireAuth(['admin']), (req, res) => {
  const result = db.prepare('DELETE FROM exams WHERE id = ?').run(req.params.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Jadwal ujian tidak ditemukan.' });
    return;
  }
  broadcastToRoles(['admin', 'teacher', 'student'], 'batch:updated', { deletedExamId: req.params.id });
  res.json({ deleted: true });
});

app.post('/api/users/students/assign-rooms', requireAuth(['admin']), (req, res) => {
  const { assignments } = req.body as {
    assignments?: Array<{ studentId: string; room: string }>;
  };
  if (!Array.isArray(assignments) || assignments.length === 0) {
    res.status(400).json({ error: 'Daftar pembagian ruang siswa tidak boleh kosong.' });
    return;
  }
  const updateStmt = db.prepare("UPDATE users SET room = ? WHERE id = ? AND role = 'student'");
  let updatedCount = 0;
  const tx = db.transaction(() => {
    for (const item of assignments.slice(0, 1000)) {
      const sid = String(item.studentId || '').trim();
      const roomName = String(item.room || '').trim().slice(0, 80);
      if (!sid || !roomName) continue;
      const r = updateStmt.run(roomName, sid);
      if (r.changes > 0) updatedCount++;
    }
  });
  tx();
  res.json({ updatedCount });
});

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const hash = crypto.createHash('sha256').update(`${seedStr}:${i}`).digest();
    const j = hash.readUInt32BE(0) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function shuffleQuestionsForStudent(
  questions: Question[],
  studentId: string,
  examId: string,
  shuffleQuestionsEnabled: boolean,
  shuffleOptionsEnabled: boolean
): Question[] {
  const result = shuffleQuestionsEnabled
    ? deterministicShuffle(questions, `${studentId}:${examId}`)
    : questions;
  if (!shuffleOptionsEnabled) return result;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  return result.map((q) => {
    const next: Question = { ...q };
    if (next.options && next.options.length > 1) {
      next.options = deterministicShuffle(next.options, `${studentId}:${examId}:${q.id}`).map(
        (opt, idx) => ({
          ...opt,
          label: letters[idx] || opt.label,
        })
      );
    }
    if (next.statements && next.statements.length > 1) {
      next.statements = deterministicShuffle(next.statements, `${studentId}:${examId}:${q.id}:stmt`);
    }
    if (next.matchingRightChoices && next.matchingRightChoices.length > 1) {
      next.matchingRightChoices = deterministicShuffle(
        next.matchingRightChoices,
        `${studentId}:${examId}:${q.id}:match`
      );
    }
    return next;
  });
}

app.get('/api/exams/:id/questions', requireAuth(), (req: AuthRequest, res) => {
  const examId = req.params.id;
  let shuffleQEnabled = false;
  let shuffleOptsEnabled = false;
  if (req.user!.role === 'student') {
    const examRow = db
      .prepare('SELECT grade_level, target_classes, archived, shuffle_questions, shuffle_options FROM exams WHERE id = ?')
      .get(examId) as { grade_level: string; target_classes?: string; archived?: number; shuffle_questions?: number; shuffle_options?: number } | undefined;
    if (!examRow) {
      res.status(404).json({ error: 'Ujian tidak ditemukan.' });
      return;
    }
    if (Number(examRow.archived || 0) === 1) {
      res.status(403).json({ error: 'Paket ujian ini telah diarsipkan dan tidak aktif.' });
      return;
    }
    if (!isStudentEligibleForExam(req.user!.className, examRow.grade_level, examRow.target_classes)) {
      res.status(403).json({
        error: `Akses ditolak. Ujian ini tidak dijadwalkan untuk kelas Anda (${req.user!.className}).`,
      });
      return;
    }
    shuffleQEnabled = Boolean(examRow.shuffle_questions);
    shuffleOptsEnabled = Boolean(examRow.shuffle_options);
  }

  const includeKey = req.user!.role === 'admin' || req.user!.role === 'teacher';
  const rows = db
    .prepare(
      includeKey
        ? 'SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC'
        : 'SELECT * FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0 ORDER BY order_index ASC'
    )
    .all(examId) as Array<Record<string, unknown>>;

  let mapped = rows.map((r) => mapQuestionRow(r, includeKey));
  if (req.user!.role === 'student' && (shuffleQEnabled || shuffleOptsEnabled)) {
    mapped = shuffleQuestionsForStudent(mapped, req.user!.id, examId, shuffleQEnabled, shuffleOptsEnabled);
  }

  res.json({ questions: mapped });
});

app.post('/api/exams/:id/questions', requireAuth(['admin', 'teacher']), (req, res) => {
  const examId = req.params.id;
  const examExists = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
  if (!examExists) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const { type, prompt, imageUrl, topic, difficulty, points, options, statements, matchingPairs, correctAnswer, rubric } =
    req.body as Record<string, unknown>;

  if (!prompt || !type) {
    res.status(400).json({ error: 'Tipe soal dan naskah pertanyaan wajib diisi.' });
    return;
  }

  const safeImageUrl = sanitizeQuestionImageUrl(imageUrl);

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(order_index), 0) as m FROM questions WHERE exam_id = ?')
    .get(examId) as { m: number };

  const id = `q-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `).run(
    id,
    examId,
    maxOrderRow.m + 1,
    String(type),
    String(prompt).trim(),
    safeImageUrl,
    String(topic || 'Umum').trim(),
    String(difficulty || 'sedang'),
    Math.max(1, Number(points) || 10),
    options ? JSON.stringify(options) : null,
    statements ? JSON.stringify(statements) : null,
    matchingPairs ? JSON.stringify(matchingPairs) : null,
    JSON.stringify(correctAnswer ?? ''),
    String(rubric || '')
  );

  const created = db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.status(201).json({ question: mapQuestionRow(created, true) });
});

app.post('/api/exams/:id/questions/import', requireAuth(['admin', 'teacher']), (req, res) => {
  const examId = req.params.id;
  const examExists = db.prepare('SELECT id FROM exams WHERE id = ?').get(examId);
  if (!examExists) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const { items } = req.body as { items?: Array<Record<string, unknown>> };
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Daftar soal impor kosong atau tidak valid.' });
    return;
  }

  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(order_index), 0) as m FROM questions WHERE exam_id = ?')
    .get(examId) as { m: number };
  let nextOrder = maxOrderRow.m + 1;

  const insertStmt = db.prepare(`
    INSERT INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);

  const insertedIds: string[] = [];
  const tx = db.transaction(() => {
    for (const item of items.slice(0, 50)) {
      if (!item.prompt) continue;
      const id = `q-${crypto.randomUUID().slice(0, 8)}`;
      const safeImageUrl = sanitizeQuestionImageUrl(item.imageUrl);
      insertStmt.run(
        id,
        examId,
        nextOrder++,
        String(item.type || 'single_choice'),
        String(item.prompt).trim(),
        safeImageUrl,
        String(item.topic || 'Umum').trim(),
        String(item.difficulty || 'sedang'),
        Math.max(1, Number(item.points) || 10),
        item.options ? JSON.stringify(item.options) : null,
        item.statements ? JSON.stringify(item.statements) : null,
        item.matchingPairs ? JSON.stringify(item.matchingPairs) : null,
        JSON.stringify(item.correctAnswer ?? ''),
        String(item.rubric || '')
      );
      insertedIds.push(id);
    }
  });
  tx();

  res.status(201).json({ importedCount: insertedIds.length });
});

app.patch('/api/questions/:id/archive', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const questionId = req.params.id;
  const existing = db
    .prepare(
      `SELECT q.id, e.created_by AS exam_created_by
       FROM questions q
       LEFT JOIN exams e ON e.id = q.exam_id
       WHERE q.id = ?`
    )
    .get(questionId) as { id: string; exam_created_by?: string | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
    return;
  }
  if (req.user!.role !== 'admin' && String(existing.exam_created_by || '') !== req.user!.id) {
    res.status(403).json({
      error: 'Hanya pembuat soal/ujian atau admin yang dapat mengarsipkan atau memulihkan soal ini.',
    });
    return;
  }
  const archived = Boolean((req.body as { archived?: boolean }).archived);
  db.prepare('UPDATE questions SET archived = ? WHERE id = ?').run(archived ? 1 : 0, questionId);
  const updated = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId) as Record<
    string,
    unknown
  >;
  res.json({ question: mapQuestionRow(updated, true) });
});

app.delete('/api/questions/:id', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const questionId = req.params.id;
  const existing = db
    .prepare(
      `SELECT q.id, e.created_by AS exam_created_by
       FROM questions q
       LEFT JOIN exams e ON e.id = q.exam_id
       WHERE q.id = ?`
    )
    .get(questionId) as { id: string; exam_created_by?: string | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Butir soal tidak ditemukan.' });
    return;
  }
  if (req.user!.role !== 'admin' && String(existing.exam_created_by || '') !== req.user!.id) {
    res.status(403).json({
      error: 'Hanya pembuat soal/ujian atau admin yang dapat menghapus soal ini.',
    });
    return;
  }
  db.prepare('DELETE FROM questions WHERE id = ?').run(questionId);
  res.json({ deleted: true });
});

// ========================
// AI Generator & Rubric
// ========================
app.post('/api/ai/generate-questions', requireAuth(['admin', 'teacher']), async (req, res) => {
  try {
    const { subject, gradeLevel, topic, questionType, difficulty, count, includeImages, imageStyle, imageFormat } = req.body as {
      subject: string;
      gradeLevel: string;
      topic: string;
      questionType: 'single_choice' | 'complex_choice' | 'true_false' | 'matching' | 'essay';
      difficulty: 'mudah' | 'sedang' | 'sukar';
      count: number;
      includeImages?: boolean;
      imageStyle?: string;
      imageFormat?: 'svg' | 'raster';
    };

    if (!subject || !topic) {
      res.status(400).json({ error: 'Mata pelajaran dan topik materi harus diisi.' });
      return;
    }

    const generated = await generateSmpQuestions({
      subject,
      gradeLevel: gradeLevel || 'Kelas IX',
      topic,
      questionType: questionType || 'single_choice',
      difficulty: difficulty || 'sedang',
      count: Math.min(10, Math.max(1, Number(count) || 2)),
      includeImages: Boolean(includeImages),
      imageStyle: typeof imageStyle === 'string' ? imageStyle : 'auto',
      imageFormat: imageFormat === 'svg' ? 'svg' : 'raster',
    });

    res.json({ questions: generated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghasilkan soal dengan AI.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai/suggest-essay-grade', requireAuth(['admin', 'teacher']), async (req, res) => {
  try {
    const { prompt, rubric, maxPoints, studentAnswer } = req.body as {
      prompt: string;
      rubric: string;
      maxPoints: number;
      studentAnswer: string;
    };
    const suggestion = await suggestEssayGrade({
      prompt,
      rubric,
      maxPoints: Number(maxPoints) || 15,
      studentAnswer: String(studentAnswer || ''),
    });
    res.json(suggestion);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menganalisis jawaban esai.';
    res.status(500).json({ error: message });
  }
});

// ========================
// Exam Sessions & Proctoring
// ========================
app.post('/api/sessions/start', requireAuth(['student']), (req: AuthRequest, res) => {
  const { examId, token, deviceInfo, location } = req.body as {
    examId: string;
    token: string;
    deviceInfo?: string;
    location?: { lat?: number; lng?: number; accuracy?: number } | null;
  };

  const clientIp = extractClientIp(req);
  const geo = evaluateStudentGeofence(getSchoolBranding(), clientIp, location);
  if (!geo.allowed) {
    res.status(403).json({ error: geo.reason || 'Akses ujian dibatasi di luar area sekolah.' });
    return;
  }

  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const studentIdForCheck = req.user!.id;
  const existingPreSession = db
    .prepare('SELECT id, status, attempt_type FROM exam_sessions WHERE exam_id = ? AND student_id = ?')
    .get(examId, studentIdForCheck) as Record<string, unknown> | undefined;
  const hasAssignedFollowup =
    Boolean(existingPreSession) &&
    (String(existingPreSession?.attempt_type) === 'susulan' ||
      String(existingPreSession?.attempt_type) === 'remedial') &&
    (String(existingPreSession?.status) === 'ready' ||
      String(existingPreSession?.status) === 'in_progress' ||
      String(existingPreSession?.status) === 'locked');

  if (Number(examRow.archived || 0) === 1 && !hasAssignedFollowup) {
    res.status(400).json({ error: 'Paket ujian ini telah diarsipkan dan tidak aktif.' });
    return;
  }

  if (String(examRow.status) !== 'active' && !hasAssignedFollowup) {
    res.status(400).json({ error: 'Sesi ujian ini sedang tidak aktif.' });
    return;
  }

  if (
    !hasAssignedFollowup &&
    !isStudentEligibleForExam(
      req.user!.className,
      String(examRow.grade_level || ''),
      String(examRow.target_classes || '')
    )
  ) {
    res.status(403).json({
      error: `Ujian ini tidak dijadwalkan untuk kelas Anda (${req.user!.className}). Anda hanya dapat mengikuti ujian yang sesuai dengan kelas Anda.`,
    });
    return;
  }

  const requiresToken = examRow.require_token === undefined ? true : Boolean(examRow.require_token);
  if (
    requiresToken &&
    String(examRow.token).toUpperCase() !== String(token || '').trim().toUpperCase()
  ) {
    res.status(403).json({ error: 'Token ujian tidak cocok. Periksa kembali token dari pengawas.' });
    return;
  }

  const questionRows = db
    .prepare(
      'SELECT * FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0 ORDER BY order_index ASC'
    )
    .all(examId) as Array<Record<string, unknown>>;
  const studentId = req.user!.id;
  const questions = shuffleQuestionsForStudent(
    questionRows.map((r) => mapQuestionRow(r, false)),
    studentId,
    examId,
    Boolean(examRow.shuffle_questions),
    Boolean(examRow.shuffle_options)
  );
  const now = new Date().toISOString();

  let sessionRow = db
    .prepare('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?')
    .get(examId, studentId) as Record<string, unknown> | undefined;

  if (sessionRow) {
    if (sessionRow.status === 'submitted' || sessionRow.status === 'graded') {
      res.status(409).json({ error: 'Anda sudah menyelesaikan dan mengumpulkan ujian ini.' });
      return;
    }
    db.prepare(`
      UPDATE exam_sessions
      SET last_heartbeat_at = ?, device_info = ?, total_questions = ?,
          client_ip = ?, location_lat = COALESCE(?, location_lat),
          location_lng = COALESCE(?, location_lng),
          location_accuracy = COALESCE(?, location_accuracy),
          location_distance_m = COALESCE(?, location_distance_m),
          status = CASE WHEN status = 'ready' THEN 'in_progress' ELSE status END,
          started_at = COALESCE(started_at, ?)
      WHERE id = ?
    `).run(
      now,
      String(deviceInfo || 'Web Browser'),
      questions.length,
      clientIp,
      geo.lat,
      geo.lng,
      geo.accuracy,
      geo.distanceM,
      now,
      String(sessionRow.id)
    );
  } else {
    const sessionId = `ses-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO exam_sessions (
        id, exam_id, student_id, status, answered_count, total_questions, violations_count,
        max_violations, integrity_score, device_info, client_ip, location_lat, location_lng,
        location_accuracy, location_distance_m, last_heartbeat_at, started_at, last_ai_summary, sync_status
      ) VALUES (?, ?, ?, 'in_progress', 0, ?, 0, ?, 100, ?, ?, ?, ?, ?, ?, ?, ?, 'Kamera aktif, memulai sesi ujian', 'synced')
    `).run(
      sessionId,
      examId,
      studentId,
      questions.length,
      Number(examRow.max_violations || 3),
      String(deviceInfo || 'Web Browser'),
      clientIp,
      geo.lat,
      geo.lng,
      geo.accuracy,
      geo.distanceM,
      now,
      now
    );
    sessionRow = { id: sessionId };
  }

  const session = getEnrichedSession(String(sessionRow.id))!;
  broadcastToRoles(['admin', 'teacher'], 'session:updated', session);

  res.json({
    session,
    exam: mapExamRow(examRow, questions.length),
    questions,
    publicKeyPem: getPublicKeyPem(),
  });
});

app.post('/api/sessions/:id/heartbeat', requireAuth(['student']), (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing || String(existing.student_id) !== req.user!.id) {
    res.status(404).json({
      error: 'Sesi ujian telah direset dari awal atau tidak ditemukan.',
      code: 'SESSION_RESET',
    });
    return;
  }

  const { answeredCount, syncStatus } = req.body as {
    answeredCount?: number;
    syncStatus?: string;
  };
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE exam_sessions
    SET answered_count = ?, last_heartbeat_at = ?, sync_status = ?
    WHERE id = ?
  `).run(
    Math.max(0, Number(answeredCount ?? existing.answered_count)),
    now,
    syncStatus === 'offline_queued' ? 'offline_queued' : 'synced',
    sessionId
  );

  const updated = getEnrichedSession(sessionId)!;
  const autoCfg = getAutoUnlockConfig();
  const { autoUnlockMinutes, unlockAt } = getSessionUnlockAtIso(
    autoCfg,
    updated.status,
    updated.lockedAt,
    updated.lockCount || 1
  );
  broadcastToRoles(['admin', 'teacher'], 'session:updated', updated);
  res.json({
    session: updated,
    autoUnlockMode: autoCfg.mode,
    autoUnlockMinutes,
    lockCount: updated.lockCount || 0,
    unlockAt,
  });
});

app.get('/api/sessions/:id/unlock-status', requireAuth(['student']), (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  runAutoUnlockSweep();
  const session = getEnrichedSession(sessionId);
  if (!session || session.studentId !== req.user!.id) {
    res.status(404).json({
      error: 'Sesi ujian telah direset dari awal atau tidak ditemukan.',
      code: 'SESSION_RESET',
    });
    return;
  }
  const autoCfg = getAutoUnlockConfig();
  const { autoUnlockMinutes, unlockAt } = getSessionUnlockAtIso(
    autoCfg,
    session.status,
    session.lockedAt,
    session.lockCount || 1
  );
  res.json({
    status: session.status,
    violationsCount: session.violationsCount,
    lockedAt: session.lockedAt,
    lockCount: session.lockCount || 0,
    autoUnlockMode: autoCfg.mode,
    autoUnlockMinutes,
    unlockAt,
    serverTime: new Date().toISOString(),
  });
});

app.post('/api/sessions/:id/violation', requireAuth(['student']), (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing || String(existing.student_id) !== req.user!.id) {
    res.status(404).json({
      error: 'Sesi ujian telah direset dari awal atau tidak ditemukan.',
      code: 'SESSION_RESET',
    });
    return;
  }

  if (existing.status === 'submitted' || existing.status === 'graded') {
    res.json({ session: getEnrichedSession(sessionId) });
    return;
  }

  const { eventType, description } = req.body as { eventType: string; description: string };
  const maxViolations = Number(existing.max_violations || 3);
  const nextViolations = Number(existing.violations_count || 0) + 1;
  const shouldLock = nextViolations >= maxViolations;
  const nextIntegrity = Math.max(10, Number(existing.integrity_score || 100) - 18);
  const now = new Date().toISOString();

  const nextLockCount =
    shouldLock && existing.status !== 'locked'
      ? Number(existing.lock_count || 0) + 1
      : Number(existing.lock_count || 0);

  db.prepare(`
    UPDATE exam_sessions
    SET violations_count = ?, integrity_score = ?, status = ?, locked_at = ?, lock_count = ?, last_heartbeat_at = ?, last_ai_summary = ?
    WHERE id = ?
  `).run(
    nextViolations,
    nextIntegrity,
    shouldLock ? 'locked' : 'in_progress',
    shouldLock ? now : existing.locked_at ? String(existing.locked_at) : null,
    nextLockCount,
    now,
    shouldLock
      ? `Sesi dikunci otomatis (${nextViolations}/${maxViolations}): ${description}`
      : `Peringatan ${nextViolations}/${maxViolations}: ${description}`,
    sessionId
  );

  const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
  const severity = shouldLock ? 'critical' : 'warning';
  db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, 'browser_anticheat', ?, ?, ?, 1.0, ?)
  `).run(
    logId,
    sessionId,
    req.user!.id,
    String(existing.exam_id),
    severity,
    String(eventType || 'tab_switch'),
    String(description || 'Aktivitas melanggar aturan ujian terdeteksi.'),
    now
  );

  const session = getEnrichedSession(sessionId)!;
  const log = {
    id: logId,
    sessionId,
    studentId: req.user!.id,
    studentName: req.user!.name,
    examId: String(existing.exam_id),
    source: 'browser_anticheat',
    severity,
    eventType: String(eventType || 'tab_switch'),
    description: String(description),
    confidence: 1.0,
    createdAt: now,
  };

  broadcastToRoles(['admin', 'teacher'], 'session:updated', session);
  broadcastToRoles(['admin', 'teacher'], 'proctoring:log', log);

  const autoCfg = getAutoUnlockConfig();
  const { autoUnlockMinutes, unlockAt } = getSessionUnlockAtIso(
    autoCfg,
    session.status,
    session.lockedAt,
    session.lockCount || 1
  );

  res.json({
    session,
    locked: shouldLock,
    log,
    lockCount: session.lockCount || 0,
    autoUnlockMode: autoCfg.mode,
    autoUnlockMinutes,
    unlockAt,
  });
});

const proctorAiLastCallMs = new Map<string, number>();
const PROCTOR_AI_COOLDOWN_MS = 25_000;

app.post('/api/sessions/:id/proctor-frame', requireAuth(['student']), async (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing || String(existing.student_id) !== req.user!.id) {
    res.status(404).json({
      error: 'Sesi ujian telah direset dari awal atau tidak ditemukan.',
      code: 'SESSION_RESET',
    });
    return;
  }

  const { imageDataUrl, skipAi } = req.body as { imageDataUrl?: string; skipAi?: boolean };
  if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
    res.status(400).json({ error: 'Frame kamera tidak valid.' });
    return;
  }

  const examSettings = db
    .prepare('SELECT proctoring_enabled, ai_proctoring_enabled FROM exams WHERE id = ?')
    .get(String(existing.exam_id)) as
    | { proctoring_enabled?: number; ai_proctoring_enabled?: number }
    | undefined;
  const cameraEnabled =
    examSettings?.proctoring_enabled === undefined ? true : Boolean(examSettings.proctoring_enabled);
  const aiEnabled =
    cameraEnabled &&
    (examSettings?.ai_proctoring_enabled === undefined
      ? true
      : Boolean(examSettings.ai_proctoring_enabled));

  if (!cameraEnabled) {
    const session = getEnrichedSession(sessionId)!;
    res.json({
      verdict: {
        anomalyDetected: false,
        eventType: 'normal',
        severity: 'info',
        confidence: 1,
        summary: 'Pengawasan kamera dinonaktifkan oleh admin (Anti-Cheat browser aktif).',
        shouldCountViolation: false,
      },
      session,
      locked: session.status === 'locked',
      log: null,
      aiUsed: false,
    });
    return;
  }

  const lastAiTs = proctorAiLastCallMs.get(sessionId) || 0;
  const cooldownActive = Date.now() - lastAiTs < PROCTOR_AI_COOLDOWN_MS;

  if (!aiEnabled || skipAi || cooldownActive) {
    const now = new Date().toISOString();
    const summaryText = !aiEnabled
      ? 'Kamera pengawas aktif (Mode Non-AI · dipantau manual oleh proktor)'
      : 'Posisi stabil — pemindaian AI dihemat (frame tidak berubah / jeda efisien)';
    db.prepare(`
      UPDATE exam_sessions
      SET last_heartbeat_at = ?, last_snapshot = ?, last_ai_summary = ?
      WHERE id = ?
    `).run(now, imageDataUrl.slice(0, 120_000), summaryText, sessionId);
    const session = getEnrichedSession(sessionId)!;
    broadcastToRoles(['admin', 'teacher'], 'session:updated', session);
    res.json({
      verdict: {
        anomalyDetected: false,
        eventType: 'normal',
        severity: 'info',
        confidence: 1,
        summary: summaryText,
        shouldCountViolation: false,
      },
      session,
      locked: session.status === 'locked',
      log: null,
      aiUsed: false,
    });
    return;
  }

  proctorAiLastCallMs.set(sessionId, Date.now());

  try {
    const verdict = await analyzeProctoringFrame(imageDataUrl);
    const now = new Date().toISOString();
    const maxViolations = Number(existing.max_violations || 3);
    const currentViolations = Number(existing.violations_count || 0);
    const nextViolations = verdict.shouldCountViolation
      ? currentViolations + 1
      : currentViolations;
    const shouldLock = verdict.shouldCountViolation && nextViolations >= maxViolations;
    const penalty = verdict.shouldCountViolation ? 16 : verdict.anomalyDetected ? 5 : 0;
    const nextIntegrity = Math.max(10, Number(existing.integrity_score || 100) - penalty);

    db.prepare(`
      UPDATE exam_sessions
      SET violations_count = ?, integrity_score = ?, status = ?, locked_at = ?, last_heartbeat_at = ?,
          last_snapshot = ?, last_ai_summary = ?
      WHERE id = ?
    `).run(
      nextViolations,
      nextIntegrity,
      shouldLock ? 'locked' : String(existing.status),
      shouldLock ? now : existing.locked_at ? String(existing.locked_at) : null,
      now,
      imageDataUrl.slice(0, 120_000),
      verdict.summary,
      sessionId
    );

    let log = null;
    if (verdict.anomalyDetected) {
      const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`
        INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, snapshot_data_url, created_at)
        VALUES (?, ?, ?, ?, 'ai_vision', ?, ?, ?, ?, ?, ?)
      `).run(
        logId,
        sessionId,
        req.user!.id,
        String(existing.exam_id),
        shouldLock ? 'critical' : verdict.severity,
        verdict.eventType,
        verdict.summary,
        verdict.confidence,
        imageDataUrl.slice(0, 120_000),
        now
      );

      log = {
        id: logId,
        sessionId,
        studentId: req.user!.id,
        studentName: req.user!.name,
        examId: String(existing.exam_id),
        source: 'ai_vision',
        severity: shouldLock ? 'critical' : verdict.severity,
        eventType: verdict.eventType,
        description: verdict.summary,
        confidence: verdict.confidence,
        snapshotDataUrl: imageDataUrl.slice(0, 120_000),
        createdAt: now,
      };
      broadcastToRoles(['admin', 'teacher'], 'proctoring:log', log);
    }

    const session = getEnrichedSession(sessionId)!;
    broadcastToRoles(['admin', 'teacher'], 'session:updated', session);

    res.json({ verdict, session, locked: shouldLock, log });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menjalankan analisis AI Proctoring.';
    res.status(502).json({ error: message });
  }
});

// ========================
// E2EE Exam Submission & Offline Auto-Sync
// ========================
async function finalizeSessionSubmission(params: {
  sessionId: string;
  sessionRow: Record<string, unknown>;
  studentId: string;
  answers: Record<string, unknown>;
  offlineViolations?: Array<{ eventType: string; description: string; timestamp: string }>;
  verifiedDigest: string;
  e2eeVerified: boolean;
  syncedFromOffline?: boolean;
}) {
  const {
    sessionId,
    sessionRow,
    studentId,
    answers,
    offlineViolations,
    verifiedDigest,
    e2eeVerified,
    syncedFromOffline,
  } = params;

  const examId = String(sessionRow.exam_id);
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<
    string,
    unknown
  >;
  const questionRows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(examId) as Array<Record<string, unknown>>;
  const questions = questionRows.map((r) => mapQuestionRow(r, true));

  const graded = gradeObjectiveAnswers(questions, answers || {});
  const kkm = Number(examRow.kkm || 75);
  const attemptType = (String(sessionRow.attempt_type || 'reguler') as AttemptType) || 'reguler';
  const attemptNumber = Number(sessionRow.attempt_number || 1);
  const remedialPolicy =
    (String(sessionRow.remedial_policy || 'best_score') as RemedialPolicy) || 'best_score';
  const previousBestScore =
    sessionRow.previous_best_score !== null && sessionRow.previous_best_score !== undefined
      ? Number(sessionRow.previous_best_score)
      : null;

  const { finalPercentage, passedKkm } = applyRemedialScoringPolicy({
    rawPercentage: graded.percentage,
    previousBestScore,
    kkm,
    attemptType,
    remedialPolicy,
  });

  const now = new Date().toISOString();
  const submissionId = `sub-${crypto.randomUUID().slice(0, 8)}`;
  const essayGraded = !graded.hasEssay;

  if (Array.isArray(offlineViolations)) {
    const insertLog = db.prepare(`
      INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
      VALUES (?, ?, ?, ?, 'browser_anticheat', 'warning', ?, ?, 1.0, ?)
    `);
    for (const v of offlineViolations) {
      insertLog.run(
        `log-${crypto.randomUUID().slice(0, 8)}`,
        sessionId,
        studentId,
        examId,
        String(v.eventType || 'offline_event'),
        `[Offline Sync] ${v.description}`,
        v.timestamp || now
      );
    }
  }

  db.prepare(`
    INSERT INTO submissions (
      id, session_id, exam_id, student_id, answers_json, item_scores_json, objective_score, essay_score,
      total_score, max_score, percentage, passed_kkm, e2ee_verified, e2ee_digest, teacher_feedback,
      essay_graded, synced_from_offline, submitted_at, graded_at,
      attempt_type, attempt_number, raw_percentage, remedial_policy
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    submissionId,
    sessionId,
    examId,
    studentId,
    JSON.stringify(answers || {}),
    JSON.stringify(graded.itemScores),
    graded.objectiveScore,
    graded.essayScore,
    graded.totalScore,
    graded.maxScore,
    finalPercentage,
    passedKkm ? 1 : 0,
    e2eeVerified ? 1 : 0,
    verifiedDigest,
    essayGraded ? 1 : 0,
    syncedFromOffline ? 1 : 0,
    now,
    essayGraded ? now : null,
    attemptType,
    attemptNumber,
    graded.percentage,
    remedialPolicy
  );

  db.prepare(`
    INSERT INTO submission_attempts (
      id, exam_id, student_id, attempt_number, attempt_type, remedial_policy,
      objective_score, essay_score, total_score, max_score, raw_percentage, final_percentage, passed_kkm, submitted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `att-${crypto.randomUUID().slice(0, 8)}`,
    examId,
    studentId,
    attemptNumber,
    attemptType,
    remedialPolicy,
    graded.objectiveScore,
    graded.essayScore,
    graded.totalScore,
    graded.maxScore,
    graded.percentage,
    finalPercentage,
    passedKkm ? 1 : 0,
    now
  );

  db.prepare(`
    UPDATE exam_sessions
    SET status = ?, answered_count = ?, submitted_at = ?, locked_at = NULL, last_heartbeat_at = ?, sync_status = 'synced'
    WHERE id = ?
  `).run(
    essayGraded ? 'graded' : 'submitted',
    Object.keys(answers || {}).length,
    now,
    now,
    sessionId
  );

  const enrichedSession = getEnrichedSession(sessionId)!;
  broadcastToRoles(['admin', 'teacher'], 'session:updated', enrichedSession);

  const attemptTag =
    attemptType === 'remedial'
      ? ` (Remedial #${attemptNumber})`
      : attemptType === 'susulan'
        ? ' (Ujian Susulan)'
        : '';

  const showScoreToStudent =
    examRow.show_score_to_student === undefined ? true : Boolean(examRow.show_score_to_student);

  createNotification(
    studentId,
    syncedFromOffline
      ? `Sinkronisasi Offline & Pengiriman ${String(examRow.subject)}${attemptTag} Berhasil`
      : `Jawaban ${String(examRow.subject)}${attemptTag} Berhasil Diunggah`,
    !showScoreToStudent
      ? 'Jawaban Anda telah aman tersimpan di server. Nilai akan diumumkan oleh guru/panitia.'
      : essayGraded
        ? `Jawaban Anda telah diterima & dinilai otomatis. Nilai akhir: ${finalPercentage}/100 (${passedKkm ? 'Tuntas KKM' : 'Perlu Remedial'}).`
        : `Jawaban Anda telah aman tersimpan di server. Skor soal objektif sementara: ${graded.objectiveScore}/${graded.maxScore}. Menunggu koreksi esai dari guru.`,
    syncedFromOffline ? 'sync_complete' : 'grade_published',
    {
      examId,
      submissionId,
      ...(showScoreToStudent ? { percentage: finalPercentage, rawPercentage: graded.percentage, passedKkm } : {}),
      attemptType,
      attemptNumber,
      e2eeDigest: verifiedDigest.slice(0, 16),
    }
  );

  return {
    id: submissionId,
    sessionId,
    examId,
    objectiveScore: showScoreToStudent ? graded.objectiveScore : 0,
    essayScore: showScoreToStudent ? graded.essayScore : 0,
    totalScore: showScoreToStudent ? graded.totalScore : 0,
    maxScore: graded.maxScore,
    percentage: showScoreToStudent ? finalPercentage : 0,
    rawPercentage: showScoreToStudent ? graded.percentage : 0,
    attemptType,
    attemptNumber,
    remedialPolicy,
    passedKkm: showScoreToStudent ? passedKkm : false,
    showScoreToStudent,
    e2eeVerified,
    e2eeDigest: verifiedDigest,
    essayGraded,
    syncedFromOffline: Boolean(syncedFromOffline),
    submittedAt: now,
  };
}

app.post('/api/sessions/:id/submit-encrypted', requireAuth(['student']), async (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const sessionRow = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!sessionRow || String(sessionRow.student_id) !== req.user!.id) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  const existingSub = db.prepare('SELECT * FROM submissions WHERE session_id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (existingSub) {
    res.json({
      alreadySubmitted: true,
      submission: {
        id: String(existingSub.id),
        percentage: Number(existingSub.percentage),
        totalScore: Number(existingSub.total_score),
        maxScore: Number(existingSub.max_score),
        passedKkm: Boolean(existingSub.passed_kkm),
        e2eeVerified: Boolean(existingSub.e2ee_verified),
        e2eeDigest: String(existingSub.e2ee_digest),
        essayGraded: Boolean(existingSub.essay_graded),
      },
    });
    return;
  }

  const { envelope, syncedFromOffline } = req.body as {
    envelope: E2EEEnvelope;
    syncedFromOffline?: boolean;
  };

  let decrypted: {
    answers: Record<string, unknown>;
    offlineViolations?: Array<{ eventType: string; description: string; timestamp: string }>;
  };
  let verifiedDigest: string;

  try {
    const result = decryptE2EEEnvelope<typeof decrypted>(envelope);
    decrypted = result.payload;
    verifiedDigest = result.verifiedDigest;
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Dekripsi E2EE gagal diverifikasi oleh server.',
    });
    return;
  }

  const submission = finalizeSessionSubmission({
    sessionId,
    sessionRow,
    studentId: req.user!.id,
    answers: decrypted.answers || {},
    offlineViolations: decrypted.offlineViolations,
    verifiedDigest,
    e2eeVerified: true,
    syncedFromOffline,
  });

  res.status(201).json({ submission: await submission });
});

app.post('/api/sessions/:id/submit', requireAuth(['student']), async (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const sessionRow = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!sessionRow || String(sessionRow.student_id) !== req.user!.id) {
    res.status(404).json({ error: 'Sesi ujian tidak ditemukan.' });
    return;
  }

  const existingSub = db.prepare('SELECT * FROM submissions WHERE session_id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (existingSub) {
    res.json({
      alreadySubmitted: true,
      submission: {
        id: String(existingSub.id),
        percentage: Number(existingSub.percentage),
        totalScore: Number(existingSub.total_score),
        maxScore: Number(existingSub.max_score),
        passedKkm: Boolean(existingSub.passed_kkm),
        e2eeVerified: Boolean(existingSub.e2ee_verified),
        e2eeDigest: String(existingSub.e2ee_digest),
        essayGraded: Boolean(existingSub.essay_graded),
      },
    });
    return;
  }

  const { answers, offlineViolations, syncedFromOffline } = req.body as {
    answers?: Record<string, unknown>;
    offlineViolations?: Array<{ eventType: string; description: string; timestamp: string }>;
    syncedFromOffline?: boolean;
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify({ sessionId, answers: answers || {} }), 'utf8')
    .digest('hex');

  const submission = await finalizeSessionSubmission({
    sessionId,
    sessionRow,
    studentId: req.user!.id,
    answers: answers || {},
    offlineViolations,
    verifiedDigest: digest,
    e2eeVerified: false,
    syncedFromOffline,
  });

  res.status(201).json({ submission });
});

// ========================
// Admin Cloud Monitor & Proctor Actions
// ========================
app.get('/api/sessions/monitor', requireAuth(['admin', 'teacher']), (req, res) => {
  const examId = typeof req.query.examId === 'string' && req.query.examId !== 'all' ? req.query.examId : '';
  const gradeLevel =
    typeof req.query.gradeLevel === 'string' && req.query.gradeLevel !== 'all'
      ? req.query.gradeLevel
      : '';
  const batchId =
    typeof req.query.batchId === 'string' && req.query.batchId !== 'all' ? req.query.batchId : '';

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (examId) {
    whereClauses.push('es.exam_id = ?');
    params.push(examId);
  }
  if (gradeLevel) {
    whereClauses.push('e.grade_level = ?');
    params.push(gradeLevel);
  }
  if (batchId) {
    whereClauses.push('e.batch_id = ?');
    params.push(batchId);
  }

  const limit = Math.max(50, Math.min(3000, Math.floor(Number(req.query.limit || 1000))));
  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const sessionsQuery = `
    SELECT es.id, es.exam_id, es.student_id, es.status, es.answered_count, es.total_questions,
           es.violations_count, es.max_violations, es.integrity_score, es.device_info,
           es.client_ip, es.location_lat, es.location_lng, es.location_accuracy, es.location_distance_m,
           es.last_heartbeat_at, es.started_at, es.submitted_at, es.locked_at,
           CASE WHEN es.status IN ('in_progress', 'locked') THEN es.last_snapshot ELSE NULL END AS last_snapshot,
           es.last_ai_summary, es.sync_status, es.extra_minutes, es.attempt_type,
           es.attempt_number, es.remedial_policy, es.previous_best_score, es.followup_note,
           u.name as student_name, u.class_name as student_class, u.room as student_room,
           u.nisn_or_nip as student_nisn, e.title as exam_title, e.subject as exam_subject,
           e.grade_level as exam_grade_level, e.batch_id as exam_batch_id
    FROM exam_sessions es
    JOIN users u ON u.id = es.student_id
    JOIN exams e ON e.id = es.exam_id
    ${whereSql}
    ORDER BY es.last_heartbeat_at DESC
    LIMIT ?
  `;

  const sRows = db.prepare(sessionsQuery).all(...params, limit) as Array<Record<string, unknown>>;

  const sessions: ExamSession[] = sRows.map((r) => ({
    id: String(r.id),
    examId: String(r.exam_id),
    examTitle: String(r.exam_title),
    examSubject: String(r.exam_subject),
    examGradeLevel: String(r.exam_grade_level || ''),
    examBatchId: String(r.exam_batch_id || ''),
    studentId: String(r.student_id),
    studentName: String(r.student_name),
    studentClass: String(r.student_class),
    studentRoom: String(r.student_room),
    studentNisn: String(r.student_nisn),
    status: r.status as ExamSession['status'],
    answeredCount: Number(r.answered_count),
    totalQuestions: Number(r.total_questions),
    violationsCount: Number(r.violations_count),
    maxViolations: Number(r.max_violations),
    integrityScore: Number(r.integrity_score),
    deviceInfo: String(r.device_info),
    clientIp: r.client_ip ? String(r.client_ip) : '',
    locationLat:
      r.location_lat !== null && r.location_lat !== undefined ? Number(r.location_lat) : null,
    locationLng:
      r.location_lng !== null && r.location_lng !== undefined ? Number(r.location_lng) : null,
    locationAccuracy:
      r.location_accuracy !== null && r.location_accuracy !== undefined
        ? Number(r.location_accuracy)
        : null,
    locationDistanceM:
      r.location_distance_m !== null && r.location_distance_m !== undefined
        ? Number(r.location_distance_m)
        : null,
    lastHeartbeatAt: String(r.last_heartbeat_at),
    startedAt: r.started_at ? String(r.started_at) : null,
    submittedAt: r.submitted_at ? String(r.submitted_at) : null,
    lockedAt: r.locked_at ? String(r.locked_at) : null,
    lockCount: Number(r.lock_count || 0),
    lastSnapshot: r.last_snapshot ? String(r.last_snapshot) : null,
    lastAiSummary: r.last_ai_summary ? String(r.last_ai_summary) : null,
    syncStatus: (r.sync_status as ExamSession['syncStatus']) || 'synced',
    extraMinutes: Number(r.extra_minutes || 0),
    attemptType: (String(r.attempt_type || 'reguler') as AttemptType) || 'reguler',
    attemptNumber: Number(r.attempt_number || 1),
    remedialPolicy: (String(r.remedial_policy || 'best_score') as RemedialPolicy) || 'best_score',
    previousBestScore:
      r.previous_best_score !== null && r.previous_best_score !== undefined
        ? Number(r.previous_best_score)
        : null,
    followupNote: String(r.followup_note || ''),
  }));

  const logRows = db
    .prepare(`
      SELECT l.*, u.name as student_name
      FROM proctoring_logs l
      JOIN users u ON u.id = l.student_id
      ORDER BY l.created_at DESC
      LIMIT 40
    `)
    .all() as Array<Record<string, unknown>>;

  const logs = logRows.map((l) => ({
    id: String(l.id),
    sessionId: String(l.session_id),
    studentId: String(l.student_id),
    studentName: String(l.student_name),
    examId: String(l.exam_id),
    source: l.source,
    severity: l.severity,
    eventType: String(l.event_type),
    description: String(l.description),
    confidence: l.confidence !== null ? Number(l.confidence) : null,
    snapshotDataUrl: l.snapshot_data_url ? String(l.snapshot_data_url) : null,
    createdAt: String(l.created_at),
  }));

  res.json({ sessions, logs });
});

app.post('/api/sessions/:id/proctor-action', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Sesi peserta tidak ditemukan.' });
    return;
  }

  const { action, message } = req.body as {
    action: 'unlock' | 'warn' | 'force_submit' | 'reset_session';
    message?: string;
  };
  const now = new Date().toISOString();
  const studentId = String(existing.student_id);
  const examId = String(existing.exam_id);

  if (req.user!.role === 'teacher') {
    const perms = getTeacherPerms(req.user!);
    if ((action === 'unlock' || action === 'reset_session') && !perms.canResetExamSessions) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk mereset atau membuka kunci sesi ujian.' });
      return;
    }
    const examInfo = db.prepare('SELECT subject, created_by FROM exams WHERE id = ?').get(examId) as
      | { subject: string; created_by: string }
      | undefined;
    if (examInfo && !teacherCanAccessSubject(req.user!, examInfo.subject, examInfo.created_by)) {
      res.status(403).json({ error: 'Anda hanya diizinkan mengelola ujian mata pelajaran Anda sendiri.' });
      return;
    }
  }

  let logDesc = '';

  if (action === 'unlock') {
    db.prepare(`
      UPDATE exam_sessions
      SET status = 'in_progress', violations_count = 0, locked_at = NULL, last_heartbeat_at = ?,
          last_ai_summary = 'Sesi dibuka kembali (Reset Perangkat) oleh Pengawas'
      WHERE id = ?
    `).run(now, sessionId);
    logDesc = `Pengawas (${req.user!.name}) membuka kunci & mereset pelanggaran peserta.`;
    sendToUser(studentId, 'proctor:command', {
      sessionId,
      command: 'unlock',
      message: 'Pengawas telah membuka kunci sesi Anda. Silakan lanjutkan ujian dengan tertib.',
    });
  } else if (action === 'warn') {
    const warnMsg =
      (message || '').trim() ||
      'Mohon tetap fokus pada layar ujian dan pastikan wajah terlihat jelas di kamera.';
    logDesc = `Pengawas mengirim peringatan langsung: "${warnMsg}"`;
    sendToUser(studentId, 'proctor:command', {
      sessionId,
      command: 'warn',
      message: warnMsg,
    });
    createNotification(studentId, 'Peringatan dari Pengawas Ujian', warnMsg, 'proctor_alert', {
      sessionId,
    });
  } else if (action === 'force_submit') {
    db.prepare(`
      UPDATE exam_sessions
      SET status = 'submitted', submitted_at = ?, locked_at = NULL, last_heartbeat_at = ?,
          last_ai_summary = 'Sesi dihentikan paksa oleh Pengawas'
      WHERE id = ?
    `).run(now, now, sessionId);
    logDesc = `Pengawas (${req.user!.name}) menghentikan sesi ujian peserta secara paksa.`;
    sendToUser(studentId, 'proctor:command', {
      sessionId,
      command: 'force_submit',
      message: 'Sesi ujian Anda telah diakhiri oleh pengawas.',
    });
  } else if (action === 'reset_session') {
    db.prepare('DELETE FROM submissions WHERE session_id = ?').run(sessionId);
    db.prepare('DELETE FROM exam_sessions WHERE id = ?').run(sessionId);

    const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
    const resetDesc = `Pengawas (${req.user!.name}) mereset pengerjaan peserta kembali ke awal.`;
    db.prepare(`
      INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
      VALUES (?, ?, ?, ?, 'proctor_action', 'warning', 'reset_session', ?, 1.0, ?)
    `).run(logId, sessionId, studentId, examId, resetDesc, now);

    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'proctoring',
      action: 'Mereset Pengerjaan Ujian Peserta ke Awal',
      targetLabel: `Sesi ${sessionId}`,
      details: { examId, studentId },
    });

    sendToUser(studentId, 'proctor:command', {
      sessionId,
      command: 'reset_session',
      message:
        'Pengerjaan ujian Anda telah direset dari awal oleh Pengawas/Admin. Silakan mulai ulang ujian.',
    });
    broadcastToRoles(['admin', 'teacher'], 'session:reset', { sessionId });
    res.json({ reset: true, sessionId });
    return;
  } else {
    res.status(400).json({ error: 'Aksi pengawas tidak dikenal.' });
    return;
  }

  const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, 'proctor_action', 'info', ?, ?, 1.0, ?)
  `).run(logId, sessionId, studentId, examId, action, logDesc, now);

  const session = getEnrichedSession(sessionId)!;
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action:
      action === 'unlock'
        ? 'Membuka Kunci Sesi Peserta'
        : action === 'warn'
          ? 'Mengirim Peringatan ke Peserta'
          : 'Menghentikan Paksa Sesi Ujian',
    targetLabel: `${session.studentName || studentId} · ${session.examTitle || examId}`,
    details: { action, sessionId, room: session.studentRoom },
  });
  broadcastToRoles(['admin', 'teacher'], 'session:updated', session);
  broadcastToRoles(['admin', 'teacher'], 'proctoring:log', {
    id: logId,
    sessionId,
    studentId,
    studentName: session.studentName,
    examId,
    source: 'proctor_action',
    severity: 'info',
    eventType: action,
    description: logDesc,
    confidence: 1.0,
    createdAt: now,
  });

  res.json({ session });
});

app.post('/api/sessions/bulk-unlock', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const { sessionIds, unlockAllLocked, examId, gradeLevel } = req.body as {
    sessionIds?: string[];
    unlockAllLocked?: boolean;
    examId?: string;
    gradeLevel?: string;
  };

  let targetRows: Array<Record<string, unknown>> = [];

  if (unlockAllLocked) {
    const clauses: string[] = ["es.status = 'locked'"];
    const params: unknown[] = [];
    if (examId && examId !== 'all') {
      clauses.push('es.exam_id = ?');
      params.push(examId);
    }
    if (gradeLevel && gradeLevel !== 'all') {
      clauses.push('e.grade_level = ?');
      params.push(gradeLevel);
    }
    targetRows = db
      .prepare(`
        SELECT es.*
        FROM exam_sessions es
        JOIN exams e ON e.id = es.exam_id
        WHERE ${clauses.join(' AND ')}
      `)
      .all(...params) as Array<Record<string, unknown>>;
  } else if (Array.isArray(sessionIds) && sessionIds.length > 0) {
    const cleanIds = sessionIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 200);
    if (cleanIds.length > 0) {
      const placeholders = cleanIds.map(() => '?').join(', ');
      targetRows = db
        .prepare(`SELECT * FROM exam_sessions WHERE status = 'locked' AND id IN (${placeholders})`)
        .all(...cleanIds) as Array<Record<string, unknown>>;
    }
  } else {
    res.status(400).json({ error: 'Pilih minimal satu peserta terkunci untuk dibuka.' });
    return;
  }

  const unlocked = unlockSessionsTransaction(
    targetRows,
    req.user!.name,
    'bulk_unlock',
    'Pengawas telah membuka kunci sesi Anda secara massal. Silakan lanjutkan ujian dengan tertib.'
  );

  res.json({
    unlockedCount: unlocked.length,
    sessions: unlocked,
  });
});

app.get('/api/proctoring/auto-unlock', requireAuth(['admin', 'teacher']), (_req, res) => {
  res.json(getAutoUnlockConfig());
});

app.patch('/api/proctoring/auto-unlock', requireAuth(['admin', 'teacher']), (req, res) => {
  const { mode, intervalMinutes } = req.body as {
    mode?: AutoUnlockMode;
    intervalMinutes?: number;
  };
  const nextMode: AutoUnlockMode =
    mode === 'manual' || mode === 'custom' || mode === 'progressive'
      ? mode
      : Number(intervalMinutes) > 0
        ? 'custom'
        : 'manual';
  const parsed = nextMode === 'manual' ? 0 : sanitizeAutoUnlockMinutes(intervalMinutes);
  if (nextMode !== 'manual' && (parsed === null || parsed < 1)) {
    res.status(400).json({
      error: 'Interval buka kunci otomatis harus antara 1 hingga 120 menit.',
    });
    return;
  }

  const saved = saveAutoUnlockConfig(nextMode, parsed ?? 0);
  broadcastToRoles(['admin', 'teacher'], 'proctoring:auto_unlock_updated', saved);
  const autoUnlockedNow = nextMode !== 'manual' ? runAutoUnlockSweep() : 0;

  res.json({
    ...saved,
    autoUnlockedNow,
  });
});

// ========================
// Submissions, Essay Grading & Analytics
// ========================
app.get('/api/submissions', requireAuth(), (req: AuthRequest, res) => {
  const examId = typeof req.query.examId === 'string' ? req.query.examId : '';
  const compact = req.query.compact === '1' || req.query.compact === 'true';
  const defaultLimit = examId ? 2000 : 500;
  const limit = Math.max(10, Math.min(5000, Math.floor(Number(req.query.limit || defaultLimit))));
  const offset = Math.max(0, Math.floor(Number(req.query.offset || 0)));
  let rows: Array<Record<string, unknown>>;

  const selectCols = compact
    ? `s.id, s.session_id, s.exam_id, s.student_id, s.objective_score, s.essay_score,
       s.total_score, s.max_score, s.percentage, s.passed_kkm, s.e2ee_verified,
       s.e2ee_digest, s.teacher_feedback, s.essay_graded, s.synced_from_offline,
       s.submitted_at, s.graded_at, s.attempt_type, s.attempt_number,
       s.raw_percentage, s.remedial_policy`
    : 's.*';

  if (req.user!.role === 'student') {
    rows = db
      .prepare(`
        SELECT ${selectCols}, u.name as student_name, u.class_name as student_class, u.nisn_or_nip as student_nisn,
               e.title as exam_title, e.subject as exam_subject, e.kkm as exam_kkm, e.max_violations as exam_max_violations,
               e.allow_student_review as allow_student_review, e.show_correct_answers as show_correct_answers,
               e.show_score_to_student as show_score_to_student,
               es.violations_count as violations_count, es.max_violations as max_violations,
               es.lock_count as lock_count, es.integrity_score as integrity_score
        FROM submissions s
        JOIN users u ON u.id = s.student_id
        JOIN exams e ON e.id = s.exam_id
        LEFT JOIN exam_sessions es ON es.id = s.session_id
        WHERE s.student_id = ?
        ORDER BY s.submitted_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(req.user!.id, limit, offset) as Array<Record<string, unknown>>;
  } else if (examId) {
    rows = db
      .prepare(`
        SELECT ${selectCols}, u.name as student_name, u.class_name as student_class, u.nisn_or_nip as student_nisn,
               e.title as exam_title, e.subject as exam_subject, e.kkm as exam_kkm, e.max_violations as exam_max_violations,
               e.allow_student_review as allow_student_review, e.show_correct_answers as show_correct_answers,
               e.show_score_to_student as show_score_to_student,
               es.violations_count as violations_count, es.max_violations as max_violations,
               es.lock_count as lock_count, es.integrity_score as integrity_score
        FROM submissions s
        JOIN users u ON u.id = s.student_id
        JOIN exams e ON e.id = s.exam_id
        LEFT JOIN exam_sessions es ON es.id = s.session_id
        WHERE s.exam_id = ?
        ORDER BY s.submitted_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(examId, limit, offset) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(`
        SELECT ${selectCols}, u.name as student_name, u.class_name as student_class, u.nisn_or_nip as student_nisn,
               e.title as exam_title, e.subject as exam_subject, e.kkm as exam_kkm, e.max_violations as exam_max_violations,
               e.allow_student_review as allow_student_review, e.show_correct_answers as show_correct_answers,
               e.show_score_to_student as show_score_to_student,
               es.violations_count as violations_count, es.max_violations as max_violations,
               es.lock_count as lock_count, es.integrity_score as integrity_score
        FROM submissions s
        JOIN users u ON u.id = s.student_id
        JOIN exams e ON e.id = s.exam_id
        LEFT JOIN exam_sessions es ON es.id = s.session_id
        ORDER BY s.submitted_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(limit, offset) as Array<Record<string, unknown>>;
  }

  const isStudent = req.user!.role === 'student';
  const submissions = rows.map((r) => {
    const showScore = r.show_score_to_student === undefined ? true : Boolean(r.show_score_to_student);
    const hideScore = isStudent && !showScore;
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      examId: String(r.exam_id),
      examTitle: String(r.exam_title),
      examSubject: String(r.exam_subject),
      examKkm: Number(r.exam_kkm),
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      studentClass: String(r.student_class),
      studentNisn: String(r.student_nisn),
      answers: compact ? {} : JSON.parse(String(r.answers_json || '{}')),
      itemScores: compact || hideScore ? {} : JSON.parse(String(r.item_scores_json || '{}')),
      objectiveScore: hideScore ? 0 : Number(r.objective_score),
      essayScore: hideScore ? 0 : Number(r.essay_score),
      totalScore: hideScore ? 0 : Number(r.total_score),
      maxScore: Number(r.max_score),
      percentage: hideScore ? 0 : Number(r.percentage),
      passedKkm: hideScore ? false : Boolean(r.passed_kkm),
      e2eeVerified: Boolean(r.e2ee_verified),
      e2eeDigest: String(r.e2ee_digest),
      teacherFeedback: String(r.teacher_feedback || ''),
      essayGraded: Boolean(r.essay_graded),
      syncedFromOffline: Boolean(r.synced_from_offline),
      submittedAt: String(r.submitted_at),
      gradedAt: r.graded_at ? String(r.graded_at) : null,
      allowStudentReview: Boolean(r.allow_student_review),
      showCorrectAnswers:
        r.show_correct_answers === undefined ? true : Boolean(r.show_correct_answers),
      showScoreToStudent: showScore,
      attemptType: (String(r.attempt_type || 'reguler') as AttemptType) || 'reguler',
      attemptNumber: Number(r.attempt_number || 1),
      rawPercentage:
        !hideScore && r.raw_percentage !== null && r.raw_percentage !== undefined
          ? Number(r.raw_percentage)
          : null,
      remedialPolicy: (String(r.remedial_policy || 'best_score') as RemedialPolicy) || 'best_score',
      violationsCount: Number(r.violations_count || 0),
      maxViolations: Number(r.max_violations || r.exam_max_violations || 3),
      lockCount: Number(r.lock_count || 0),
      integrityScore:
        r.integrity_score !== null && r.integrity_score !== undefined
          ? Number(r.integrity_score)
          : 100,
    };
  });

  res.json({ submissions });
});

app.post('/api/submissions/:id/grade-essay', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const submissionId = req.params.id;
  const subRow = db.prepare('SELECT * FROM submissions WHERE id = ?').get(submissionId) as
    | Record<string, unknown>
    | undefined;
  if (!subRow) {
    res.status(404).json({ error: 'Data hasil ujian tidak ditemukan.' });
    return;
  }

  const { essayScores, teacherFeedback } = req.body as {
    essayScores: Record<string, number>;
    teacherFeedback?: string;
  };

  const examId = String(subRow.exam_id);
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<
    string,
    unknown
  >;
  const questionRows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(examId) as Array<Record<string, unknown>>;
  const questions = questionRows.map((r) => mapQuestionRow(r, true));
  const answers = JSON.parse(String(subRow.answers_json || '{}')) as Record<string, unknown>;

  const graded = gradeObjectiveAnswers(questions, answers, essayScores || {});
  const kkm = Number(examRow.kkm || 75);
  const sessRow = db
    .prepare('SELECT attempt_type, remedial_policy, previous_best_score FROM exam_sessions WHERE id = ?')
    .get(String(subRow.session_id)) as Record<string, unknown> | undefined;
  const attemptType =
    (String(subRow.attempt_type || sessRow?.attempt_type || 'reguler') as AttemptType) || 'reguler';
  const remedialPolicy =
    (String(subRow.remedial_policy || sessRow?.remedial_policy || 'best_score') as RemedialPolicy) ||
    'best_score';
  const previousBestScore =
    sessRow?.previous_best_score !== null && sessRow?.previous_best_score !== undefined
      ? Number(sessRow.previous_best_score)
      : null;

  const { finalPercentage, passedKkm } = applyRemedialScoringPolicy({
    rawPercentage: graded.percentage,
    previousBestScore,
    kkm,
    attemptType,
    remedialPolicy,
  });
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE submissions
    SET item_scores_json = ?, objective_score = ?, essay_score = ?, total_score = ?,
        max_score = ?, percentage = ?, raw_percentage = ?, passed_kkm = ?, teacher_feedback = ?,
        essay_graded = 1, graded_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify(graded.itemScores),
    graded.objectiveScore,
    graded.essayScore,
    graded.totalScore,
    graded.maxScore,
    finalPercentage,
    graded.percentage,
    passedKkm ? 1 : 0,
    String(teacherFeedback || '').trim(),
    now,
    submissionId
  );

  db.prepare("UPDATE exam_sessions SET status = 'graded' WHERE id = ?").run(
    String(subRow.session_id)
  );

  const enrichedSession = getEnrichedSession(String(subRow.session_id));
  if (enrichedSession) {
    broadcastToRoles(['admin', 'teacher'], 'session:updated', enrichedSession);
  }

  // Send automatic notification to student immediately!
  const studentId = String(subRow.student_id);
  createNotification(
    studentId,
    `Nilai Final ${String(examRow.subject)} Telah Dipublikasikan`,
    `Guru (${req.user!.name}) telah menyelesaikan penilaian ujian "${String(examRow.title)}". Nilai akhir Anda: ${finalPercentage}/100 (${passedKkm ? 'Tuntas KKM ' + kkm : 'Remedial — KKM ' + kkm}).${teacherFeedback ? ` Catatan: "${teacherFeedback}"` : ''}`,
    'grade_published',
    {
      examId,
      submissionId,
      score: finalPercentage,
      rawScore: graded.percentage,
      passedKkm,
    }
  );

  res.json({
    graded: true,
    totalScore: graded.totalScore,
    percentage: finalPercentage,
    rawPercentage: graded.percentage,
    passedKkm,
  });
});

app.put('/api/submissions/:id/score', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const submissionId = req.params.id;
  const subRow = db.prepare('SELECT * FROM submissions WHERE id = ?').get(submissionId) as
    | Record<string, unknown>
    | undefined;
  if (!subRow) {
    res.status(404).json({ error: 'Data hasil ujian tidak ditemukan.' });
    return;
  }

  const { percentage, teacherFeedback } = req.body as {
    percentage?: number;
    teacherFeedback?: string;
  };
  if (percentage === undefined || Number.isNaN(Number(percentage))) {
    res.status(400).json({ error: 'Nilai persentase (0–100) wajib diisi.' });
    return;
  }

  const cleanPct = Math.round(Math.max(0, Math.min(100, Number(percentage))) * 10) / 10;
  const examId = String(subRow.exam_id);
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<
    string,
    unknown
  >;
  const kkm = Number(examRow.kkm || 75);
  const maxScore = Number(subRow.max_score || 100);
  const nextTotalScore = Math.round(((cleanPct / 100) * maxScore) * 10) / 10;
  const passedKkm = cleanPct >= kkm;
  const now = new Date().toISOString();
  const nextFeedback =
    teacherFeedback !== undefined ? String(teacherFeedback) : String(subRow.teacher_feedback || '');

  db.prepare(`
    UPDATE submissions
    SET total_score = ?, percentage = ?, raw_percentage = ?, passed_kkm = ?,
        teacher_feedback = ?, essay_graded = 1, graded_at = ?
    WHERE id = ?
  `).run(nextTotalScore, cleanPct, cleanPct, passedKkm ? 1 : 0, nextFeedback, now, submissionId);

  db.prepare(`
    UPDATE exam_sessions SET status = 'graded' WHERE id = ?
  `).run(String(subRow.session_id));

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'exam',
    action: `Mengedit Nilai Akhir Siswa (${cleanPct}/100)`,
    targetLabel: `${String(examRow.title)} · Sub ${submissionId}`,
    details: { submissionId, examId, percentage: cleanPct, passedKkm },
  });

  res.json({
    updated: true,
    percentage: cleanPct,
    totalScore: nextTotalScore,
    passedKkm,
    teacherFeedback: nextFeedback,
  });
});

app.patch(
  '/api/exams/:examId/questions/:questionId/neutral-mode',
  requireAuth(['admin', 'teacher']),
  (req: AuthRequest, res) => {
    const { examId, questionId } = req.params;
    const { neutralMode } = req.body as {
      neutralMode?: 'normal' | 'bonus_all' | 'excluded';
    };
    if (!neutralMode || !['normal', 'bonus_all', 'excluded'].includes(neutralMode)) {
      res.status(400).json({ error: 'Mode soal netral harus normal, bonus_all, atau excluded.' });
      return;
    }

    const qRow = db
      .prepare('SELECT id FROM questions WHERE id = ? AND exam_id = ?')
      .get(questionId, examId);
    if (!qRow) {
      res.status(404).json({ error: 'Butir soal pada ujian ini tidak ditemukan.' });
      return;
    }

    const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<
      string,
      unknown
    >;
    const kkm = Number(examRow.kkm || 75);

    let updatedCount = 0;
    const tx = db.transaction(() => {
      db.prepare('UPDATE questions SET neutral_mode = ? WHERE id = ? AND exam_id = ?').run(
        neutralMode,
        questionId,
        examId
      );

      const questionRows = db
        .prepare('SELECT * FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0 ORDER BY order_index ASC')
        .all(examId) as Array<Record<string, unknown>>;
      const questions = questionRows.map((r) => mapQuestionRow(r, true));

      const subs = db
        .prepare('SELECT * FROM submissions WHERE exam_id = ?')
        .all(examId) as Array<Record<string, unknown>>;

      const updateSubStmt = db.prepare(`
        UPDATE submissions
        SET item_scores_json = ?, objective_score = ?, essay_score = ?,
            total_score = ?, max_score = ?, percentage = ?, raw_percentage = ?, passed_kkm = ?
        WHERE id = ?
      `);

      for (const sub of subs) {
        const answers = JSON.parse(String(sub.answers_json || '{}')) as Record<string, unknown>;
        const prevItemScores = JSON.parse(String(sub.item_scores_json || '{}')) as Record<
          string,
          number
        >;
        const graded = gradeObjectiveAnswers(questions, answers, prevItemScores);

        const sessRow = db
          .prepare('SELECT attempt_type, remedial_policy, previous_best_score FROM exam_sessions WHERE id = ?')
          .get(String(sub.session_id)) as
          | { attempt_type?: string; remedial_policy?: string; previous_best_score?: number | null }
          | undefined;

        const { finalPercentage, passedKkm } = applyRemedialScoringPolicy({
          rawPercentage: graded.percentage,
          previousBestScore: sessRow?.previous_best_score ?? null,
          kkm,
          attemptType: (sessRow?.attempt_type as AttemptType) || 'reguler',
          remedialPolicy: (sessRow?.remedial_policy as RemedialPolicy) || 'best_score',
        });

        updateSubStmt.run(
          JSON.stringify(graded.itemScores),
          graded.objectiveScore,
          graded.essayScore,
          graded.totalScore,
          graded.maxScore,
          finalPercentage,
          graded.percentage,
          passedKkm ? 1 : 0,
          String(sub.id)
        );
        updatedCount += 1;
      }
    });

    tx();

    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'exam',
      action: `Mengubah Status Soal Netral (${neutralMode}) & Hitung Ulang ${updatedCount} Nilai`,
      targetLabel: `${String(examRow.title)} · Soal ${questionId}`,
      details: { examId, questionId, neutralMode, updatedCount },
    });

    res.json({
      updated: true,
      questionId,
      neutralMode,
      regradedSubmissions: updatedCount,
    });
  }
);

app.get('/api/analytics/exam/:examId', requireAuth(['admin', 'teacher']), (req, res) => {
  const analytics = computeExamAnalytics(req.params.examId);
  if (!analytics) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  res.json(analytics);
});

// ========================
// Notifications
// ========================
app.get('/api/notifications', requireAuth(), (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    notifications: rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      message: String(r.message),
      category: r.category,
      isRead: Boolean(r.is_read),
      metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : {},
      createdAt: String(r.created_at),
    })),
  });
});

app.post('/api/notifications/read-all', requireAuth(), (req: AuthRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

// ========================
// Google & Multi-AI API Integration Hub (Admin)
// ========================
app.get('/api/ai/integrations', requireAuth(['admin']), (_req, res) => {
  const state = getAiIntegrationState();
  const keys = db
    .prepare(
      'SELECT id, label, platform, key_prefix, created_at, last_used_at, active FROM lms_api_keys ORDER BY created_at DESC'
    )
    .all() as Array<Record<string, unknown>>;

  res.json({
    providers: state.providers,
    routing: state.routing,
    dataApiKeys: keys.map((k) => ({
      id: String(k.id),
      label: String(k.label),
      platform: String(k.platform),
      keyPrefix: String(k.key_prefix),
      createdAt: String(k.created_at),
      lastUsedAt: k.last_used_at ? String(k.last_used_at) : null,
      active: Boolean(k.active),
    })),
  });
});

app.patch('/api/ai/integrations', requireAuth(['admin']), (req, res) => {
  const body = req.body as Partial<{
    proctoringProvider: AiProviderId;
    proctoringModel: string;
    questionGenProvider: AiProviderId;
    questionGenModel: string;
    essayGradingProvider: AiProviderId;
    essayGradingModel: string;
  }>;
  const routing = updateAiIntegrationConfig(body);
  res.json({ routing });
});

app.post('/api/ai/integrations/secret', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { providerId, apiKey, customBaseUrl } = req.body as {
    providerId?: AiProviderId;
    apiKey?: string;
    customBaseUrl?: string;
  };
  if (!providerId || !apiKey) {
    res.status(400).json({ error: 'Provider AI dan API Key wajib diisi.' });
    return;
  }
  try {
    const state = saveProviderSecret(providerId, apiKey, customBaseUrl);
    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'branding',
      action: `Menyimpan API Key Manual Provider AI (${providerId})`,
      targetLabel: providerId,
    });
    res.json(state);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menyimpan API Key provider AI.',
    });
  }
});

app.delete('/api/ai/integrations/secret/:providerId', requireAuth(['admin']), (req: AuthRequest, res) => {
  const providerId = req.params.providerId as AiProviderId;
  const state = deleteProviderSecret(providerId);
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'branding',
    action: `Menghapus API Key Manual Provider AI (${providerId})`,
    targetLabel: providerId,
  });
  res.json(state);
});

app.post('/api/ai/integrations/test', requireAuth(['admin']), async (req, res) => {
  const { providerId, model } = req.body as { providerId?: AiProviderId; model?: string };
  if (!providerId) {
    res.status(400).json({ error: 'Provider AI wajib dipilih untuk pengujian.' });
    return;
  }
  try {
    const result = await testAiProviderConnection(providerId, model);
    res.json(result);
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi API provider AI.',
    });
  }
});

app.post('/api/integrations/keys', requireAuth(['admin']), (req, res) => {
  const { label, platform } = req.body as { label?: string; platform?: string };
  if (!label || !label.trim()) {
    res.status(400).json({ error: 'Nama integrasi API wajib diisi.' });
    return;
  }

  const rawKey = `nk_api_${crypto.randomBytes(18).toString('hex')}`;
  const id = `key-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO lms_api_keys (id, label, platform, key_prefix, key_hash, created_at, active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).run(
    id,
    label.trim(),
    String(platform || 'Google Sheets / Apps Script'),
    rawKey.slice(0, 14) + '...',
    hashApiKey(rawKey),
    now
  );

  res.status(201).json({
    plainTextKey: rawKey,
    apiKey: {
      id,
      label: label.trim(),
      platform: String(platform || 'Google Sheets / Apps Script'),
      keyPrefix: rawKey.slice(0, 14) + '...',
      createdAt: now,
      active: true,
    },
  });
});

app.delete('/api/integrations/keys/:id', requireAuth(['admin']), (req, res) => {
  db.prepare('DELETE FROM lms_api_keys WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

// ========================
// External Google Sheets / AI Pipeline REST API v1
// ========================
app.get('/api/v1/google/exams', requireLmsApiKey, (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, title, subject, grade_level, target_classes, session_slot, room_assignment, kkm, status, scheduled_at FROM exams'
    )
    .all();
  res.json({ version: '1.0', count: rows.length, exams: rows });
});

app.get('/api/v1/google/results', requireLmsApiKey, (req, res) => {
  const examId = typeof req.query.examId === 'string' ? req.query.examId : '';
  const sql = examId
    ? `SELECT s.id, s.exam_id, e.title as exam_title, e.subject, u.nisn_or_nip as nisn, u.name as student_name,
              u.class_name, s.percentage as score, s.passed_kkm, s.e2ee_verified, s.submitted_at, s.graded_at
       FROM submissions s
       JOIN users u ON u.id = s.student_id
       JOIN exams e ON e.id = s.exam_id
       WHERE s.exam_id = ?`
    : `SELECT s.id, s.exam_id, e.title as exam_title, e.subject, u.nisn_or_nip as nisn, u.name as student_name,
              u.class_name, s.percentage as score, s.passed_kkm, s.e2ee_verified, s.submitted_at, s.graded_at
       FROM submissions s
       JOIN users u ON u.id = s.student_id
       JOIN exams e ON e.id = s.exam_id`;

  const rows = examId ? db.prepare(sql).all(examId) : db.prepare(sql).all();
  res.json({ version: '1.0', count: rows.length, results: rows });
});

// ========================
// Extra Time (Per Peserta & Per Ruang Ujian)
// ========================
app.post('/api/sessions/:id/extra-time', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const sessionId = req.params.id;
  const { minutes, reason } = req.body as { minutes?: number; reason?: string };
  const addMin = Math.floor(Number(minutes || 0));
  if (!Number.isFinite(addMin) || addMin < 1 || addMin > 120) {
    res.status(400).json({ error: 'Tambahan waktu harus antara 1 sampai 120 menit.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(sessionId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Sesi peserta tidak ditemukan.' });
    return;
  }
  if (existing.status === 'submitted' || existing.status === 'graded') {
    res.status(400).json({ error: 'Sesi sudah dikumpulkan. Gunakan menu Susulan/Remedial untuk membuka ulang.' });
    return;
  }

  const now = new Date().toISOString();
  const nextExtra = Number(existing.extra_minutes || 0) + addMin;
  const cleanReason = String(reason || '').trim() || 'Penyesuaian teknis pengawas ruang';

  db.prepare(`
    UPDATE exam_sessions
    SET extra_minutes = ?, last_heartbeat_at = ?,
        last_ai_summary = ?
    WHERE id = ?
  `).run(nextExtra, now, `Tambahan waktu +${addMin} mnt (Total +${nextExtra} mnt) · ${cleanReason}`, sessionId);

  const session = getEnrichedSession(sessionId)!;
  const studentId = String(existing.student_id);
  const examId = String(existing.exam_id);
  const logDesc = `Pengawas (${req.user!.name}) memberi tambahan waktu +${addMin} menit (${cleanReason}).`;

  const logId = `log-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, 'proctor_action', 'info', 'extra_time', ?, 1.0, ?)
  `).run(logId, sessionId, studentId, examId, logDesc, now);

  sendToUser(studentId, 'proctor:command', {
    sessionId,
    command: 'extra_time',
    addedMinutes: addMin,
    totalExtraMinutes: nextExtra,
    message: `Pengawas menambahkan waktu ujian +${addMin} menit (${cleanReason}).`,
  });

  createNotification(
    studentId,
    `Tambahan Waktu Ujian +${addMin} Menit`,
    `Pengawas (${req.user!.name}) menambahkan ${addMin} menit untuk sesi ujian Anda. Alasan: ${cleanReason}.`,
    'proctor_alert',
    { sessionId, examId, addedMinutes: addMin, totalExtraMinutes: nextExtra }
  );

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action: `Tambah Waktu +${addMin} Menit (Individu)`,
    targetLabel: `${session.studentName || studentId} · ${session.examTitle || examId}`,
    details: { sessionId, addedMinutes: addMin, totalExtraMinutes: nextExtra, reason: cleanReason },
  });

  broadcastToRoles(['admin', 'teacher'], 'session:updated', session);
  broadcastToRoles(['admin', 'teacher'], 'proctoring:log', {
    id: logId,
    sessionId,
    studentId,
    studentName: session.studentName,
    examId,
    source: 'proctor_action',
    severity: 'info',
    eventType: 'extra_time',
    description: logDesc,
    confidence: 1.0,
    createdAt: now,
  });

  res.json({ session, addedMinutes: addMin, totalExtraMinutes: nextExtra });
});

app.post('/api/exams/:examId/rooms/extra-time', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const examId = req.params.examId;
  const { roomName, minutes, reason } = req.body as {
    roomName?: string;
    minutes?: number;
    reason?: string;
  };
  const addMin = Math.floor(Number(minutes || 0));
  if (!Number.isFinite(addMin) || addMin < 1 || addMin > 120) {
    res.status(400).json({ error: 'Tambahan waktu harus antara 1 sampai 120 menit.' });
    return;
  }

  const cleanRoom = String(roomName || '').trim();
  const cleanReason = String(reason || '').trim() || 'Penyesuaian teknis ruang ujian';
  const now = new Date().toISOString();

  const whereParts = ["es.status IN ('ready', 'in_progress', 'locked')"];
  const params: unknown[] = [];
  if (examId !== 'all') {
    whereParts.push('es.exam_id = ?');
    params.push(examId);
  }
  if (cleanRoom && cleanRoom !== 'ALL') {
    whereParts.push('u.room = ?');
    params.push(cleanRoom);
  }

  const targets = db
    .prepare(`
      SELECT es.id, es.student_id, es.exam_id, es.extra_minutes, u.room as student_room
      FROM exam_sessions es
      JOIN users u ON u.id = es.student_id
      WHERE ${whereParts.join(' AND ')}
    `)
    .all(...params) as Array<Record<string, unknown>>;

  if (targets.length === 0) {
    res.status(404).json({
      error: 'Tidak ada sesi aktif/terkunci pada ruang ujian tersebut untuk diberi tambahan waktu.',
    });
    return;
  }

  const updateStmt = db.prepare(`
    UPDATE exam_sessions
    SET extra_minutes = ?, last_heartbeat_at = ?, last_ai_summary = ?
    WHERE id = ?
  `);
  const insertLogStmt = db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, 'proctor_action', 'info', 'extra_time', ?, 1.0, ?)
  `);

  const updatedSessions: ExamSession[] = [];
  const runBulk = db.transaction(() => {
    for (const row of targets) {
      const sid = String(row.id);
      const nextExtra = Number(row.extra_minutes || 0) + addMin;
      updateStmt.run(
        nextExtra,
        now,
        `Tambahan waktu ruang +${addMin} mnt (Total +${nextExtra} mnt) · ${cleanReason}`,
        sid
      );
      insertLogStmt.run(
        `log-${crypto.randomUUID().slice(0, 8)}`,
        sid,
        String(row.student_id),
        String(row.exam_id),
        `Tambahan waktu massal ruang (${cleanRoom || 'Semua Ruang'}) +${addMin} menit oleh ${req.user!.name}: ${cleanReason}`,
        now
      );
    }
  });
  runBulk();

  for (const row of targets) {
    const sid = String(row.id);
    const studentId = String(row.student_id);
    const nextExtra = Number(row.extra_minutes || 0) + addMin;
    sendToUser(studentId, 'proctor:command', {
      sessionId: sid,
      command: 'extra_time',
      addedMinutes: addMin,
      totalExtraMinutes: nextExtra,
      message: `Pengawas menambahkan waktu ruang (${cleanRoom || 'Semua Ruang'}) +${addMin} menit (${cleanReason}).`,
    });
    const enriched = getEnrichedSession(sid);
    if (enriched) {
      updatedSessions.push(enriched);
      broadcastToRoles(['admin', 'teacher'], 'session:updated', enriched);
    }
  }

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'proctoring',
    action: `Tambah Waktu Massal +${addMin} Menit`,
    targetLabel: `${cleanRoom && cleanRoom !== 'ALL' ? cleanRoom : 'Semua Ruang'} (${targets.length} peserta)`,
    details: { examId, roomName: cleanRoom || 'ALL', addedMinutes: addMin, affectedCount: targets.length, reason: cleanReason },
  });

  res.json({ updatedCount: updatedSessions.length, sessions: updatedSessions });
});

// ========================
// Ujian Susulan & Remedial Otomatis
// ========================
app.get('/api/exams/:examId/followup-candidates', requireAuth(['admin', 'teacher']), (req, res) => {
  const examId = req.params.examId;
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const kkm = Number(examRow.kkm || 75);
  const gradeLevel = String(examRow.grade_level || '');
  const targetClasses = String(examRow.target_classes || '');

  const allStudents = db
    .prepare("SELECT * FROM users WHERE role = 'student' ORDER BY class_name ASC, name ASC")
    .all() as Array<Record<string, unknown>>;

  const eligibleStudents = allStudents.filter((u) =>
    isStudentEligibleForExam(String(u.class_name || ''), gradeLevel, targetClasses)
  );

  const sessionRows = db
    .prepare('SELECT * FROM exam_sessions WHERE exam_id = ?')
    .all(examId) as Array<Record<string, unknown>>;
  const sessionByStudent = new Map<string, Record<string, unknown>>();
  for (const s of sessionRows) {
    sessionByStudent.set(String(s.student_id), s);
  }

  const subRows = db
    .prepare('SELECT * FROM submissions WHERE exam_id = ?')
    .all(examId) as Array<Record<string, unknown>>;
  const subByStudent = new Map<string, Record<string, unknown>>();
  for (const sub of subRows) {
    subByStudent.set(String(sub.student_id), sub);
  }

  const candidates = [];
  let passedCount = 0;

  for (const stu of eligibleStudents) {
    const studentId = String(stu.id);
    const sess = sessionByStudent.get(studentId);
    const sub = subByStudent.get(studentId);

    if (sub) {
      const score = Number(sub.percentage || 0);
      if (score >= kkm) {
        passedCount++;
      } else {
        candidates.push({
          studentId,
          studentName: String(stu.name),
          nisnOrNip: String(stu.nisn_or_nip || stu.username),
          className: String(stu.class_name || ''),
          room: String(stu.room || 'Ruang Ujian 01'),
          category: 'remedial' as const,
          currentStatus: (String(sess?.status || 'graded') as 'submitted' | 'graded'),
          currentScore: score,
          kkm,
          attemptNumber: Number(sub.attempt_number || sess?.attempt_number || 1),
          attemptType: (String(sub.attempt_type || sess?.attempt_type || 'reguler') as AttemptType),
          alreadyAssignedFollowup: false,
          followupNote: String(sess?.followup_note || ''),
          submittedAt: String(sub.submitted_at || ''),
        });
      }
    } else {
      const sessStatus = sess
        ? (String(sess.status) as 'in_progress' | 'locked' | 'submitted' | 'graded')
        : 'not_started';
      const attemptType = (String(sess?.attempt_type || 'reguler') as AttemptType);
      const isRemedialQueued = attemptType === 'remedial';
      const isAssigned =
        Boolean(sess) &&
        (attemptType === 'susulan' || attemptType === 'remedial') &&
        (String(sess?.status) === 'ready' || String(sess?.status) === 'in_progress');
      const prevBest =
        sess?.previous_best_score !== null && sess?.previous_best_score !== undefined
          ? Number(sess.previous_best_score)
          : null;

      candidates.push({
        studentId,
        studentName: String(stu.name),
        nisnOrNip: String(stu.nisn_or_nip || stu.username),
        className: String(stu.class_name || ''),
        room: String(stu.room || 'Ruang Ujian 01'),
        category: isRemedialQueued ? ('remedial' as const) : ('susulan' as const),
        currentStatus: sessStatus === 'submitted' || sessStatus === 'graded' ? sessStatus : (sess ? (String(sess.status) === 'ready' ? 'not_started' : sessStatus) : 'not_started'),
        currentScore: prevBest,
        kkm,
        attemptNumber: Number(sess?.attempt_number || 0),
        attemptType,
        alreadyAssignedFollowup: isAssigned,
        followupNote: String(sess?.followup_note || ''),
        submittedAt: null,
      });
    }
  }

  res.json({
    exam: mapExamRow(examRow),
    summary: {
      totalEligible: eligibleStudents.length,
      passedCount,
      susulanCount: candidates.filter((c) => c.category === 'susulan').length,
      remedialCount: candidates.filter((c) => c.category === 'remedial').length,
      assignedActiveCount: candidates.filter((c) => c.alreadyAssignedFollowup).length,
    },
    candidates,
  });
});

app.post('/api/exams/:examId/assign-followup', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const examId = req.params.examId;
  const { studentIds, attemptType, remedialPolicy, extraMinutes, note } = req.body as {
    studentIds?: string[];
    attemptType?: 'susulan' | 'remedial';
    remedialPolicy?: RemedialPolicy;
    extraMinutes?: number;
    note?: string;
  };

  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu peserta untuk ujian susulan/remedial.' });
    return;
  }

  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const validType: 'susulan' | 'remedial' = attemptType === 'remedial' ? 'remedial' : 'susulan';
  const validPolicy: RemedialPolicy =
    remedialPolicy === 'kkm_cap' || remedialPolicy === 'latest_score'
      ? remedialPolicy
      : 'best_score';
  const cleanExtra = Math.max(0, Math.min(120, Math.floor(Number(extraMinutes || 0))));
  const cleanNote =
    String(note || '').trim() ||
    (validType === 'remedial' ? 'Kesempatan remedial di bawah KKM' : 'Penjadwalan ujian susulan');

  const questionCountRow = db
    .prepare('SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0')
    .get(examId) as { c: number };
  const totalQuestions = Number(questionCountRow.c || 0);
  const now = new Date().toISOString();

  const assignedNames: string[] = [];

  const tx = db.transaction(() => {
    for (const sid of studentIds) {
      const stu = db
        .prepare("SELECT id, name FROM users WHERE id = ? AND role = 'student'")
        .get(String(sid)) as { id: string; name: string } | undefined;
      if (!stu) continue;

      const existingSess = db
        .prepare('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?')
        .get(examId, stu.id) as Record<string, unknown> | undefined;
      const existingSub = db
        .prepare('SELECT * FROM submissions WHERE exam_id = ? AND student_id = ?')
        .get(examId, stu.id) as Record<string, unknown> | undefined;

      let previousBestScore: number | null =
        existingSess?.previous_best_score !== null && existingSess?.previous_best_score !== undefined
          ? Number(existingSess.previous_best_score)
          : null;
      let nextAttemptNumber = existingSess ? Number(existingSess.attempt_number || 1) : 1;

      if (existingSub) {
        const subPct = Number(existingSub.percentage || 0);
        previousBestScore = previousBestScore !== null ? Math.max(previousBestScore, subPct) : subPct;
        const prevAttemptNum = Number(existingSub.attempt_number || nextAttemptNumber || 1);

        // Archive previous submission if not yet recorded for that attempt
        const alreadyArchived = db
          .prepare(
            'SELECT 1 FROM submission_attempts WHERE exam_id = ? AND student_id = ? AND attempt_number = ?'
          )
          .get(examId, stu.id, prevAttemptNum);
        if (!alreadyArchived) {
          db.prepare(`
            INSERT INTO submission_attempts (
              id, exam_id, student_id, attempt_number, attempt_type, remedial_policy,
              objective_score, essay_score, total_score, max_score, raw_percentage, final_percentage, passed_kkm, submitted_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `att-${crypto.randomUUID().slice(0, 8)}`,
            examId,
            stu.id,
            prevAttemptNum,
            String(existingSub.attempt_type || 'reguler'),
            String(existingSub.remedial_policy || 'best_score'),
            Number(existingSub.objective_score || 0),
            Number(existingSub.essay_score || 0),
            Number(existingSub.total_score || 0),
            Number(existingSub.max_score || 100),
            Number(existingSub.raw_percentage ?? existingSub.percentage ?? 0),
            subPct,
            Number(existingSub.passed_kkm || 0),
            String(existingSub.submitted_at || now)
          );
        }

        // Remove active submission so student can submit the remedial attempt cleanly
        db.prepare('DELETE FROM submissions WHERE id = ?').run(String(existingSub.id));
        nextAttemptNumber = prevAttemptNum + 1;
      } else if (existingSess) {
        nextAttemptNumber = Math.max(1, Number(existingSess.attempt_number || 1));
      }

      if (existingSess) {
        db.prepare(`
          UPDATE exam_sessions
          SET status = 'ready', answered_count = 0, total_questions = ?, violations_count = 0,
              integrity_score = 100, locked_at = NULL, started_at = NULL, submitted_at = NULL,
              last_heartbeat_at = ?, last_ai_summary = ?, extra_minutes = ?,
              attempt_type = ?, attempt_number = ?, remedial_policy = ?,
              previous_best_score = ?, followup_note = ?
          WHERE id = ?
        `).run(
          totalQuestions,
          now,
          `Akses ${validType === 'remedial' ? 'Remedial' : 'Susulan'} dibuka oleh ${req.user!.name}`,
          cleanExtra,
          validType,
          nextAttemptNumber,
          validPolicy,
          previousBestScore,
          cleanNote,
          String(existingSess.id)
        );
      } else {
        const newSessionId = `ses-${crypto.randomUUID().slice(0, 8)}`;
        db.prepare(`
          INSERT INTO exam_sessions (
            id, exam_id, student_id, status, answered_count, total_questions, violations_count,
            max_violations, integrity_score, device_info, last_heartbeat_at, started_at, last_ai_summary,
            sync_status, extra_minutes, attempt_type, attempt_number, remedial_policy, previous_best_score, followup_note
          ) VALUES (?, ?, ?, 'ready', 0, ?, 0, ?, 100, 'Menunggu Login', ?, NULL, ?, 'synced', ?, ?, ?, ?, ?, ?)
        `).run(
          newSessionId,
          examId,
          stu.id,
          totalQuestions,
          Number(examRow.max_violations || 3),
          now,
          `Akses ${validType === 'remedial' ? 'Remedial' : 'Susulan'} dibuka oleh ${req.user!.name}`,
          cleanExtra,
          validType,
          nextAttemptNumber,
          validPolicy,
          previousBestScore,
          cleanNote
        );
      }

      assignedNames.push(stu.name);

      const policyLabel =
        validPolicy === 'kkm_cap'
          ? `Maksimal KKM (${Number(examRow.kkm || 75)})`
          : validPolicy === 'latest_score'
            ? 'Nilai Terakhir'
            : 'Nilai Terbaik';

      createNotification(
        stu.id,
        validType === 'remedial'
          ? `Akses Ujian Remedial Dibuka: ${String(examRow.subject)}`
          : `Akses Ujian Susulan Dibuka: ${String(examRow.subject)}`,
        `Panitia (${req.user!.name}) membuka kesempatan ${validType === 'remedial' ? `remedial (kebijakan: ${policyLabel})` : 'ujian susulan'} untuk "${String(examRow.title)}". Catatan: ${cleanNote}.`,
        'system',
        { examId, attemptType: validType, remedialPolicy: validPolicy, extraMinutes: cleanExtra }
      );
    }
  });

  tx();

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'followup',
    action: validType === 'remedial' ? 'Membuka Akses Remedial Otomatis' : 'Membuka Akses Ujian Susulan',
    targetLabel: `${String(examRow.title)} (${assignedNames.length} siswa)`,
    details: {
      examId,
      attemptType: validType,
      remedialPolicy: validPolicy,
      extraMinutes: cleanExtra,
      studentCount: assignedNames.length,
      note: cleanNote,
    },
  });

  res.json({
    assignedCount: assignedNames.length,
    attemptType: validType,
    remedialPolicy: validPolicy,
  });
});

app.get('/api/student/followups', requireAuth(['student']), (req: AuthRequest, res) => {
  const rows = db
    .prepare(`
      SELECT es.*, e.title as exam_title, e.subject as exam_subject
      FROM exam_sessions es
      JOIN exams e ON e.id = es.exam_id
      WHERE es.student_id = ?
        AND es.attempt_type IN ('susulan', 'remedial')
        AND es.status IN ('ready', 'in_progress', 'locked')
      ORDER BY es.last_heartbeat_at DESC
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const followups = rows.map((r) => ({
    examId: String(r.exam_id),
    examTitle: String(r.exam_title),
    examSubject: String(r.exam_subject),
    attemptType: String(r.attempt_type) as AttemptType,
    attemptNumber: Number(r.attempt_number || 1),
    remedialPolicy: String(r.remedial_policy || 'best_score') as RemedialPolicy,
    previousBestScore:
      r.previous_best_score !== null && r.previous_best_score !== undefined
        ? Number(r.previous_best_score)
        : null,
    followupNote: String(r.followup_note || ''),
    extraMinutes: Number(r.extra_minutes || 0),
    status: String(r.status) as ExamSession['status'],
  }));

  res.json({ followups });
});

// ========================
// Controlled Student Review Policy & Submission Review
// ========================
app.patch('/api/exams/:examId/review-policy', requireAuth(['admin', 'teacher']), (req: AuthRequest, res) => {
  const examId = req.params.examId;
  const existing = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const { allowStudentReview, showCorrectAnswers, showScoreToStudent } = req.body as {
    allowStudentReview?: boolean;
    showCorrectAnswers?: boolean;
    showScoreToStudent?: boolean;
  };
  const nextAllow =
    allowStudentReview === undefined ? Boolean(existing.allow_student_review) : Boolean(allowStudentReview);
  const nextShowCorrect =
    showCorrectAnswers === undefined
      ? existing.show_correct_answers === undefined
        ? true
        : Boolean(existing.show_correct_answers)
      : Boolean(showCorrectAnswers);
  const nextShowScore =
    showScoreToStudent === undefined
      ? existing.show_score_to_student === undefined
        ? true
        : Boolean(existing.show_score_to_student)
      : Boolean(showScoreToStudent);

  db.prepare(`
    UPDATE exams SET allow_student_review = ?, show_correct_answers = ?, show_score_to_student = ? WHERE id = ?
  `).run(nextAllow ? 1 : 0, nextShowCorrect ? 1 : 0, nextShowScore ? 1 : 0, examId);

  const updated = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>;
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0')
    .get(examId) as { c: number };
  const exam = mapExamRow(updated, countRow.c);

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'exam',
    action: 'Mengubah Kebijakan Tampilan Nilai & Pembahasan Siswa',
    targetLabel: `${exam.title} (${exam.subject})`,
    details: { examId, allowStudentReview: nextAllow, showCorrectAnswers: nextShowCorrect, showScoreToStudent: nextShowScore },
  });

  res.json({ exam });
});

app.get('/api/exams/:examId/leaderboard', requireAuth(['admin', 'teacher', 'student']), (req: AuthRequest, res) => {
  const examId = req.params.examId;
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }
  const showLeaderboard = Boolean(examRow.show_leaderboard);
  if (req.user!.role === 'student' && !showLeaderboard) {
    res.status(403).json({ error: 'Leaderboard tidak diaktifkan untuk ujian ini.' });
    return;
  }

  const rows = db
    .prepare(`
      SELECT s.student_id, s.percentage AS final_score, s.passed_kkm, s.submitted_at,
             u.name AS student_name, u.class_name AS student_class, u.room AS student_room
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      WHERE s.exam_id = ?
      ORDER BY s.percentage DESC, s.submitted_at ASC
      LIMIT 100
    `)
    .all(examId) as Array<Record<string, unknown>>;

  const entries = rows.map((r, idx) => ({
    rank: idx + 1,
    studentId: String(r.student_id),
    studentName: String(r.student_name || 'Peserta'),
    studentClass: String(r.student_class || ''),
    studentRoom: String(r.student_room || ''),
    finalScore: Number(r.final_score || 0),
    passedKkm: Boolean(r.passed_kkm),
    submittedAt: String(r.submitted_at || ''),
    isMe: String(r.student_id) === req.user!.id,
  }));

  res.json({
    examId,
    examTitle: String(examRow.title),
    examSubject: String(examRow.subject),
    gradeLevel: String(examRow.grade_level),
    showLeaderboard,
    entries,
  });
});

app.post('/api/admin/leaderboard-page', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { enabled } = req.body as { enabled?: boolean };
  const current = getSchoolBranding();
  const next: SchoolBranding = {
    ...current,
    leaderboardPageEnabled: enabled === true,
  };
  saveSchoolBranding(next);
  const resolved = getSchoolBranding();
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'branding',
    action: resolved.leaderboardPageEnabled
      ? 'Mengaktifkan Halaman Leaderboard Tryout Publik'
      : 'Menonaktifkan Halaman Leaderboard Tryout Publik',
    targetLabel: 'Halaman Leaderboard',
    details: { leaderboardPageEnabled: resolved.leaderboardPageEnabled },
  });
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', resolved);
  res.json({ branding: resolved });
});

app.get('/api/leaderboard/public', (req, res) => {
  const branding = getSchoolBranding();
  if (branding.leaderboardPageEnabled === false) {
    res.json({
      enabled: false,
      exams: [],
      selectedExamId: null,
      exam: null,
      entries: [],
    });
    return;
  }

  const publicExams = db
    .prepare(`
      SELECT id, title, subject, grade_level, kkm, scheduled_at, status
      FROM exams
      WHERE archived = 0 AND show_leaderboard = 1
      ORDER BY scheduled_at DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const requestedId = String(req.query.examId || '').trim();
  const selectedRow =
    (requestedId ? publicExams.find((e) => String(e.id) === requestedId) : undefined) ||
    publicExams[0];

  if (!selectedRow) {
    res.json({
      enabled: true,
      exams: [],
      selectedExamId: null,
      exam: null,
      entries: [],
    });
    return;
  }

  const examId = String(selectedRow.id);
  const rows = db
    .prepare(`
      SELECT s.student_id, s.percentage AS final_score, s.passed_kkm, s.submitted_at,
             u.name AS student_name, u.class_name AS student_class, u.room AS student_room
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      WHERE s.exam_id = ?
      ORDER BY s.percentage DESC, s.submitted_at ASC
      LIMIT 100
    `)
    .all(examId) as Array<Record<string, unknown>>;

  res.json({
    enabled: true,
    exams: publicExams.map((e) => ({
      id: String(e.id),
      title: String(e.title),
      subject: String(e.subject),
      gradeLevel: String(e.grade_level),
      kkm: Number(e.kkm || 75),
      status: String(e.status || 'active'),
    })),
    selectedExamId: examId,
    exam: {
      id: examId,
      title: String(selectedRow.title),
      subject: String(selectedRow.subject),
      gradeLevel: String(selectedRow.grade_level),
      kkm: Number(selectedRow.kkm || 75),
    },
    entries: rows.map((r, idx) => ({
      rank: idx + 1,
      studentId: String(r.student_id),
      studentName: String(r.student_name || 'Peserta'),
      studentClass: String(r.student_class || ''),
      studentRoom: String(r.student_room || ''),
      finalScore: Number(r.final_score || 0),
      passedKkm: Boolean(r.passed_kkm),
      submittedAt: String(r.submitted_at || ''),
    })),
  });
});

app.get('/api/submissions/:id/review', requireAuth(), (req: AuthRequest, res) => {
  const submissionId = req.params.id;
  const subRow = db
    .prepare(`
      SELECT s.*, u.name as student_name, u.class_name as student_class, u.nisn_or_nip as student_nisn,
             e.title as exam_title, e.subject as exam_subject, e.kkm as exam_kkm,
             e.allow_student_review as allow_student_review, e.show_correct_answers as show_correct_answers
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      JOIN exams e ON e.id = s.exam_id
      WHERE s.id = ?
    `)
    .get(submissionId) as Record<string, unknown> | undefined;

  if (!subRow) {
    res.status(404).json({ error: 'Data hasil ujian tidak ditemukan.' });
    return;
  }

  const isStaff = req.user!.role === 'admin' || req.user!.role === 'teacher';
  if (!isStaff) {
    if (String(subRow.student_id) !== req.user!.id) {
      res.status(403).json({ error: 'Anda tidak berhak melihat pembahasan milik peserta lain.' });
      return;
    }
    if (!Boolean(subRow.allow_student_review)) {
      res.status(403).json({
        error: 'Pembahasan soal belum dibuka oleh panitia atau guru pengampu untuk ujian ini.',
      });
      return;
    }
  }

  const showCorrect = isStaff
    ? true
    : subRow.show_correct_answers === undefined
      ? true
      : Boolean(subRow.show_correct_answers);

  const questionRows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(String(subRow.exam_id)) as Array<Record<string, unknown>>;
  const answers = JSON.parse(String(subRow.answers_json || '{}')) as Record<string, unknown>;
  const itemScores = JSON.parse(String(subRow.item_scores_json || '{}')) as Record<string, number>;

  const items = questionRows.map((qr) => {
    const q = mapQuestionRow(qr, showCorrect);
    return {
      questionId: q.id,
      orderIndex: q.orderIndex,
      type: q.type,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      topic: q.topic,
      points: q.points,
      earnedPoints: Number(itemScores[q.id] || 0),
      options: q.options,
      statements: q.statements,
      matchingPairs: q.matchingPairs,
      studentAnswer: answers[q.id] ?? null,
      correctAnswer: showCorrect ? q.correctAnswer : undefined,
      rubric: showCorrect ? q.rubric : undefined,
    };
  });

  res.json({
    review: {
      submission: {
        id: String(subRow.id),
        sessionId: String(subRow.session_id),
        examId: String(subRow.exam_id),
        examTitle: String(subRow.exam_title),
        examSubject: String(subRow.exam_subject),
        examKkm: Number(subRow.exam_kkm),
        studentId: String(subRow.student_id),
        studentName: String(subRow.student_name),
        studentClass: String(subRow.student_class),
        studentNisn: String(subRow.student_nisn),
        answers,
        itemScores,
        objectiveScore: Number(subRow.objective_score),
        essayScore: Number(subRow.essay_score),
        totalScore: Number(subRow.total_score),
        maxScore: Number(subRow.max_score),
        percentage: Number(subRow.percentage),
        passedKkm: Boolean(subRow.passed_kkm),
        e2eeVerified: Boolean(subRow.e2ee_verified),
        e2eeDigest: String(subRow.e2ee_digest),
        teacherFeedback: String(subRow.teacher_feedback || ''),
        essayGraded: Boolean(subRow.essay_graded),
        syncedFromOffline: Boolean(subRow.synced_from_offline),
        submittedAt: String(subRow.submitted_at),
        gradedAt: subRow.graded_at ? String(subRow.graded_at) : null,
        allowStudentReview: Boolean(subRow.allow_student_review),
        showCorrectAnswers: showCorrect,
        attemptType: (String(subRow.attempt_type || 'reguler') as AttemptType) || 'reguler',
        attemptNumber: Number(subRow.attempt_number || 1),
        rawPercentage:
          subRow.raw_percentage !== null && subRow.raw_percentage !== undefined
            ? Number(subRow.raw_percentage)
            : null,
        remedialPolicy: (String(subRow.remedial_policy || 'best_score') as RemedialPolicy) || 'best_score',
      },
      examTitle: String(subRow.exam_title),
      examSubject: String(subRow.exam_subject),
      examKkm: Number(subRow.exam_kkm),
      showCorrectAnswers: showCorrect,
      items,
    },
  });
});

// ========================
// Leger Nilai Gabungan (DKN) Lintas Mapel
// ========================
app.get('/api/analytics/leger', requireAuth(['admin', 'teacher']), (req, res) => {
  const gradeFilter = typeof req.query.gradeLevel === 'string' ? req.query.gradeLevel : 'all';
  const classFilter = typeof req.query.className === 'string' ? req.query.className : 'all';
  const examIdsParam = typeof req.query.examIds === 'string' ? req.query.examIds.trim() : '';
  const requestedExamIds = examIdsParam
    ? examIdsParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const allStudents = db
    .prepare("SELECT * FROM users WHERE role = 'student' ORDER BY class_name ASC, name ASC")
    .all() as Array<Record<string, unknown>>;

  const availableClasses = Array.from(
    new Set(allStudents.map((s) => String(s.class_name || '')).filter(Boolean))
  ).sort();

  const filteredStudents = allStudents.filter((s) => {
    const cls = String(s.class_name || '');
    if (classFilter !== 'all' && cls !== classFilter) return false;
    if (gradeFilter !== 'all' && !isStudentEligibleForExam(cls, gradeFilter, '')) return false;
    return true;
  });

  const allExamRows = db
    .prepare('SELECT * FROM exams WHERE COALESCE(archived, 0) = 0 ORDER BY scheduled_at DESC')
    .all() as Array<Record<string, unknown>>;

  const availableExams: LegerExamColumn[] = allExamRows
    .filter((e) => {
      if (gradeFilter !== 'all' && String(e.grade_level) !== gradeFilter) return false;
      if (classFilter !== 'all') {
        return isStudentEligibleForExam(
          classFilter,
          String(e.grade_level || ''),
          String(e.target_classes || '')
        );
      }
      return true;
    })
    .map((e) => ({
      examId: String(e.id),
      title: String(e.title),
      subject: String(e.subject),
      gradeLevel: String(e.grade_level),
      kkm: Number(e.kkm || 75),
      scheduledAt: String(e.scheduled_at),
      allowStudentReview: Boolean(e.allow_student_review),
    }));

  const selectedExams =
    requestedExamIds.length > 0
      ? availableExams.filter((ex) => requestedExamIds.includes(ex.examId))
      : availableExams;

  const allSubs = db
    .prepare('SELECT * FROM submissions')
    .all() as Array<Record<string, unknown>>;
  const subIndex = new Map<string, Record<string, unknown>>();
  for (const sub of allSubs) {
    subIndex.set(`${String(sub.student_id)}::${String(sub.exam_id)}`, sub);
  }

  const rawRows: LegerStudentRow[] = filteredStudents.map((stu) => {
    const studentId = String(stu.id);
    const scores: Record<string, LegerStudentScoreCell> = {};
    let completedExams = 0;
    let passedCount = 0;
    let remedialCount = 0;
    let totalScore = 0;

    for (const ex of selectedExams) {
      const sub = subIndex.get(`${studentId}::${ex.examId}`);
      if (!sub) {
        scores[ex.examId] = {
          examId: ex.examId,
          score: null,
          passedKkm: false,
          status: 'not_taken',
          attemptType: 'reguler',
          attemptNumber: 0,
        };
      } else {
        const pct = Math.round(Number(sub.percentage || 0) * 10) / 10;
        const passed = pct >= ex.kkm;
        completedExams++;
        totalScore += pct;
        if (passed) passedCount++;
        else remedialCount++;

        scores[ex.examId] = {
          examId: ex.examId,
          score: pct,
          passedKkm: passed,
          status: Boolean(sub.essay_graded) ? 'graded' : 'pending_essay',
          attemptType: (String(sub.attempt_type || 'reguler') as AttemptType) || 'reguler',
          attemptNumber: Number(sub.attempt_number || 1),
        };
      }
    }

    const averageScore =
      completedExams > 0 ? Math.round((totalScore / completedExams) * 10) / 10 : 0;

    return {
      rank: 0,
      studentId,
      nisnOrNip: String(stu.nisn_or_nip || stu.username),
      studentName: String(stu.name),
      className: String(stu.class_name || ''),
      room: String(stu.room || ''),
      scores,
      completedExams,
      passedCount,
      remedialCount,
      totalScore: Math.round(totalScore * 10) / 10,
      averageScore,
    };
  });

  // Dense ranking by averageScore descending, then totalScore descending
  const ranked = [...rawRows].sort(
    (a, b) => b.averageScore - a.averageScore || b.totalScore - a.totalScore || a.studentName.localeCompare(b.studentName)
  );
  let lastAvg = -1;
  let currentRank = 0;
  ranked.forEach((row, idx) => {
    if (row.completedExams === 0) {
      row.rank = 0;
      return;
    }
    if (row.averageScore !== lastAvg) {
      currentRank = idx + 1;
      lastAvg = row.averageScore;
    }
    row.rank = currentRank;
  });

  const activeRows = ranked.filter((r) => r.completedExams > 0);
  const classAverage =
    activeRows.length > 0
      ? Math.round(
          (activeRows.reduce((acc, r) => acc + r.averageScore, 0) / activeRows.length) * 10
        ) / 10
      : 0;
  const highestAverage = activeRows.length > 0 ? Math.max(...activeRows.map((r) => r.averageScore)) : 0;
  const lowestAverage = activeRows.length > 0 ? Math.min(...activeRows.map((r) => r.averageScore)) : 0;
  const totalCellsCompleted = ranked.reduce((acc, r) => acc + r.completedExams, 0);
  const totalCellsPassed = ranked.reduce((acc, r) => acc + r.passedCount, 0);
  const overallPassRate =
    totalCellsCompleted > 0 ? Math.round((totalCellsPassed / totalCellsCompleted) * 100) : 0;

  res.json({
    leger: {
      classFilter,
      gradeFilter,
      availableClasses,
      availableExams,
      selectedExams,
      rows: ranked,
      summary: {
        totalStudents: ranked.length,
        classAverage,
        highestAverage,
        lowestAverage,
        overallPassRate,
      },
    },
  });
});

// ========================
// Admin Backup/Restore & Committee Audit Logs
// ========================
app.get('/api/admin/backup/overview', requireAuth(['admin']), (_req, res) => {
  const branding = getSchoolBranding();
  res.json({ overview: getBackupOverview(branding.schoolName) });
});

app.get('/api/admin/maintenance/snapshots/summary', requireAuth(['admin']), (_req, res) => {
  const sessionAgg = db
    .prepare(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(last_snapshot)), 0) AS bytes FROM exam_sessions WHERE last_snapshot IS NOT NULL AND last_snapshot != ''"
    )
    .get() as { cnt?: number; bytes?: number } | undefined;

  const logAgg = db
    .prepare(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(LENGTH(snapshot_data_url)), 0) AS bytes FROM proctoring_logs WHERE snapshot_data_url IS NOT NULL AND snapshot_data_url != ''"
    )
    .get() as { cnt?: number; bytes?: number } | undefined;

  const sessionSnapshotsCount = Number(sessionAgg?.cnt || 0);
  const sessionSnapshotsBytes = Number(sessionAgg?.bytes || 0);
  const logSnapshotsCount = Number(logAgg?.cnt || 0);
  const logSnapshotsBytes = Number(logAgg?.bytes || 0);

  res.json({
    summary: {
      sessionSnapshotsCount,
      sessionSnapshotsBytes,
      logSnapshotsCount,
      logSnapshotsBytes,
      totalCount: sessionSnapshotsCount + logSnapshotsCount,
      totalBytes: sessionSnapshotsBytes + logSnapshotsBytes,
    },
  });
});

app.get('/api/admin/maintenance/snapshots/export', requireAuth(['admin']), (req: AuthRequest, res) => {
  const sessionRows = db
    .prepare(
      `SELECT es.id, es.exam_id, es.student_id, es.status, es.last_heartbeat_at, es.last_snapshot,
              u.name AS student_name, u.class_name AS student_class, u.nisn_or_nip AS student_nisn,
              e.title AS exam_title
       FROM exam_sessions es
       JOIN users u ON u.id = es.student_id
       JOIN exams e ON e.id = es.exam_id
       WHERE es.last_snapshot IS NOT NULL AND es.last_snapshot != ''
       ORDER BY es.last_heartbeat_at DESC
       LIMIT 2500`
    )
    .all() as Array<Record<string, unknown>>;

  const logRows = db
    .prepare(
      `SELECT l.id, l.exam_id, l.student_id, l.event_type, l.severity, l.description, l.created_at, l.snapshot_data_url,
              u.name AS student_name, u.class_name AS student_class, u.nisn_or_nip AS student_nisn,
              e.title AS exam_title
       FROM proctoring_logs l
       JOIN users u ON u.id = l.student_id
       JOIN exams e ON e.id = l.exam_id
       WHERE l.snapshot_data_url IS NOT NULL AND l.snapshot_data_url != ''
       ORDER BY l.created_at DESC
       LIMIT 2500`
    )
    .all() as Array<Record<string, unknown>>;

  const items = [
    ...sessionRows.map((r) => ({
      source: 'session' as const,
      id: String(r.id),
      examTitle: String(r.exam_title),
      studentName: String(r.student_name),
      studentClass: String(r.student_class || ''),
      studentNisn: String(r.student_nisn || ''),
      statusOrEvent: String(r.status || ''),
      capturedAt: String(r.last_heartbeat_at || ''),
      dataUrl: String(r.last_snapshot || ''),
    })),
    ...logRows.map((r) => ({
      source: 'proctoring_log' as const,
      id: String(r.id),
      examTitle: String(r.exam_title),
      studentName: String(r.student_name),
      studentClass: String(r.student_class || ''),
      studentNisn: String(r.student_nisn || ''),
      statusOrEvent: `${String(r.severity || '')}_${String(r.event_type || '')}`,
      capturedAt: String(r.created_at || ''),
      dataUrl: String(r.snapshot_data_url || ''),
    })),
  ];

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'backup',
    action: 'Mengunduh Arsip Snapshot Kamera Proctoring',
    targetLabel: `${items.length} snapshot`,
    details: { sessionCount: sessionRows.length, logCount: logRows.length },
  });

  res.json({
    exportedAt: new Date().toISOString(),
    items,
  });
});

app.post('/api/admin/maintenance/optimize', requireAuth(['admin']), (req: AuthRequest, res) => {
  const mode = req.body?.mode === 'all' ? 'all' : 'old';
  const retainDays = Math.max(0, Math.min(365, Math.floor(Number(req.body?.retainDays ?? 7))));
  const cutoffIso = new Date(Date.now() - retainDays * 24 * 60 * 60 * 1000).toISOString();

  const clearedSessionSnapshots =
    mode === 'all'
      ? db
          .prepare(
            "UPDATE exam_sessions SET last_snapshot = NULL WHERE last_snapshot IS NOT NULL AND last_snapshot != ''"
          )
          .run().changes
      : db
          .prepare(
            "UPDATE exam_sessions SET last_snapshot = NULL WHERE status = 'submitted' AND last_snapshot IS NOT NULL"
          )
          .run().changes;

  const clearedLogSnapshots =
    mode === 'all'
      ? db
          .prepare(
            "UPDATE proctoring_logs SET snapshot_data_url = NULL WHERE snapshot_data_url IS NOT NULL AND snapshot_data_url != ''"
          )
          .run().changes
      : db
          .prepare(
            'UPDATE proctoring_logs SET snapshot_data_url = NULL WHERE snapshot_data_url IS NOT NULL AND created_at < ?'
          )
          .run(cutoffIso).changes;

  db.pragma('wal_checkpoint(TRUNCATE)');
  db.pragma('optimize');

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'backup',
    action:
      mode === 'all'
        ? 'Menghapus Seluruh Snapshot Kamera & Optimasi Database'
        : 'Optimasi Database & Pembersihan Snapshot Proctoring',
    targetLabel: mode === 'all' ? 'Semua Snapshot' : `Retensi ${retainDays} hari`,
    details: { mode, clearedSessionSnapshots, clearedLogSnapshots },
  });

  res.json({
    ok: true,
    mode,
    clearedSessionSnapshots,
    clearedLogSnapshots,
  });
});

app.get('/api/admin/backup/export', requireAuth(['admin']), (req: AuthRequest, res) => {
  const branding = getSchoolBranding();
  const archive = buildSchoolBackupArchive(branding.schoolName);
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'backup',
    action: 'Mengunduh Cadangan Data Sekolah (.json)',
    targetLabel: branding.schoolName,
    details: { checksumPrefix: archive.checksum.slice(0, 12), users: archive.tables.users.length, exams: archive.tables.exams.length },
  });
  res.json({ archive });
});

app.post('/api/admin/backup/validate', requireAuth(['admin']), (req, res) => {
  const { archive } = req.body as { archive?: unknown };
  const result = validateSchoolBackupArchive(archive);
  res.json({ preview: result.preview });
});

app.post('/api/admin/backup/restore', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { archive, confirmPhrase } = req.body as {
    archive?: unknown;
    confirmPhrase?: string;
  };
  if (String(confirmPhrase || '').trim().toUpperCase() !== 'PULIHKAN DATA') {
    res.status(400).json({
      error: 'Konfirmasi keamanan tidak cocok. Ketik tepat "PULIHKAN DATA" untuk melanjutkan.',
    });
    return;
  }

  const validation = validateSchoolBackupArchive(archive);
  if (!validation.preview.valid || !validation.archive) {
    res.status(400).json({
      error: validation.preview.warnings[0] || 'Berkas cadangan tidak valid atau checksum rusak.',
      preview: validation.preview,
    });
    return;
  }

  const currentBranding = getSchoolBranding();
  const { restoredCounts, restoredAt } = restoreSchoolBackupArchive(
    validation.archive,
    currentBranding.schoolName
  );

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'backup',
    action: 'Memulihkan Database Sekolah dari Arsip Backup',
    targetLabel: validation.archive.schoolName,
    details: {
      exportedAt: validation.archive.exportedAt,
      checksumPrefix: validation.archive.checksum.slice(0, 12),
      restoredCounts,
    },
  });

  const nextBranding = getSchoolBranding();
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', nextBranding);

  res.json({
    restored: true,
    restoredAt,
    restoredCounts,
    overview: getBackupOverview(nextBranding.schoolName),
    branding: nextBranding,
  });
});

app.post('/api/admin/backup/rollback-safety', requireAuth(['admin']), (req: AuthRequest, res) => {
  const row = db
    .prepare("SELECT value FROM system_config WHERE key = 'pre_restore_safety_backup'")
    .get() as { value: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Belum tersedia titik pengaman pra-restore.' });
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.value);
  } catch {
    res.status(500).json({ error: 'Titik pengaman pra-restore tidak dapat dibaca.' });
    return;
  }
  const validation = validateSchoolBackupArchive(parsed);
  if (!validation.preview.valid || !validation.archive) {
    res.status(400).json({ error: 'Titik pengaman pra-restore tidak valid.' });
    return;
  }

  const currentBranding = getSchoolBranding();
  const { restoredCounts, restoredAt } = restoreSchoolBackupArchive(
    validation.archive,
    currentBranding.schoolName
  );
  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'backup',
    action: 'Mengembalikan Titik Pengaman Pra-Restore',
    targetLabel: validation.archive.schoolName,
    details: { restoredCounts },
  });

  const nextBranding = getSchoolBranding();
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', nextBranding);
  res.json({
    restored: true,
    restoredAt,
    restoredCounts,
    overview: getBackupOverview(nextBranding.schoolName),
    branding: nextBranding,
  });
});

app.post('/api/admin/backup/reset', requireAuth(['admin']), (req: AuthRequest, res) => {
  const { confirmPhrase } = req.body as { confirmPhrase?: string };
  if (String(confirmPhrase || '').trim().toUpperCase() !== 'HAPUS DATABASE') {
    res.status(400).json({
      error: 'Konfirmasi keamanan tidak cocok. Ketik tepat "HAPUS DATABASE" untuk melanjutkan.',
    });
    return;
  }

  const { counts, resetAt } = resetDatabaseToDefault();

  recordAuditLog({
    actorId: 'usr-admin-1',
    actorName: 'Administrator',
    actorRole: 'admin',
    category: 'backup',
    action: 'Menghapus & Mengatur Ulang Database ke Kondisi Awal (Hanya Admin Default)',
    targetLabel: 'Seluruh Database CBT',
    details: { resetAt, counts },
  });

  const nextBranding = getSchoolBranding();
  broadcastToRoles(['admin', 'teacher', 'student'], 'branding:updated', nextBranding);

  res.json({
    reset: true,
    resetAt,
    counts,
    overview: getBackupOverview(nextBranding.schoolName),
    branding: nextBranding,
  });
});

const GITHUB_VPS_REPO_URL = 'https://github.com/zakidigital-web/NISKALACBT-VPS.git';

function runGitCmd(args: string[], timeoutMs = 25000): string {
  const cwd = process.cwd();
  return execFileSync('git', ['-c', `safe.directory=${cwd}`, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
    },
  }).trim();
}

function hasValidGitHead(): boolean {
  try {
    runGitCmd(['rev-parse', '--verify', 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

function readChangelogSnippet(): string {
  try {
    const p = path.resolve(process.cwd(), 'CHANGELOG.md');
    if (!fs.existsSync(p)) return '';
    return fs.readFileSync(p, 'utf8').split('\n').slice(0, 45).join('\n').trim();
  } catch {
    return '';
  }
}

app.get('/api/admin/system/update-status', requireAuth(['admin']), (_req, res) => {
  try {
    const changelog = readChangelogSnippet();
    const hasGit = fs.existsSync(path.resolve(process.cwd(), '.git')) && hasValidGitHead();
    if (!hasGit) {
      res.json({
        supported: true,
        gitInitialized: false,
        currentCommit: 'zip-release',
        branch: 'main',
        remoteUrl: GITHUB_VPS_REPO_URL,
        behindCount: 0,
        pendingCommits: [],
        changelog,
        checkedAt: new Date().toISOString(),
        note: 'Folder belum terhubung penuh ke .git. Klik "Update dari GitHub" untuk menghubungkan ke repo resmi dan menarik pembaruan terbaru.',
      });
      return;
    }

    const currentCommit = runGitCmd(['rev-parse', '--short', 'HEAD']);
    const branch = runGitCmd(['rev-parse', '--abbrev-ref', 'HEAD']) || 'main';
    let remoteUrl = GITHUB_VPS_REPO_URL;
    try {
      remoteUrl = runGitCmd(['config', '--get', 'remote.origin.url']) || GITHUB_VPS_REPO_URL;
    } catch {
      // fallback
    }
    runGitCmd(['fetch', '--quiet', 'origin', 'main'], 20000);
    const behindRaw = runGitCmd(['rev-list', '--count', 'HEAD..origin/main']);
    const behindCount = Number(behindRaw) || 0;
    const logRaw =
      behindCount > 0 ? runGitCmd(['log', '-n', '5', '--oneline', 'HEAD..origin/main']) : '';
    const pendingCommits = logRaw ? logRaw.split('\n').filter(Boolean) : [];

    let recentCommits: Array<{ hash: string; date: string; subject: string }> = [];
    try {
      const historyRaw = runGitCmd(['log', '-n', '10', '--format=%h|%cs|%s']);
      recentCommits = historyRaw
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, date, ...rest] = line.split('|');
          return { hash: hash || '', date: date || '', subject: rest.join('|') };
        })
        .filter((item) => item.hash && item.hash !== currentCommit);
    } catch {
      recentCommits = [];
    }
    const prevCfg = db
      .prepare("SELECT value FROM system_config WHERE key = 'last_update_previous_commit'")
      .get() as { value?: string } | undefined;

    let appVersion = '1.0.0';
    try {
      const pkgRaw = fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8');
      const pkgJson = JSON.parse(pkgRaw) as { version?: string };
      if (pkgJson.version) appVersion = pkgJson.version;
    } catch {
      // ignore package.json read failure
    }

    res.json({
      supported: true,
      gitInitialized: true,
      appVersion,
      currentCommit,
      branch,
      remoteUrl,
      behindCount,
      pendingCommits,
      recentCommits,
      lastPreviousCommit: prevCfg?.value || '',
      changelog,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal memeriksa pembaruan dari GitHub.',
    });
  }
});

app.post('/api/admin/system/update-apply', requireAuth(['admin']), (req: AuthRequest, res) => {
  try {
    const cwd = process.cwd();
    const dotGitExists = fs.existsSync(path.resolve(cwd, '.git'));
    const previousCommit = dotGitExists && hasValidGitHead()
      ? runGitCmd(['rev-parse', '--short', 'HEAD'])
      : 'zip-release';

    if (!dotGitExists) {
      runGitCmd(['init', '-b', 'main']);
    }

    try {
      const existingRemote = runGitCmd(['remote', 'get-url', 'origin']);
      if (existingRemote !== GITHUB_VPS_REPO_URL) {
        runGitCmd(['remote', 'set-url', 'origin', GITHUB_VPS_REPO_URL]);
      }
    } catch {
      runGitCmd(['remote', 'add', 'origin', GITHUB_VPS_REPO_URL]);
    }

    runGitCmd(['fetch', 'origin', 'main'], 30000);
    runGitCmd(['checkout', '-B', 'main']);
    runGitCmd(['reset', '--hard', 'origin/main']);

    const newCommit = runGitCmd(['rev-parse', '--short', 'HEAD']);
    if (previousCommit && previousCommit !== 'zip-release' && previousCommit !== newCommit) {
      db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
        'last_update_previous_commit',
        previousCommit
      );
    }
    const nodeBinDir = path.dirname(process.execPath);
    const candidateNpm = path.join(nodeBinDir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    const npmBin = fs.existsSync(candidateNpm)
      ? candidateNpm
      : process.platform === 'win32'
        ? 'npm.cmd'
        : 'npm';
    const cmdEnv = {
      ...process.env,
      PATH: `${nodeBinDir}${path.delimiter}${process.env.PATH || ''}`,
    };
    const pkgChanged =
      !fs.existsSync(path.resolve(cwd, 'node_modules')) ||
      previousCommit === 'zip-release' ||
      (() => {
        try {
          const diff = runGitCmd(['diff', '--name-only', previousCommit, newCommit]);
          return /(^|\n)package\.json(\n|$)/.test(diff);
        } catch {
          return true;
        }
      })();
    if (pkgChanged) {
      execFileSync(npmBin, ['install', '--legacy-peer-deps', '--no-audit', '--no-fund'], {
        cwd,
        encoding: 'utf8',
        timeout: 120000,
        env: cmdEnv,
      });
    }
    const buildOutput = execFileSync(npmBin, ['run', 'build'], {
      cwd,
      encoding: 'utf8',
      timeout: 120000,
      env: cmdEnv,
    });

    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'backup',
      action: 'Memperbarui Aplikasi Mandiri dari GitHub',
      targetLabel: `${previousCommit} -> ${newCommit}`,
    });

    res.json({
      updated: true,
      previousCommit,
      newCommit,
      restarting: true,
      message: `Berhasil diperbarui ke commit ${newCommit} dan selesai build. Server sedang restart otomatis.`,
      buildTail: String(buildOutput || '').slice(-400),
    });

    // Restart process cleanly so PM2 / aaPanel Node daemon reloads updated dist & server.ts
    setTimeout(() => {
      process.exit(0);
    }, 1200);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? `Gagal update dari GitHub: ${err.message}`
          : 'Gagal memperbarui aplikasi dari GitHub.',
    });
  }
});

app.post('/api/admin/system/update-rollback', requireAuth(['admin']), (req: AuthRequest, res) => {
  try {
    const cwd = process.cwd();
    if (!fs.existsSync(path.resolve(cwd, '.git')) || !hasValidGitHead()) {
      res.status(400).json({ error: 'Repositori Git belum terinisialisasi di VPS.' });
      return;
    }

    const fromCommit = runGitCmd(['rev-parse', '--short', 'HEAD']);
    const requested = String((req.body as { targetCommit?: string })?.targetCommit || '').trim();
    const prevRow = db
      .prepare("SELECT value FROM system_config WHERE key = 'last_update_previous_commit'")
      .get() as { value?: string } | undefined;

    let targetCommit = requested || String(prevRow?.value || '').trim();
    if (!targetCommit) {
      targetCommit = runGitCmd(['rev-parse', '--short', 'HEAD~1']);
    }

    if (!/^[0-9a-f]{6,40}$/i.test(targetCommit)) {
      res.status(400).json({ error: 'Hash commit tujuan rollback tidak valid.' });
      return;
    }

    runGitCmd(['checkout', '-B', 'main']);
    runGitCmd(['reset', '--hard', targetCommit]);
    const toCommit = runGitCmd(['rev-parse', '--short', 'HEAD']);

    const nodeBinDir = path.dirname(process.execPath);
    const candidateNpm = path.join(nodeBinDir, process.platform === 'win32' ? 'npm.cmd' : 'npm');
    const npmBin = fs.existsSync(candidateNpm)
      ? candidateNpm
      : process.platform === 'win32'
        ? 'npm.cmd'
        : 'npm';
    const cmdEnv = {
      ...process.env,
      PATH: `${nodeBinDir}${path.delimiter}${process.env.PATH || ''}`,
    };
    const pkgChanged = (() => {
      try {
        const diff = runGitCmd(['diff', '--name-only', fromCommit, toCommit]);
        return /(^|\n)package\.json(\n|$)/.test(diff);
      } catch {
        return true;
      }
    })();
    if (pkgChanged) {
      execFileSync(npmBin, ['install', '--legacy-peer-deps', '--no-audit', '--no-fund'], {
        cwd,
        encoding: 'utf8',
        timeout: 120000,
        env: cmdEnv,
      });
    }
    execFileSync(npmBin, ['run', 'build'], {
      cwd,
      encoding: 'utf8',
      timeout: 120000,
      env: cmdEnv,
    });

    recordAuditLog({
      actorId: req.user!.id,
      actorName: req.user!.name,
      actorRole: req.user!.role,
      category: 'backup',
      action: 'Rollback Versi Aplikasi CBT ke Commit Sebelumnya',
      targetLabel: `${fromCommit} -> ${toCommit}`,
    });

    res.json({
      rolledBack: true,
      fromCommit,
      toCommit,
      restarting: true,
      message: `Rollback berhasil ke versi ${toCommit} dan selesai build. Server sedang restart otomatis.`,
    });

    setTimeout(() => {
      process.exit(0);
    }, 1200);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? `Gagal rollback versi: ${err.message}`
          : 'Gagal melakukan rollback versi aplikasi.',
    });
  }
});

app.get('/api/admin/simulations', requireAuth(['admin', 'teacher']), (_req, res) => {
  const rows = db
    .prepare(`
      SELECT e.*, qb.title AS source_bank_title
      FROM exams e
      LEFT JOIN question_banks qb ON qb.id = e.source_bank_id
      WHERE COALESCE(e.is_simulation, 0) = 1 AND COALESCE(e.archived, 0) = 0
      ORDER BY e.scheduled_at DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const countStmt = db.prepare(
    'SELECT COUNT(*) as c FROM questions WHERE exam_id = ? AND COALESCE(archived, 0) = 0'
  );
  const subCountStmt = db.prepare('SELECT COUNT(DISTINCT student_id) as c FROM submissions WHERE exam_id = ?');
  const activeCountStmt = db.prepare(
    "SELECT COUNT(DISTINCT student_id) as c FROM exam_sessions WHERE exam_id = ? AND status IN ('in_progress', 'locked', 'ready')"
  );

  const simulations = rows.map((row) => {
    const id = String(row.id);
    const qCount = (countStmt.get(id) as { c: number }).c;
    const completedCount = (subCountStmt.get(id) as { c: number }).c;
    const inProgressCount = (activeCountStmt.get(id) as { c: number }).c;
    return {
      ...mapExamRow(row, qCount),
      completedCount,
      inProgressCount,
    };
  });

  res.json({ simulations });
});

app.post('/api/admin/simulations', requireAuth(['admin']), (req: AuthRequest, res) => {
  const {
    title,
    gradeLevel,
    targetClasses,
    durationMinutes,
    scheduledAt,
    questionCount,
    sourceBankId,
    proctoringEnabled,
    requireToken,
    status,
  } = req.body as {
    title?: string;
    gradeLevel?: string;
    targetClasses?: string;
    durationMinutes?: number;
    scheduledAt?: string;
    questionCount?: number;
    sourceBankId?: string;
    proctoringEnabled?: boolean;
    requireToken?: boolean;
    status?: 'active' | 'draft' | 'closed';
  };

  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Judul simulasi wajib diisi.' });
    return;
  }

  const safeQCount = Math.max(1, Math.min(5, Math.floor(Number(questionCount || 3))));
  const examId = `sim-${crypto.randomUUID().slice(0, 8)}`;
  const token = `SIM${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const cleanGrade = (gradeLevel || 'Semua Jenjang').trim();
  const cleanTargets = (targetClasses || '').trim();
  const cleanDuration = Math.max(5, Math.min(120, Math.floor(Number(durationMinutes || 15))));
  const cleanScheduled = scheduledAt || new Date().toISOString();
  const cleanStatus = status === 'draft' ? 'draft' : 'active';

  const insertExam = db.prepare(`
    INSERT INTO exams (
      id, title, subject, grade_level, duration_minutes, kkm, token, status,
      max_violations, shuffle_questions, proctoring_enabled, ai_proctoring_enabled,
      require_token, scheduled_at, created_by, target_classes, source_bank_id,
      allow_student_review, show_correct_answers, is_simulation
    ) VALUES (?, ?, 'Simulasi CBT', ?, ?, 0, ?, ?, 5, 0, ?, 0, ?, ?, ?, ?, ?, 1, 1, 1)
  `);

  const insertQ = db.prepare(`
    INSERT INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const samplePool = [
    {
      type: 'single_choice',
      prompt: '[Uji Perangkat #1] Berapakah hasil dari $12 \\times 4 + 2$?',
      topic: 'Simulasi Numerasi',
      difficulty: 'mudah',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: '48' },
        { id: 'B', label: 'B', text: '50' },
        { id: 'C', label: 'C', text: '52' },
        { id: 'D', label: 'D', text: '72' },
      ],
      correctAnswer: 'B',
      rubric: '',
    },
    {
      type: 'complex_choice',
      prompt: '[Uji Perangkat #2] Pilih 2 perangkat keras yang digunakan untuk memasukkan data ke komputer (input device):',
      topic: 'Simulasi TIK',
      difficulty: 'mudah',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: 'Keyboard' },
        { id: 'B', label: 'B', text: 'Printer' },
        { id: 'C', label: 'C', text: 'Mouse' },
        { id: 'D', label: 'D', text: 'Proyektor' },
      ],
      correctAnswer: ['A', 'C'],
      rubric: '',
    },
    {
      type: 'true_false',
      prompt: '[Uji Perangkat #3] Tentukan Benar atau Salah pernyataan berikut terkait tata tertib ujian CBT:',
      topic: 'Simulasi Prosedur',
      difficulty: 'mudah',
      points: 20,
      statements: [
        { id: 's1', text: 'Siswa wajib menekan tombol Kirim / Selesai sebelum menutup browser.', correct: true },
        { id: 's2', text: 'Siswa diperbolehkan membuka tab pencarian jawaban selama ujian berlangsung.', correct: false },
      ],
      correctAnswer: { s1: true, s2: false },
      rubric: '',
    },
    {
      type: 'matching',
      prompt: '[Uji Perangkat #4] Jodohkan ikon/istilah CBT di sebelah kiri dengan fungsinya di sebelah kanan:',
      topic: 'Simulasi Antarmuka',
      difficulty: 'mudah',
      points: 20,
      matchingPairs: [
        { id: 'm1', left: 'Tombol Ragu-Ragu', right: 'Menandai soal untuk diperiksa ulang' },
        { id: 'm2', left: 'Timer Ujian', right: 'Menampilkan sisa waktu pengerjaan' },
      ],
      correctAnswer: {
        m1: 'Menandai soal untuk diperiksa ulang',
        m2: 'Menampilkan sisa waktu pengerjaan',
      },
      rubric: '',
    },
    {
      type: 'essay',
      prompt: '[Uji Perangkat #5] Tuliskan 1 kalimat singkat bahwa layar, tombol, dan koneksi perangkat Anda tampil dengan jelas.',
      topic: 'Simulasi Kesiapan',
      difficulty: 'mudah',
      points: 20,
      correctAnswer: '',
      rubric: 'Siswa menuliskan konfirmasi kesiapan perangkat dan jaringan.',
    },
  ];

  const tx = db.transaction(() => {
    insertExam.run(
      examId,
      title.trim(),
      cleanGrade,
      cleanDuration,
      token,
      cleanStatus,
      proctoringEnabled ? 1 : 0,
      requireToken === false ? 0 : 1,
      cleanScheduled,
      req.user!.id,
      cleanTargets,
      sourceBankId || ''
    );

    if (sourceBankId && sourceBankId.trim()) {
      const bankQs = db
        .prepare(
          'SELECT * FROM bank_questions WHERE bank_id = ? AND COALESCE(archived, 0) = 0 ORDER BY order_index ASC LIMIT ?'
        )
        .all(sourceBankId.trim(), safeQCount) as Array<Record<string, unknown>>;

      if (bankQs.length > 0) {
        bankQs.forEach((q, idx) => {
          insertQ.run(
            `q-${crypto.randomUUID().slice(0, 8)}`,
            examId,
            idx + 1,
            String(q.type),
            String(q.prompt),
            q.image_url ? String(q.image_url) : null,
            String(q.topic || 'Simulasi'),
            String(q.difficulty || 'mudah'),
            Number(q.points || 20),
            q.options_json ? String(q.options_json) : null,
            q.statements_json ? String(q.statements_json) : null,
            q.matching_pairs_json ? String(q.matching_pairs_json) : null,
            q.correct_answer_json ? String(q.correct_answer_json) : null,
            String(q.rubric || '')
          );
        });
        return;
      }
    }

    samplePool.slice(0, safeQCount).forEach((q, idx) => {
      insertQ.run(
        `q-${crypto.randomUUID().slice(0, 8)}`,
        examId,
        idx + 1,
        q.type,
        q.prompt,
        null,
        q.topic,
        q.difficulty,
        q.points,
        q.options ? JSON.stringify(q.options) : null,
        q.statements ? JSON.stringify(q.statements.map((s) => ({ id: s.id, text: s.text }))) : null,
        q.matchingPairs ? JSON.stringify(q.matchingPairs) : null,
        JSON.stringify(q.correctAnswer),
        q.rubric
      );
    });
  });

  tx();

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'exam',
    action: `Menjadwalkan Simulasi CBT (${safeQCount} soal)`,
    targetLabel: title.trim(),
    details: { examId, gradeLevel: cleanGrade, targetClasses: cleanTargets, questionCount: safeQCount },
  });

  const createdRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as Record<string, unknown>;
  res.status(201).json({ simulation: mapExamRow(createdRow, safeQCount) });
});

app.get('/api/admin/simulations/:id/report', requireAuth(['admin', 'teacher']), (req, res) => {
  const examId = req.params.id;
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Simulasi tidak ditemukan.' });
    return;
  }

  const exam = mapExamRow(examRow);
  const allStudents = db
    .prepare("SELECT * FROM users WHERE role = 'student' ORDER BY class_name ASC, name ASC")
    .all() as Array<Record<string, unknown>>;

  const targetStudents = allStudents.filter((stu) =>
    isStudentEligibleForExam(String(stu.class_name || ''), exam.gradeLevel, exam.targetClasses)
  );

  const sessions = db
    .prepare('SELECT * FROM exam_sessions WHERE exam_id = ? ORDER BY started_at DESC')
    .all(examId) as Array<Record<string, unknown>>;
  const submissions = db
    .prepare('SELECT * FROM submissions WHERE exam_id = ? ORDER BY submitted_at DESC')
    .all(examId) as Array<Record<string, unknown>>;

  const sessionByStudent = new Map<string, Record<string, unknown>>();
  for (const s of sessions) {
    const sid = String(s.student_id);
    if (!sessionByStudent.has(sid)) sessionByStudent.set(sid, s);
  }

  const subByStudent = new Map<string, Record<string, unknown>>();
  for (const sub of submissions) {
    const sid = String(sub.student_id);
    if (!subByStudent.has(sid)) subByStudent.set(sid, sub);
  }

  const completedStudents: Array<Record<string, unknown>> = [];
  const inProgressStudents: Array<Record<string, unknown>> = [];
  const notStartedStudents: Array<Record<string, unknown>> = [];
  const classMap = new Map<
    string,
    { className: string; totalStudents: number; completedCount: number; inProgressCount: number; notStartedCount: number }
  >();

  for (const stu of targetStudents) {
    const studentId = String(stu.id);
    const className = String(stu.class_name || 'Tanpa Kelas');
    const clsEntry = classMap.get(className) || {
      className,
      totalStudents: 0,
      completedCount: 0,
      inProgressCount: 0,
      notStartedCount: 0,
    };
    clsEntry.totalStudents += 1;

    const sub = subByStudent.get(studentId);
    const ses = sessionByStudent.get(studentId);

    if (sub) {
      clsEntry.completedCount += 1;
      completedStudents.push({
        id: studentId,
        username: String(stu.username),
        name: String(stu.name),
        className,
        room: String(stu.room || '-'),
        browserInfo: ses ? String(ses.browser_info || 'Browser Web') : 'Browser Web',
        answeredCount: ses ? Number(ses.answered_count || 0) : 0,
        integrityScore: ses ? Number(ses.integrity_score || 100) : 100,
        syncStatus: ses ? String(ses.sync_status || 'synced') : 'synced',
        submittedAt: String(sub.submitted_at),
        percentage: Number(sub.percentage || 0),
      });
    } else if (ses) {
      clsEntry.inProgressCount += 1;
      inProgressStudents.push({
        id: studentId,
        username: String(stu.username),
        name: String(stu.name),
        className,
        room: String(stu.room || '-'),
        browserInfo: String(ses.browser_info || 'Browser Web'),
        status: String(ses.status || 'in_progress'),
        answeredCount: Number(ses.answered_count || 0),
        startedAt: String(ses.started_at || ''),
      });
    } else {
      clsEntry.notStartedCount += 1;
      notStartedStudents.push({
        id: studentId,
        username: String(stu.username),
        name: String(stu.name),
        className,
        room: String(stu.room || '-'),
      });
    }

    classMap.set(className, clsEntry);
  }

  const classSummary = Array.from(classMap.values()).map((c) => ({
    ...c,
    completionRate: c.totalStudents > 0 ? Math.round((c.completedCount / c.totalStudents) * 100) : 0,
  }));

  const totalTargetStudents = targetStudents.length;
  res.json({
    exam,
    summary: {
      totalTargetStudents,
      completedCount: completedStudents.length,
      inProgressCount: inProgressStudents.length,
      notStartedCount: notStartedStudents.length,
      completionRate:
        totalTargetStudents > 0
          ? Math.round((completedStudents.length / totalTargetStudents) * 100)
          : 0,
    },
    classSummary,
    completedStudents,
    inProgressStudents,
    notStartedStudents,
  });
});

app.get('/api/admin/minutes-archive', requireAuth(['admin']), (req, res) => {
  const examId = typeof req.query.examId === 'string' ? req.query.examId.trim() : '';
  const rows = examId
    ? (db
        .prepare('SELECT * FROM exam_minutes_archive WHERE exam_id = ? ORDER BY updated_at DESC')
        .all(examId) as Array<Record<string, unknown>>)
    : (db
        .prepare('SELECT * FROM exam_minutes_archive ORDER BY updated_at DESC LIMIT 100')
        .all() as Array<Record<string, unknown>>);

  res.json({
    archives: rows.map((r) => ({
      id: String(r.id),
      examId: String(r.exam_id),
      examTitle: String(r.exam_title),
      examSubject: String(r.exam_subject),
      roomName: String(r.room_name),
      docNumber: String(r.doc_number),
      proctorName: String(r.proctor_name),
      proctorNotes: String(r.proctor_notes || ''),
      registeredCount: Number(r.registered_count || 0),
      presentCount: Number(r.present_count || 0),
      absentCount: Number(r.absent_count || 0),
      submittedCount: Number(r.submitted_count || 0),
      lockedCount: Number(r.locked_count || 0),
      totalViolations: Number(r.total_violations || 0),
      absentStudents: JSON.parse(String(r.absent_students_json || '[]')),
      savedBy: String(r.saved_by),
      updatedAt: String(r.updated_at),
    })),
  });
});

app.post('/api/admin/minutes-archive', requireAuth(['admin']), (req: AuthRequest, res) => {
  const {
    examId,
    roomName,
    proctorName,
    proctorNotes,
    registeredCount,
    presentCount,
    absentCount,
    submittedCount,
    lockedCount,
    totalViolations,
    absentStudents,
  } = req.body as {
    examId?: string;
    roomName?: string;
    proctorName?: string;
    proctorNotes?: string;
    registeredCount?: number;
    presentCount?: number;
    absentCount?: number;
    submittedCount?: number;
    lockedCount?: number;
    totalViolations?: number;
    absentStudents?: Array<{ name: string; username: string; className: string; room: string }>;
  };

  if (!examId) {
    res.status(400).json({ error: 'ID ujian wajib diisi.' });
    return;
  }

  const examRow = db.prepare('SELECT id, title, subject FROM exams WHERE id = ?').get(examId) as
    | { id: string; title: string; subject: string }
    | undefined;
  if (!examRow) {
    res.status(404).json({ error: 'Ujian tidak ditemukan.' });
    return;
  }

  const cleanRoom = (roomName || 'Semua Ruang').trim();
  const cleanProctor = (proctorName || req.user!.name).trim();
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT id, doc_number FROM exam_minutes_archive WHERE exam_id = ? AND room_name = ?')
    .get(examId, cleanRoom) as { id: string; doc_number: string } | undefined;

  const year = new Date().getFullYear();
  const totalCount = (db.prepare('SELECT COUNT(*) as c FROM exam_minutes_archive').get() as { c: number }).c;
  const docNumber =
    existing?.doc_number || `BA/CBT/${year}/${String(totalCount + 1).padStart(4, '0')}`;
  const id = existing?.id || `ba-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(`
    INSERT OR REPLACE INTO exam_minutes_archive (
      id, exam_id, exam_title, exam_subject, room_name, doc_number, proctor_name, proctor_notes,
      registered_count, present_count, absent_count, submitted_count, locked_count, total_violations,
      absent_students_json, saved_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    examId,
    examRow.title,
    examRow.subject,
    cleanRoom,
    docNumber,
    cleanProctor,
    String(proctorNotes || '').trim(),
    Number(registeredCount || 0),
    Number(presentCount || 0),
    Number(absentCount || 0),
    Number(submittedCount || 0),
    Number(lockedCount || 0),
    Number(totalViolations || 0),
    JSON.stringify(Array.isArray(absentStudents) ? absentStudents : []),
    req.user!.name,
    now
  );

  recordAuditLog({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    category: 'exam',
    action: `Menyimpan Arsip Berita Acara (${docNumber})`,
    targetLabel: `${examRow.subject} · ${cleanRoom}`,
    details: { examId, roomName: cleanRoom, docNumber, proctorName: cleanProctor },
  });

  res.status(201).json({
    archive: {
      id,
      examId,
      examTitle: examRow.title,
      examSubject: examRow.subject,
      roomName: cleanRoom,
      docNumber,
      proctorName: cleanProctor,
      proctorNotes: String(proctorNotes || '').trim(),
      registeredCount: Number(registeredCount || 0),
      presentCount: Number(presentCount || 0),
      absentCount: Number(absentCount || 0),
      submittedCount: Number(submittedCount || 0),
      lockedCount: Number(lockedCount || 0),
      totalViolations: Number(totalViolations || 0),
      absentStudents: Array.isArray(absentStudents) ? absentStudents : [],
      savedBy: req.user!.name,
      updatedAt: now,
    },
  });
});

app.delete('/api/admin/minutes-archive/:id', requireAuth(['admin']), (req, res) => {
  db.prepare('DELETE FROM exam_minutes_archive WHERE id = ?').run(req.params.id);
  res.json({ deleted: true });
});

app.get('/api/admin/overview', requireAuth(['admin']), (_req, res) => {
  const countScalar = (sql: string): number => {
    const row = db.prepare(sql).get() as { total?: number } | undefined;
    return Number(row?.total || 0);
  };

  const students = countScalar("SELECT COUNT(*) AS total FROM users WHERE role = 'student'");
  const teachers = countScalar("SELECT COUNT(*) AS total FROM users WHERE role = 'teacher'");
  const admins = countScalar("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
  const classes = countScalar('SELECT COUNT(*) AS total FROM classes');
  const examsTotal = countScalar('SELECT COUNT(*) AS total FROM exams WHERE COALESCE(archived, 0) = 0');
  const examsActive = countScalar("SELECT COUNT(*) AS total FROM exams WHERE status = 'active' AND COALESCE(archived, 0) = 0");
  const examsDraft = countScalar("SELECT COUNT(*) AS total FROM exams WHERE status = 'draft' AND COALESCE(archived, 0) = 0");
  const questionBanks = countScalar('SELECT COUNT(*) AS total FROM question_banks WHERE COALESCE(archived, 0) = 0');
  const bankQuestions = countScalar(
    `SELECT COUNT(*) AS total FROM bank_questions bq
     JOIN question_banks qb ON qb.id = bq.bank_id
     WHERE COALESCE(bq.archived, 0) = 0 AND COALESCE(qb.archived, 0) = 0`
  );
  const examQuestions = countScalar(
    `SELECT COUNT(*) AS total FROM questions q
     JOIN exams e ON e.id = q.exam_id
     WHERE COALESCE(q.archived, 0) = 0 AND COALESCE(e.archived, 0) = 0`
  );
  const sessionsInProgress = countScalar(
    "SELECT COUNT(*) AS total FROM exam_sessions WHERE status = 'in_progress'"
  );
  const sessionsLocked = countScalar(
    "SELECT COUNT(*) AS total FROM exam_sessions WHERE status = 'locked'"
  );
  const sessionsSubmitted = countScalar('SELECT COUNT(*) AS total FROM submissions');
  const minutesArchived = countScalar('SELECT COUNT(*) AS total FROM exam_minutes_archive');

  const subAgg = db
    .prepare(
      `SELECT
        COALESCE(AVG(percentage), 0) AS avg_pct,
        COALESCE(SUM(CASE WHEN passed_kkm = 1 THEN 1 ELSE 0 END), 0) AS passed_cnt,
        COALESCE(SUM(CASE WHEN essay_graded = 0 THEN 1 ELSE 0 END), 0) AS ungraded_cnt
      FROM submissions`
    )
    .get() as { avg_pct?: number; passed_cnt?: number; ungraded_cnt?: number } | undefined;

  const recentExams = (
    db
      .prepare(
        `SELECT
          e.id,
          e.title,
          e.subject,
          e.grade_level,
          e.duration_minutes,
          e.token,
          e.status,
          e.scheduled_at,
          (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id AND COALESCE(q.archived, 0) = 0) AS question_count,
          (SELECT COUNT(*) FROM submissions s WHERE s.exam_id = e.id) AS submission_count
        FROM exams e
        WHERE COALESCE(e.archived, 0) = 0
        ORDER BY e.scheduled_at DESC
        LIMIT 5`
      )
      .all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    title: String(r.title),
    subject: String(r.subject),
    gradeLevel: String(r.grade_level),
    durationMinutes: Number(r.duration_minutes || 0),
    token: String(r.token),
    status: String(r.status),
    scheduledAt: String(r.scheduled_at),
    questionCount: Number(r.question_count || 0),
    submissionCount: Number(r.submission_count || 0),
  }));

  const recentAuditLogs = (
    db
      .prepare('SELECT id, actor_name, actor_role, category, action, target_label, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 6')
      .all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    actorName: String(r.actor_name),
    actorRole: String(r.actor_role) as UserRole,
    category: String(r.category),
    action: String(r.action),
    targetLabel: String(r.target_label || ''),
    createdAt: String(r.created_at),
  }));

  const port = Number(process.env.PORT || 3000);
  const networkUrls = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface): iface is os.NetworkInterfaceInfo =>
      Boolean(iface && iface.family === 'IPv4' && !iface.internal)
    )
    .map((iface) => `http://${iface.address}:${port}`);

  res.json({
    counts: {
      students,
      teachers,
      admins,
      classes,
      examsTotal,
      examsActive,
      examsDraft,
      questionBanks,
      bankQuestions,
      examQuestions,
      sessionsInProgress,
      sessionsLocked,
      sessionsSubmitted,
      minutesArchived,
    },
    examStats: {
      averagePercentage: Math.round(Number(subAgg?.avg_pct || 0) * 10) / 10,
      passedCount: Number(subAgg?.passed_cnt || 0),
      needEssayGrading: Number(subAgg?.ungraded_cnt || 0),
    },
    networkUrls,
    recentExams,
    recentAuditLogs,
    serverTime: new Date().toISOString(),
  });
});

app.get('/api/admin/audit-logs', requireAuth(['admin']), (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : 'all';
  const role = typeof req.query.role === 'string' ? req.query.role : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const limit = Math.max(10, Math.min(500, Math.floor(Number(req.query.limit || 200))));

  const whereParts: string[] = [];
  const params: unknown[] = [];

  if (category !== 'all') {
    whereParts.push('category = ?');
    params.push(category);
  }
  if (role !== 'all') {
    whereParts.push('actor_role = ?');
    params.push(role);
  }
  if (search) {
    whereParts.push(
      '(LOWER(actor_name) LIKE ? OR LOWER(action) LIKE ? OR LOWER(target_label) LIKE ?)'
    );
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .all(...params, limit) as Array<Record<string, unknown>>;

  const logs = rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(String(r.details_json || '{}'));
    } catch {
      details = {};
    }
    return {
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      actorRole: String(r.actor_role) as UserRole,
      category: String(r.category) as AuditLogCategory,
      action: String(r.action),
      targetLabel: String(r.target_label || ''),
      details,
      createdAt: String(r.created_at),
    };
  });

  res.json({ logs });
});

// Return JSON 404 for any unmatched /api route instead of falling through to SPA HTML
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

// Global API JSON error handler (catches malformed JSON payloads & unhandled route errors)
app.use(
  (
    err: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'Format payload JSON tidak valid.' });
      return;
    }
    console.error('[API Error]', req.method, req.originalUrl, err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Terjadi kesalahan internal pada server CBT.',
    });
  }
);

// ========================
// Server Startup (Vite Dev / Production Static + WebSocket)
// ========================
async function startServer() {
  const server = http.createServer(app);

  const wss = new WebSocketServer({ noServer: true });

  const attachWsUpgrade = (targetServer: http.Server | https.Server) => {
    targetServer.on('upgrade', (request, socket, head) => {
      try {
        const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
        if (reqUrl.pathname === '/ws') {
          wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
          });
        }
      } catch {
        socket.destroy();
      }
    });
  };

  attachWsUpgrade(server);

  wss.on('connection', (ws) => {
    let meta: WsClientMeta | null = null;

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (parsed.type === 'auth' && parsed.token) {
          const decoded = verifySessionToken(parsed.token);
          if (decoded) {
            if (meta) wsClients.delete(meta);
            meta = { ws, userId: decoded.userId, role: decoded.role as UserRole };
            wsClients.add(meta);
            ws.send(JSON.stringify({ event: 'ws:authenticated', payload: { role: decoded.role } }));
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      if (meta) wsClients.delete(meta);
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: {
          server,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '30d',
          immutable: true,
        })
      );
      app.use(
        express.static(distDir, {
          maxAge: '1h',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Periodic auto-unlock scheduler (checks every 10s when 5/10/15-min auto-unlock is active)
  setInterval(() => {
    try {
      runAutoUnlockSweep();
    } catch {
      // ignore transient sweep error
    }
  }, 10_000);

  // Periodic SQLite WAL checkpoint & planner optimization (every 5 minutes for high concurrency on VPS)
  setInterval(() => {
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
    } catch {
      // ignore transient checkpoint error
    }
  }, 5 * 60_000);

  const port = Number(process.env.PORT || 3000);
  const httpsPort = Number(process.env.HTTPS_PORT || 3443);
  const lanAddresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface): iface is os.NetworkInterfaceInfo =>
      Boolean(iface && iface.family === 'IPv4' && !iface.internal)
    )
    .map((iface) => iface.address);

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Niskala CBT SMP server listening on:`);
    console.log(`  - Local:   http://localhost:${port}`);
    if (lanAddresses.length > 0) {
      for (const ip of lanAddresses) {
        console.log(`  - Network: http://${ip}:${port}`);
      }
    } else {
      console.log(`  - Network: http://0.0.0.0:${port}`);
    }
  });

  // Companion HTTPS server for LAN WebRTC camera support (Brave/Chrome require HTTPS on LAN IPs)
  try {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const keyPath = path.join(dataDir, 'lan-key.pem');
    const certPath = path.join(dataDir, 'lan-cert.pem');
    if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
      const sanEntries = [
        'DNS:localhost',
        'IP:127.0.0.1',
        ...lanAddresses.map((ip) => `IP:${ip}`),
      ].join(',');
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-sha256',
          '-days',
          '365',
          '-nodes',
          '-keyout',
          keyPath,
          '-out',
          certPath,
          '-subj',
          '/CN=Niskala-CBT-LAN',
          '-addext',
          `subjectAltName=${sanEntries}`,
        ],
        { stdio: 'ignore' }
      );
    }
    if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
      const httpsServer = https.createServer(
        {
          key: fs.readFileSync(keyPath),
          cert: fs.readFileSync(certPath),
        },
        app
      );
      attachWsUpgrade(httpsServer);
      httpsServer.listen(httpsPort, '0.0.0.0', () => {
        for (const ip of lanAddresses) {
          console.log(`  - HTTPS (Camera LAN): https://${ip}:${httpsPort}`);
        }
      });
    }
  } catch {
    // OpenSSL unavailable or HTTPS port busy; HTTP remains active
  }
}

startServer();
