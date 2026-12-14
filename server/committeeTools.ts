import crypto from 'node:crypto';
import { db, insertDefaultAdminUser } from './database.ts';
import type {
  AttemptType,
  AuditLogCategory,
  BackupOverview,
  BackupTableCounts,
  BackupValidationPreview,
  RemedialPolicy,
  UserRole,
} from '../src/types/cbt.ts';

export const BACKUP_SCHEMA_VERSION = 1;

const SAFE_CONFIG_KEYS = new Set([
  'school_branding_json',
  'auto_unlock_minutes',
  'auto_unlock_updated_at',
  'ai_routing_config',
]);

export function recordAuditLog(params: {
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  category: AuditLogCategory;
  action: string;
  targetLabel?: string;
  details?: Record<string, unknown>;
}): void {
  try {
    const id = `aud-${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO audit_logs (
        id, actor_id, actor_name, actor_role, category, action, target_label, details_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(params.actorId || 'system'),
      String(params.actorName || 'Sistem'),
      String(params.actorRole || 'admin'),
      params.category,
      String(params.action || '').slice(0, 200),
      String(params.targetLabel || '').slice(0, 200),
      JSON.stringify(params.details || {}),
      now
    );
  } catch (err) {
    console.error('[AuditLog Error]', err);
  }
}

export function applyRemedialScoringPolicy(params: {
  rawPercentage: number;
  previousBestScore: number | null;
  kkm: number;
  attemptType: AttemptType;
  remedialPolicy: RemedialPolicy;
}): { finalPercentage: number; passedKkm: boolean } {
  const raw = Math.max(0, Math.min(100, Math.round(params.rawPercentage * 10) / 10));
  const prev =
    typeof params.previousBestScore === 'number' && !Number.isNaN(params.previousBestScore)
      ? Math.max(0, Math.min(100, params.previousBestScore))
      : null;

  if (params.attemptType !== 'remedial') {
    return {
      finalPercentage: raw,
      passedKkm: raw >= params.kkm,
    };
  }

  let finalScore = raw;
  if (params.remedialPolicy === 'kkm_cap') {
    const capped = raw > params.kkm ? params.kkm : raw;
    finalScore = prev !== null ? Math.max(prev, capped) : capped;
  } else if (params.remedialPolicy === 'best_score') {
    finalScore = prev !== null ? Math.max(prev, raw) : raw;
  } else {
    // latest_score
    finalScore = raw;
  }

  const rounded = Math.round(finalScore * 10) / 10;
  return {
    finalPercentage: rounded,
    passedKkm: rounded >= params.kkm,
  };
}

export interface SchoolBackupTables {
  users: Array<Record<string, unknown>>;
  classes: Array<Record<string, unknown>>;
  questionBanks: Array<Record<string, unknown>>;
  bankQuestions: Array<Record<string, unknown>>;
  examBatches: Array<Record<string, unknown>>;
  exams: Array<Record<string, unknown>>;
  questions: Array<Record<string, unknown>>;
  examSessions: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
  submissionAttempts: Array<Record<string, unknown>>;
  proctoringLogs: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
  systemConfig: Array<Record<string, unknown>>;
}

export interface SchoolBackupArchive {
  schemaVersion: number;
  exportedAt: string;
  schoolName: string;
  checksum: string;
  tables: SchoolBackupTables;
}

function computeTablesChecksum(tables: SchoolBackupTables): string {
  return crypto.createHash('sha256').update(JSON.stringify(tables)).digest('hex');
}

function readCurrentTables(): SchoolBackupTables {
  const allConfig = db
    .prepare('SELECT key, value FROM system_config ORDER BY key ASC')
    .all() as Array<{ key: string; value: string }>;
  const safeConfig = allConfig.filter((r) => SAFE_CONFIG_KEYS.has(r.key));

  return {
    users: db.prepare('SELECT * FROM users ORDER BY id ASC').all() as Array<Record<string, unknown>>,
    classes: db.prepare('SELECT * FROM classes ORDER BY id ASC').all() as Array<Record<string, unknown>>,
    questionBanks: db
      .prepare('SELECT * FROM question_banks ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    bankQuestions: db
      .prepare('SELECT * FROM bank_questions ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    examBatches: db
      .prepare('SELECT * FROM exam_batches ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    exams: db.prepare('SELECT * FROM exams ORDER BY id ASC').all() as Array<Record<string, unknown>>,
    questions: db
      .prepare('SELECT * FROM questions ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    examSessions: db
      .prepare('SELECT * FROM exam_sessions ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    submissions: db
      .prepare('SELECT * FROM submissions ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    submissionAttempts: db
      .prepare('SELECT * FROM submission_attempts ORDER BY id ASC')
      .all() as Array<Record<string, unknown>>,
    proctoringLogs: db
      .prepare('SELECT * FROM proctoring_logs ORDER BY created_at DESC LIMIT 500')
      .all() as Array<Record<string, unknown>>,
    notifications: db
      .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 500')
      .all() as Array<Record<string, unknown>>,
    auditLogs: db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 1000')
      .all() as Array<Record<string, unknown>>,
    systemConfig: safeConfig,
  };
}

export function getTableCounts(tables?: SchoolBackupTables): BackupTableCounts {
  if (tables) {
    return {
      users: tables.users.length,
      classes: tables.classes.length,
      questionBanks: tables.questionBanks.length,
      bankQuestions: tables.bankQuestions.length,
      examBatches: tables.examBatches.length,
      exams: tables.exams.length,
      questions: tables.questions.length,
      examSessions: tables.examSessions.length,
      submissions: tables.submissions.length,
      submissionAttempts: tables.submissionAttempts.length,
      proctoringLogs: tables.proctoringLogs.length,
      notifications: tables.notifications.length,
      auditLogs: tables.auditLogs.length,
      systemConfig: tables.systemConfig.length,
    };
  }
  const count = (tbl: string) =>
    Number((db.prepare(`SELECT COUNT(*) as c FROM ${tbl}`).get() as { c: number }).c || 0);
  return {
    users: count('users'),
    classes: count('classes'),
    questionBanks: count('question_banks'),
    bankQuestions: count('bank_questions'),
    examBatches: count('exam_batches'),
    exams: count('exams'),
    questions: count('questions'),
    examSessions: count('exam_sessions'),
    submissions: count('submissions'),
    submissionAttempts: count('submission_attempts'),
    proctoringLogs: count('proctoring_logs'),
    notifications: count('notifications'),
    auditLogs: count('audit_logs'),
    systemConfig: Array.from(SAFE_CONFIG_KEYS).filter(
      (k) => Boolean(db.prepare('SELECT 1 FROM system_config WHERE key = ?').get(k))
    ).length,
  };
}

export function getBackupOverview(schoolName: string): BackupOverview {
  const getCfg = (k: string): string | null => {
    const row = db.prepare('SELECT value FROM system_config WHERE key = ?').get(k) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  };
  return {
    schoolName,
    counts: getTableCounts(),
    lastBackupAt: getCfg('last_backup_at'),
    lastRestoreAt: getCfg('last_restore_at'),
    hasPreRestoreSafetySnapshot: Boolean(getCfg('pre_restore_safety_backup')),
  };
}

export function buildSchoolBackupArchive(schoolName: string): SchoolBackupArchive {
  const tables = readCurrentTables();
  const now = new Date().toISOString();
  const checksum = computeTablesChecksum(tables);
  db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(
    'last_backup_at',
    now
  );
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now,
    schoolName,
    checksum,
    tables,
  };
}

const REQUIRED_TABLE_KEYS: Array<keyof SchoolBackupTables> = [
  'users',
  'classes',
  'questionBanks',
  'bankQuestions',
  'examBatches',
  'exams',
  'questions',
  'examSessions',
  'submissions',
  'submissionAttempts',
  'proctoringLogs',
  'notifications',
  'auditLogs',
  'systemConfig',
];

export function validateSchoolBackupArchive(raw: unknown): {
  preview: BackupValidationPreview;
  archive?: SchoolBackupArchive;
} {
  const emptyCounts: BackupTableCounts = {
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

  if (!raw || typeof raw !== 'object') {
    return {
      preview: {
        valid: false,
        schemaVersion: 0,
        exportedAt: '',
        schoolName: '',
        checksumVerified: false,
        checksum: '',
        counts: emptyCounts,
        warnings: ['File cadangan tidak berbentuk objek JSON yang valid.'],
      },
    };
  }

  const obj = raw as Record<string, unknown>;
  const warnings: string[] = [];
  const schemaVersion = Number(obj.schemaVersion || 0);
  const exportedAt = String(obj.exportedAt || '');
  const schoolName = String(obj.schoolName || 'Sekolah CBT');
  const providedChecksum = String(obj.checksum || '');

  if (schemaVersion !== BACKUP_SCHEMA_VERSION) {
    warnings.push(`Versi skema cadangan (${schemaVersion}) tidak kompatibel dengan versi aktif (${BACKUP_SCHEMA_VERSION}).`);
  }

  if (!obj.tables || typeof obj.tables !== 'object') {
    return {
      preview: {
        valid: false,
        schemaVersion,
        exportedAt,
        schoolName,
        checksumVerified: false,
        checksum: providedChecksum,
        counts: emptyCounts,
        warnings: [...warnings, 'Struktur tabel (tables) tidak ditemukan pada berkas cadangan.'],
      },
    };
  }

  const rawTables = obj.tables as Record<string, unknown>;
  const normalizedTables = {} as SchoolBackupTables;
  for (const key of REQUIRED_TABLE_KEYS) {
    const val = rawTables[key];
    if (val === undefined) {
      normalizedTables[key] = [];
      warnings.push(`Bagian data "${key}" tidak ada pada arsip, akan dianggap kosong.`);
    } else if (!Array.isArray(val)) {
      return {
        preview: {
          valid: false,
          schemaVersion,
          exportedAt,
          schoolName,
          checksumVerified: false,
          checksum: providedChecksum,
          counts: emptyCounts,
          warnings: [`Format tabel "${key}" harus berupa daftar (array).`],
        },
      };
    } else {
      normalizedTables[key] = val as Array<Record<string, unknown>>;
    }
  }

  const hasAdmin = normalizedTables.users.some(
    (u) => String(u.role || '') === 'admin' && String(u.username || '').trim().length > 0
  );
  if (!hasAdmin) {
    warnings.push('Arsip tidak memuat satu pun akun Admin yang valid — pemulihan diblokir demi mencegah terkunci.');
  }

  const expectedChecksum = computeTablesChecksum(normalizedTables);
  const checksumVerified =
    providedChecksum.length === 64 &&
    crypto.timingSafeEqual(
      Buffer.from(expectedChecksum, 'utf8'),
      Buffer.from(providedChecksum.padEnd(64, '0').slice(0, 64), 'utf8')
    );

  if (!checksumVerified) {
    warnings.push('Verifikasi checksum SHA-256 tidak cocok. Berkas mungkin telah diubah atau rusak.');
  }

  const valid =
    schemaVersion === BACKUP_SCHEMA_VERSION &&
    hasAdmin &&
    checksumVerified;

  return {
    preview: {
      valid,
      schemaVersion,
      exportedAt,
      schoolName,
      checksumVerified,
      checksum: providedChecksum || expectedChecksum,
      counts: getTableCounts(normalizedTables),
      warnings,
    },
    archive: valid
      ? {
          schemaVersion,
          exportedAt,
          schoolName,
          checksum: expectedChecksum,
          tables: normalizedTables,
        }
      : undefined,
  };
}

// Strict column allowlist insert helper using parameterized statements only
function insertRowsWithAllowlist(
  tableName: string,
  allowedCols: string[],
  rows: Array<Record<string, unknown>>
): void {
  if (!rows.length) return;
  const placeholders = allowedCols.map(() => '?').join(', ');
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO ${tableName} (${allowedCols.join(', ')}) VALUES (${placeholders})`
  );
  for (const row of rows) {
    const values = allowedCols.map((col) => {
      const val = row[col];
      return val === undefined ? null : val;
    });
    stmt.run(...values);
  }
}

export function restoreSchoolBackupArchive(
  archive: SchoolBackupArchive,
  currentSchoolName: string
): { restoredCounts: BackupTableCounts; restoredAt: string } {
  // 1. Save automatic pre-restore safety backup into system_config
  const safetyTables = readCurrentTables();
  const safetyArchive: SchoolBackupArchive = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    schoolName: currentSchoolName,
    checksum: computeTablesChecksum(safetyTables),
    tables: safetyTables,
  };
  const safetyJson = JSON.stringify(safetyArchive);
  const restoredAt = new Date().toISOString();

  // 2. Run atomic transaction in safe FK order
  const tx = db.transaction(() => {
    // Delete child tables first
    db.exec(`
      DELETE FROM proctoring_logs;
      DELETE FROM notifications;
      DELETE FROM submission_attempts;
      DELETE FROM submissions;
      DELETE FROM exam_sessions;
      DELETE FROM questions;
      DELETE FROM exams;
      DELETE FROM exam_batches;
      DELETE FROM bank_questions;
      DELETE FROM question_banks;
      DELETE FROM classes;
      DELETE FROM users;
      DELETE FROM audit_logs;
    `);

    insertRowsWithAllowlist(
      'users',
      [
        'id',
        'username',
        'password_hash',
        'name',
        'role',
        'class_name',
        'room',
        'nisn_or_nip',
        'qr_code_token',
        'subject',
      ],
      archive.tables.users
    );

    insertRowsWithAllowlist(
      'classes',
      ['id', 'name', 'grade_level', 'homeroom_teacher', 'default_room', 'capacity', 'created_at'],
      archive.tables.classes
    );

    insertRowsWithAllowlist(
      'question_banks',
      [
        'id',
        'title',
        'subject',
        'grade_level',
        'description',
        'archived',
        'archived_at',
        'created_by',
        'created_at',
      ],
      archive.tables.questionBanks
    );

    insertRowsWithAllowlist(
      'bank_questions',
      [
        'id',
        'bank_id',
        'order_index',
        'type',
        'prompt',
        'image_url',
        'topic',
        'difficulty',
        'points',
        'options_json',
        'statements_json',
        'matching_pairs_json',
        'correct_answer_json',
        'rubric',
        'archived',
      ],
      archive.tables.bankQuestions
    );

    insertRowsWithAllowlist(
      'exam_batches',
      [
        'id',
        'name',
        'academic_year',
        'session_slot',
        'start_time',
        'end_time',
        'status',
        'unified_token_mode',
        'created_at',
      ],
      archive.tables.examBatches
    );

    insertRowsWithAllowlist(
      'exams',
      [
        'id',
        'title',
        'subject',
        'grade_level',
        'duration_minutes',
        'kkm',
        'token',
        'status',
        'max_violations',
        'shuffle_questions',
        'proctoring_enabled',
        'ai_proctoring_enabled',
        'require_token',
        'archived',
        'archived_at',
        'scheduled_at',
        'created_by',
        'batch_id',
        'session_slot',
        'room_assignment',
        'target_classes',
        'source_bank_id',
        'allow_student_review',
        'show_correct_answers',
      ],
      archive.tables.exams
    );

    insertRowsWithAllowlist(
      'questions',
      [
        'id',
        'exam_id',
        'order_index',
        'type',
        'prompt',
        'image_url',
        'topic',
        'difficulty',
        'points',
        'options_json',
        'statements_json',
        'matching_pairs_json',
        'correct_answer_json',
        'rubric',
        'archived',
      ],
      archive.tables.questions
    );

    insertRowsWithAllowlist(
      'exam_sessions',
      [
        'id',
        'exam_id',
        'student_id',
        'status',
        'answered_count',
        'total_questions',
        'violations_count',
        'max_violations',
        'integrity_score',
        'device_info',
        'last_heartbeat_at',
        'started_at',
        'submitted_at',
        'locked_at',
        'last_snapshot',
        'last_ai_summary',
        'sync_status',
        'extra_minutes',
        'attempt_type',
        'attempt_number',
        'remedial_policy',
        'previous_best_score',
        'followup_note',
      ],
      archive.tables.examSessions
    );

    insertRowsWithAllowlist(
      'submissions',
      [
        'id',
        'session_id',
        'exam_id',
        'student_id',
        'answers_json',
        'item_scores_json',
        'objective_score',
        'essay_score',
        'total_score',
        'max_score',
        'percentage',
        'passed_kkm',
        'e2ee_verified',
        'e2ee_digest',
        'teacher_feedback',
        'essay_graded',
        'synced_from_offline',
        'submitted_at',
        'graded_at',
        'attempt_type',
        'attempt_number',
        'raw_percentage',
        'remedial_policy',
      ],
      archive.tables.submissions
    );

    insertRowsWithAllowlist(
      'submission_attempts',
      [
        'id',
        'exam_id',
        'student_id',
        'attempt_number',
        'attempt_type',
        'remedial_policy',
        'objective_score',
        'essay_score',
        'total_score',
        'max_score',
        'raw_percentage',
        'final_percentage',
        'passed_kkm',
        'submitted_at',
      ],
      archive.tables.submissionAttempts
    );

    insertRowsWithAllowlist(
      'proctoring_logs',
      [
        'id',
        'session_id',
        'student_id',
        'exam_id',
        'source',
        'severity',
        'event_type',
        'description',
        'confidence',
        'snapshot_data_url',
        'created_at',
      ],
      archive.tables.proctoringLogs
    );

    insertRowsWithAllowlist(
      'notifications',
      ['id', 'user_id', 'title', 'message', 'category', 'is_read', 'metadata_json', 'created_at'],
      archive.tables.notifications
    );

    insertRowsWithAllowlist(
      'audit_logs',
      [
        'id',
        'actor_id',
        'actor_name',
        'actor_role',
        'category',
        'action',
        'target_label',
        'details_json',
        'created_at',
      ],
      archive.tables.auditLogs
    );

    // Restore only safe non-secret system_config keys
    const upsertCfg = db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)');
    for (const cfg of archive.tables.systemConfig) {
      const k = String(cfg.key || '');
      if (SAFE_CONFIG_KEYS.has(k)) {
        upsertCfg.run(k, String(cfg.value ?? ''));
      }
    }

    // Store safety snapshot & restore metadata
    upsertCfg.run('pre_restore_safety_backup', safetyJson);
    upsertCfg.run('last_restore_at', restoredAt);
  });

  tx();

  return {
    restoredCounts: getTableCounts(),
    restoredAt,
  };
}

export function resetDatabaseToDefault(): { counts: BackupTableCounts; resetAt: string } {
  const resetAt = new Date().toISOString();

  const tx = db.transaction(() => {
    db.exec(`
      DELETE FROM proctoring_logs;
      DELETE FROM notifications;
      DELETE FROM submission_attempts;
      DELETE FROM submissions;
      DELETE FROM exam_sessions;
      DELETE FROM questions;
      DELETE FROM exams;
      DELETE FROM exam_batches;
      DELETE FROM bank_questions;
      DELETE FROM question_banks;
      DELETE FROM classes;
      DELETE FROM webhook_deliveries;
      DELETE FROM lms_webhooks;
      DELETE FROM lms_api_keys;
      DELETE FROM audit_logs;
      DELETE FROM exam_minutes_archive;
      DELETE FROM users;
    `);

    db.prepare("DELETE FROM system_config WHERE key NOT IN ('rsa_private_key_pem', 'rsa_public_key_pem')").run();

    insertDefaultAdminUser();
  });

  tx();

  return {
    counts: getTableCounts(),
    resetAt,
  };
}
