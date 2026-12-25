import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import path from 'node:path';
import { hashApiKey, hashPassword, initRsaKeyPair } from './cryptoEngine.ts';
import type { Question, TeacherPermissions, UserProfile } from '../src/types/cbt.ts';

const DB_PATH = path.resolve(process.cwd(), 'niskala_cbt_smp.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('busy_timeout = 5000');
db.pragma('cache_size = -32000');
db.pragma('temp_store = MEMORY');
db.pragma('mmap_size = 268435456');
db.pragma('foreign_keys = ON');

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'teacher', 'student')),
      class_name TEXT NOT NULL DEFAULT '',
      room TEXT NOT NULL DEFAULT '',
      nisn_or_nip TEXT NOT NULL DEFAULT '',
      qr_code_token TEXT UNIQUE NOT NULL,
      subject TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS exams (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      kkm INTEGER NOT NULL DEFAULT 75,
      token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      max_violations INTEGER NOT NULL DEFAULT 3,
      shuffle_questions INTEGER NOT NULL DEFAULT 0,
      proctoring_enabled INTEGER NOT NULL DEFAULT 1,
      scheduled_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      order_index INTEGER NOT NULL,
      type TEXT NOT NULL,
      prompt TEXT NOT NULL,
      image_url TEXT,
      topic TEXT NOT NULL DEFAULT 'Umum',
      difficulty TEXT NOT NULL DEFAULT 'sedang',
      points INTEGER NOT NULL DEFAULT 10,
      options_json TEXT,
      statements_json TEXT,
      matching_pairs_json TEXT,
      correct_answer_json TEXT,
      rubric TEXT DEFAULT '',
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exam_sessions (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready',
      answered_count INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL DEFAULT 0,
      violations_count INTEGER NOT NULL DEFAULT 0,
      max_violations INTEGER NOT NULL DEFAULT 3,
      integrity_score INTEGER NOT NULL DEFAULT 100,
      device_info TEXT NOT NULL DEFAULT 'Web Browser',
      last_heartbeat_at TEXT NOT NULL,
      started_at TEXT,
      submitted_at TEXT,
      last_snapshot TEXT,
      last_ai_summary TEXT,
      sync_status TEXT NOT NULL DEFAULT 'synced',
      UNIQUE(exam_id, student_id),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS proctoring_logs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      exam_id TEXT NOT NULL,
      source TEXT NOT NULL,
      severity TEXT NOT NULL,
      event_type TEXT NOT NULL,
      description TEXT NOT NULL,
      confidence REAL,
      snapshot_data_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL UNIQUE,
      exam_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      answers_json TEXT NOT NULL,
      item_scores_json TEXT NOT NULL,
      objective_score REAL NOT NULL DEFAULT 0,
      essay_score REAL NOT NULL DEFAULT 0,
      total_score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 100,
      percentage REAL NOT NULL DEFAULT 0,
      passed_kkm INTEGER NOT NULL DEFAULT 0,
      e2ee_verified INTEGER NOT NULL DEFAULT 1,
      e2ee_digest TEXT NOT NULL,
      teacher_feedback TEXT DEFAULT '',
      essay_graded INTEGER NOT NULL DEFAULT 0,
      synced_from_offline INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT NOT NULL,
      graded_at TEXT
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lms_api_keys (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      platform TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS lms_webhooks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      target_url TEXT NOT NULL,
      secret_value TEXT NOT NULL,
      secret_hint TEXT NOT NULL,
      events_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_triggered_at TEXT,
      last_status INTEGER
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      webhook_id TEXT NOT NULL,
      event TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      success INTEGER NOT NULL,
      response_preview TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_batches (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026/2027',
      session_slot TEXT NOT NULL DEFAULT 'Sesi 1',
      start_time TEXT NOT NULL DEFAULT '07:30',
      end_time TEXT NOT NULL DEFAULT '09:00',
      status TEXT NOT NULL DEFAULT 'active',
      unified_token_mode INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      grade_level TEXT NOT NULL,
      homeroom_teacher TEXT NOT NULL DEFAULT '',
      default_room TEXT NOT NULL DEFAULT 'Lab Komputer 01',
      capacity INTEGER NOT NULL DEFAULT 32,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS question_banks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT DEFAULT NULL,
      created_by TEXT NOT NULL DEFAULT 'usr-admin-1',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bank_questions (
      id TEXT PRIMARY KEY,
      bank_id TEXT NOT NULL,
      order_index INTEGER NOT NULL,
      type TEXT NOT NULL,
      prompt TEXT NOT NULL,
      image_url TEXT,
      topic TEXT NOT NULL DEFAULT 'Umum',
      difficulty TEXT NOT NULL DEFAULT 'sedang',
      points INTEGER NOT NULL DEFAULT 10,
      options_json TEXT,
      statements_json TEXT,
      matching_pairs_json TEXT,
      correct_answer_json TEXT,
      rubric TEXT DEFAULT '',
      archived INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (bank_id) REFERENCES question_banks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS submission_attempts (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      attempt_type TEXT NOT NULL DEFAULT 'reguler',
      remedial_policy TEXT NOT NULL DEFAULT 'best_score',
      objective_score REAL NOT NULL DEFAULT 0,
      essay_score REAL NOT NULL DEFAULT 0,
      total_score REAL NOT NULL DEFAULT 0,
      max_score REAL NOT NULL DEFAULT 100,
      raw_percentage REAL NOT NULL DEFAULT 0,
      final_percentage REAL NOT NULL DEFAULT 0,
      passed_kkm INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      target_label TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_minutes_archive (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL,
      exam_title TEXT NOT NULL,
      exam_subject TEXT NOT NULL,
      room_name TEXT NOT NULL DEFAULT 'Semua Ruang',
      doc_number TEXT NOT NULL,
      proctor_name TEXT NOT NULL,
      proctor_notes TEXT NOT NULL DEFAULT '',
      registered_count INTEGER NOT NULL DEFAULT 0,
      present_count INTEGER NOT NULL DEFAULT 0,
      absent_count INTEGER NOT NULL DEFAULT 0,
      submitted_count INTEGER NOT NULL DEFAULT 0,
      locked_count INTEGER NOT NULL DEFAULT 0,
      total_violations INTEGER NOT NULL DEFAULT 0,
      absent_students_json TEXT NOT NULL DEFAULT '[]',
      saved_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing SQLite databases
  const examCols = (db.prepare('PRAGMA table_info(exams)').all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  if (!examCols.includes('batch_id')) {
    db.exec("ALTER TABLE exams ADD COLUMN batch_id TEXT DEFAULT ''");
  }
  if (!examCols.includes('session_slot')) {
    db.exec("ALTER TABLE exams ADD COLUMN session_slot TEXT DEFAULT 'Sesi 1'");
  }
  if (!examCols.includes('room_assignment')) {
    db.exec("ALTER TABLE exams ADD COLUMN room_assignment TEXT DEFAULT 'Lab Komputer 01-03'");
  }
  if (!examCols.includes('target_classes')) {
    db.exec("ALTER TABLE exams ADD COLUMN target_classes TEXT DEFAULT ''");
  }
  if (!examCols.includes('ai_proctoring_enabled')) {
    db.exec('ALTER TABLE exams ADD COLUMN ai_proctoring_enabled INTEGER NOT NULL DEFAULT 1');
  }
  if (!examCols.includes('require_token')) {
    db.exec('ALTER TABLE exams ADD COLUMN require_token INTEGER NOT NULL DEFAULT 1');
  }
  if (!examCols.includes('show_leaderboard')) {
    db.exec('ALTER TABLE exams ADD COLUMN show_leaderboard INTEGER NOT NULL DEFAULT 0');
  }
  if (!examCols.includes('archived')) {
    db.exec('ALTER TABLE exams ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  if (!examCols.includes('archived_at')) {
    db.exec('ALTER TABLE exams ADD COLUMN archived_at TEXT DEFAULT NULL');
  }
  if (!examCols.includes('source_bank_id')) {
    db.exec("ALTER TABLE exams ADD COLUMN source_bank_id TEXT DEFAULT ''");
  }
  if (!examCols.includes('allow_student_review')) {
    db.exec('ALTER TABLE exams ADD COLUMN allow_student_review INTEGER NOT NULL DEFAULT 0');
  }
  if (!examCols.includes('show_correct_answers')) {
    db.exec('ALTER TABLE exams ADD COLUMN show_correct_answers INTEGER NOT NULL DEFAULT 1');
  }
  if (!examCols.includes('is_simulation')) {
    db.exec('ALTER TABLE exams ADD COLUMN is_simulation INTEGER NOT NULL DEFAULT 0');
  }
  if (!examCols.includes('show_score_to_student')) {
    db.exec('ALTER TABLE exams ADD COLUMN show_score_to_student INTEGER NOT NULL DEFAULT 1');
  }
  if (!examCols.includes('require_fullscreen')) {
    db.exec('ALTER TABLE exams ADD COLUMN require_fullscreen INTEGER NOT NULL DEFAULT 0');
  }
  if (!examCols.includes('shuffle_options')) {
    db.exec('ALTER TABLE exams ADD COLUMN shuffle_options INTEGER NOT NULL DEFAULT 0');
  }

  const questionCols = (
    db.prepare('PRAGMA table_info(questions)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!questionCols.includes('archived')) {
    db.exec('ALTER TABLE questions ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  if (!questionCols.includes('neutral_mode')) {
    db.exec("ALTER TABLE questions ADD COLUMN neutral_mode TEXT NOT NULL DEFAULT 'normal'");
  }

  const sessionCols = (
    db.prepare('PRAGMA table_info(exam_sessions)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!sessionCols.includes('locked_at')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN locked_at TEXT DEFAULT NULL');
  }
  if (!sessionCols.includes('extra_minutes')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN extra_minutes INTEGER NOT NULL DEFAULT 0');
  }
  if (!sessionCols.includes('attempt_type')) {
    db.exec("ALTER TABLE exam_sessions ADD COLUMN attempt_type TEXT NOT NULL DEFAULT 'reguler'");
  }
  if (!sessionCols.includes('attempt_number')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN attempt_number INTEGER NOT NULL DEFAULT 1');
  }
  if (!sessionCols.includes('remedial_policy')) {
    db.exec("ALTER TABLE exam_sessions ADD COLUMN remedial_policy TEXT NOT NULL DEFAULT 'best_score'");
  }

  const userCols = (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  if (!userCols.includes('permissions_json')) {
    db.exec("ALTER TABLE users ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!sessionCols.includes('previous_best_score')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN previous_best_score REAL DEFAULT NULL');
  }
  if (!sessionCols.includes('followup_note')) {
    db.exec("ALTER TABLE exam_sessions ADD COLUMN followup_note TEXT NOT NULL DEFAULT ''");
  }
  if (!sessionCols.includes('lock_count')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN lock_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!sessionCols.includes('client_ip')) {
    db.exec("ALTER TABLE exam_sessions ADD COLUMN client_ip TEXT NOT NULL DEFAULT ''");
  }
  if (!sessionCols.includes('location_lat')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN location_lat REAL DEFAULT NULL');
  }
  if (!sessionCols.includes('location_lng')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN location_lng REAL DEFAULT NULL');
  }
  if (!sessionCols.includes('location_accuracy')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN location_accuracy INTEGER DEFAULT NULL');
  }
  if (!sessionCols.includes('location_distance_m')) {
    db.exec('ALTER TABLE exam_sessions ADD COLUMN location_distance_m INTEGER DEFAULT NULL');
  }
  db.exec(
    "UPDATE exam_sessions SET locked_at = last_heartbeat_at WHERE status = 'locked' AND (locked_at IS NULL OR locked_at = '')"
  );

  const subCols = (
    db.prepare('PRAGMA table_info(submissions)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!subCols.includes('attempt_type')) {
    db.exec("ALTER TABLE submissions ADD COLUMN attempt_type TEXT NOT NULL DEFAULT 'reguler'");
  }
  if (!subCols.includes('attempt_number')) {
    db.exec('ALTER TABLE submissions ADD COLUMN attempt_number INTEGER NOT NULL DEFAULT 1');
  }
  if (!subCols.includes('raw_percentage')) {
    db.exec('ALTER TABLE submissions ADD COLUMN raw_percentage REAL DEFAULT NULL');
  }
  if (!subCols.includes('remedial_policy')) {
    db.exec("ALTER TABLE submissions ADD COLUMN remedial_policy TEXT NOT NULL DEFAULT 'best_score'");
  }

  // Performance indexes for 10,000+ users, exams, sessions, and submission history
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_role_class ON users(role, class_name, name);
    CREATE INDEX IF NOT EXISTS idx_users_nisn ON users(nisn_or_nip);
    CREATE INDEX IF NOT EXISTS idx_exams_status_scheduled ON exams(status, scheduled_at DESC);
    CREATE INDEX IF NOT EXISTS idx_exams_batch_grade ON exams(batch_id, grade_level);
    CREATE INDEX IF NOT EXISTS idx_questions_exam_order ON questions(exam_id, order_index);
    CREATE INDEX IF NOT EXISTS idx_bank_questions_bank_order ON bank_questions(bank_id, order_index);
    CREATE INDEX IF NOT EXISTS idx_sessions_exam_status ON exam_sessions(exam_id, status, last_heartbeat_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_student ON exam_sessions(student_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_heartbeat ON exam_sessions(last_heartbeat_at DESC);
    CREATE INDEX IF NOT EXISTS idx_proctoring_session_time ON proctoring_logs(session_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_proctoring_created ON proctoring_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_submissions_exam_time ON submissions(exam_id, submitted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_submissions_student_time ON submissions(student_id, submitted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_submissions_time ON submissions(submitted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_attempts_exam_student ON submission_attempts(exam_id, student_id, attempt_number);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_category_role ON audit_logs(category, actor_role, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);
  `);

  const loadConfig = (key: string): string | null => {
    const row = db.prepare('SELECT value FROM system_config WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  };
  const saveConfig = (key: string, value: string): void => {
    db.prepare('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)').run(key, value);
  };

  initRsaKeyPair(loadConfig, saveConfig);
  seedInitialData();
}

export function insertDefaultAdminUser(): void {
  const adminPass = hashPassword('admin123');
  db.prepare(`
    INSERT INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'usr-admin-1',
    'admin',
    adminPass,
    'Administrator',
    'admin',
    'Tim Proktor',
    'Ruang Server Utama',
    'admin',
    'QR-ADM-001',
    'Proktor Utama'
  );
}

function seedInitialData(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existingUsers.count > 0) {
    return;
  }

  insertDefaultAdminUser();
  return;


  const now = new Date();
  const iso = (offsetMinutes = 0) => new Date(now.getTime() + offsetMinutes * 60_000).toISOString();

  // Seed users (Admin, Teachers, 8 SMP Students)
  const insertUser = db.prepare(`
    INSERT INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const demoPass = hashPassword('smp12345');
  const adminPass = hashPassword('admin123');
  const teacherPass = hashPassword('guru123');

  const usersSeed = [
    ['usr-admin-1', 'admin01', adminPass, 'Drs. Hendra Wijaya, M.Pd.', 'admin', 'Tim Proktor', 'Ruang Server Utama', '197504122005011002', 'QR-ADM-001', 'Proktor Utama'],
    ['usr-teacher-1', 'guru01', teacherPass, 'Ratna Sari, S.Pd.', 'teacher', 'MGMP IPA', 'Ruang Guru', '198608192011012008', 'QR-GRU-001', 'IPA Terpadu'],
    ['usr-teacher-2', 'guru02', teacherPass, 'Budi Santoso, S.Pd.', 'teacher', 'MGMP Matematika', 'Ruang Guru', '198402112010011005', 'QR-GRU-002', 'Matematika'],
    ['usr-stu-1', '0091234561', demoPass, 'Alya Putri Ramadhani', 'student', 'IX-A', 'Lab Komputer 01', '0091234561', 'QR-SMP-IXA-01', ''],
    ['usr-stu-2', '0091234562', demoPass, 'Dimas Pratama Nugroho', 'student', 'IX-A', 'Lab Komputer 01', '0091234562', 'QR-SMP-IXA-02', ''],
    ['usr-stu-3', '0091234563', demoPass, 'Nabila Zahra Kusuma', 'student', 'IX-A', 'Lab Komputer 01', '0091234563', 'QR-SMP-IXA-03', ''],
    ['usr-stu-4', '0091234564', demoPass, 'Rafi Akbar Maulana', 'student', 'IX-A', 'Lab Komputer 01', '0091234564', 'QR-SMP-IXA-04', ''],
    ['usr-stu-5', '0091234565', demoPass, 'Siti Aisyah Lestari', 'student', 'IX-B', 'Lab Komputer 02', '0091234565', 'QR-SMP-IXB-01', ''],
    ['usr-stu-6', '0091234566', demoPass, 'Bagas Adi Saputra', 'student', 'IX-B', 'Lab Komputer 02', '0091234566', 'QR-SMP-IXB-02', ''],
    ['usr-stu-7', '0091234567', demoPass, 'Citra Dewi Anggraini', 'student', 'IX-B', 'Lab Komputer 02', '0091234567', 'QR-SMP-IXB-03', ''],
    ['usr-stu-8', '0091234568', demoPass, 'Farhan Rizky Hakim', 'student', 'IX-B', 'Lab Komputer 02', '0091234568', 'QR-SMP-IXB-04', ''],
  ];

  for (const u of usersSeed) {
    insertUser.run(...u);
  }

  // Seed 2 Exams
  const insertExam = db.prepare(`
    INSERT INTO exams (id, title, subject, grade_level, duration_minutes, kkm, token, status, max_violations, shuffle_questions, proctoring_enabled, scheduled_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertExam.run(
    'exam-ipa-9',
    'Penilaian Akhir Semester (PAS) — IPA Terpadu',
    'IPA Terpadu',
    'Kelas IX',
    60,
    75,
    'IPA926',
    'active',
    3,
    0,
    1,
    iso(-30),
    'usr-teacher-1'
  );

  insertExam.run(
    'exam-mtk-9',
    'Tryout Ujian Sekolah — Matematika SMP',
    'Matematika',
    'Kelas IX',
    45,
    75,
    'MTK926',
    'active',
    3,
    0,
    1,
    iso(-180),
    'usr-teacher-2'
  );

  // Seed Questions for Exam 1 (All 5 CBTSchool question types + 2 generated diagram images!)
  const insertQuestion = db.prepare(`
    INSERT INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ipaQuestions = [
    {
      id: 'q-ipa-1',
      examId: 'exam-ipa-9',
      orderIndex: 1,
      type: 'single_choice',
      prompt:
        'Perhatikan diagram penampang sel tumbuhan di bawah ini. Organel berwarna hijau yang berfungsi sebagai tempat berlangsungnya proses fotosintesis serta organel berukuran besar yang menjaga tekanan turgor sel secara berturut-turut adalah...',
      imageUrl: '/src/assets/images/soal_ipa_sel_tumbuhan_1796355890730.jpg',
      topic: 'Struktur & Fungsi Sel',
      difficulty: 'mudah',
      points: 15,
      options: [
        { id: 'A', label: 'A', text: 'Kloroplas dan Vakuola Sentral' },
        { id: 'B', label: 'B', text: 'Mitokondria dan Ribosom' },
        { id: 'C', label: 'C', text: 'Badan Golgi dan Nukleus' },
        { id: 'D', label: 'D', text: 'Lisosom dan Retikulum Endoplasma' },
      ],
      correctAnswer: 'A',
    },
    {
      id: 'q-ipa-2',
      examId: 'exam-ipa-9',
      orderIndex: 2,
      type: 'single_choice',
      prompt:
        'Perhatikan skema rangkaian listrik campuran berikut. Jika nilai R1 = 4 Ω, R2 = 6 Ω, dan R3 = 3 Ω dihubungkan pada sumber tegangan 12 Volt (hambatan dalam diabaikan), maka besar hambatan pengganti total rangkaian tersebut adalah...',
      imageUrl: '/src/assets/images/soal_ipa_rangkaian_listrik_1796355894824.jpg',
      topic: 'Listrik Dinamis',
      difficulty: 'sedang',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: '13 Ω' },
        { id: 'B', label: 'B', text: '6 Ω' },
        { id: 'C', label: 'C', text: '8 Ω' },
        { id: 'D', label: 'D', text: '5 Ω' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-ipa-3',
      examId: 'exam-ipa-9',
      orderIndex: 3,
      type: 'complex_choice',
      prompt:
        'Pilih SEMUA pernyataan yang benar mengenai penerapan bioteknologi modern di bidang pangan dan kesehatan (dapat memilih lebih dari satu jawaban):',
      imageUrl: null,
      topic: 'Bioteknologi',
      difficulty: 'sedang',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: 'Produksi hormon insulin manusia menggunakan teknik DNA rekombinan pada bakteri E. coli' },
        { id: 'B', label: 'B', text: 'Pembuatan tempe dari kedelai memanfaatkan jamur Rhizopus oryzae secara konvensional' },
        { id: 'C', label: 'C', text: 'Kultur jaringan menghasilkan bibit tanaman unggul dalam jumlah besar dan sifat seragam' },
        { id: 'D', label: 'D', text: 'Pembuatan antibodi monoklonal melalui fusi sel limfosit B dan sel mieloma (hibridoma)' },
      ],
      correctAnswer: ['A', 'C', 'D'],
    },
    {
      id: 'q-ipa-4',
      examId: 'exam-ipa-9',
      orderIndex: 4,
      type: 'true_false',
      prompt:
        'Tentukan apakah setiap pernyataan berikut tentang sistem pewarisan sifat (Genetika Mendel) bernilai BENAR atau SALAH:',
      imageUrl: null,
      topic: 'Pewarisan Sifat',
      difficulty: 'sedang',
      points: 15,
      statements: [
        { id: 's1', text: 'Persilangan monohibrid dominan penuh antar heterozigot (Aa × Aa) menghasilkan rasio fenotipe 3 : 1.' },
        { id: 's2', text: 'Alel resesif akan selalu muncul pada fenotipe meskipun hanya terdapat satu salinan gen.' },
        { id: 's3', text: 'Kromosom penentu jenis kelamin laki-laki pada manusia memiliki pasangan XY.' },
      ],
      correctAnswer: { s1: true, s2: false, s3: true },
    },
    {
      id: 'q-ipa-5',
      examId: 'exam-ipa-9',
      orderIndex: 5,
      type: 'matching',
      prompt:
        'Jodohkan besaran fisika di kolom kiri dengan satuan SI dan alat ukurnya yang paling tepat di kolom kanan:',
      imageUrl: null,
      topic: 'Pengukuran & Listrik',
      difficulty: 'mudah',
      points: 15,
      matchingPairs: [
        { id: 'm1', left: 'Kuat Arus Listrik', right: 'Ampere (Amperemeter)' },
        { id: 'm2', left: 'Beda Potensial Listrik', right: 'Volt (Voltmeter)' },
        { id: 'm3', left: 'Hambatan Listrik', right: 'Ohm (Ohmmeter)' },
      ],
      correctAnswer: {
        m1: 'Ampere (Amperemeter)',
        m2: 'Volt (Voltmeter)',
        m3: 'Ohm (Ohmmeter)',
      },
    },
    {
      id: 'q-ipa-6',
      examId: 'exam-ipa-9',
      orderIndex: 6,
      type: 'essay',
      prompt:
        'Jelaskan secara singkat bagaimana prinsip kerja transformator (trafo) step-down dalam sistem distribusi listrik ke rumah tangga, serta sebutkan 2 contoh perangkat rumah tangga yang memanfaatkannya!',
      imageUrl: null,
      topic: 'Kemagnetan & Induksi Elektromagnetik',
      difficulty: 'sukar',
      points: 15,
      correctAnswer: '',
      rubric:
        'Skor 15 jika menjelaskan penurunan tegangan karena jumlah lilitan sekunder lebih sedikit dari primer (Ns < Np) berdasarkan induksi elektromagnetik (10 poin) dan menyebutkan 2 contoh benar seperti adaptor charger laptop/HP, televisi, atau radio (5 poin).',
    },
  ];

  for (const q of ipaQuestions) {
    insertQuestion.run(
      q.id,
      q.examId,
      q.orderIndex,
      q.type,
      q.prompt,
      q.imageUrl,
      q.topic,
      q.difficulty,
      q.points,
      q.options ? JSON.stringify(q.options) : null,
      q.statements ? JSON.stringify(q.statements) : null,
      q.matchingPairs ? JSON.stringify(q.matchingPairs) : null,
      JSON.stringify(q.correctAnswer),
      q.rubric || ''
    );
  }

  // Seed Questions for Exam 2 (Matematika SMP — all 5 types)
  const mtkQuestions = [
    {
      id: 'q-mtk-1',
      examId: 'exam-mtk-9',
      orderIndex: 1,
      type: 'single_choice',
      prompt: 'Akar-akar persamaan kuadrat x² - 7x + 12 = 0 adalah...',
      imageUrl: null,
      topic: 'Persamaan Kuadrat',
      difficulty: 'mudah',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: 'x = 2 atau x = 6' },
        { id: 'B', label: 'B', text: 'x = 3 atau x = 4' },
        { id: 'C', label: 'C', text: 'x = -3 atau x = -4' },
        { id: 'D', label: 'D', text: 'x = 1 atau x = 12' },
      ],
      correctAnswer: 'B',
    },
    {
      id: 'q-mtk-2',
      examId: 'exam-mtk-9',
      orderIndex: 2,
      type: 'complex_choice',
      prompt: 'Pilih SEMUA sifat bangun ruang tabung yang bernilai benar:',
      imageUrl: null,
      topic: 'Bangun Ruang Sisi Lengkung',
      difficulty: 'sedang',
      points: 20,
      options: [
        { id: 'A', label: 'A', text: 'Memiliki alas dan tutup berbentuk lingkaran kongruen' },
        { id: 'B', label: 'B', text: 'Volume tabung dirumuskan V = π × r² × t' },
        { id: 'C', label: 'C', text: 'Memiliki 4 titik sudut pada rusuk lengkungnya' },
        { id: 'D', label: 'D', text: 'Selimut tabung jika dibentangkan berbentuk persegi panjang' },
      ],
      correctAnswer: ['A', 'B', 'D'],
    },
    {
      id: 'q-mtk-3',
      examId: 'exam-mtk-9',
      orderIndex: 3,
      type: 'true_false',
      prompt: 'Evaluasi kebenaran pernyataan tentang Teorema Pythagoras berikut:',
      imageUrl: null,
      topic: 'Teorema Pythagoras',
      difficulty: 'mudah',
      points: 20,
      statements: [
        { id: 'ms1', text: 'Bilangan 6, 8, dan 10 merupakan tripel Pythagoras.' },
        { id: 'ms2', text: 'Sisi miring (hipotenusa) selalu merupakan sisi terpendek pada segitiga siku-siku.' },
      ],
      correctAnswer: { ms1: true, ms2: false },
    },
    {
      id: 'q-mtk-4',
      examId: 'exam-mtk-9',
      orderIndex: 4,
      type: 'matching',
      prompt: 'Pasangkan transformasi geometri berikut dengan efek utamanya terhadap titik P(x, y):',
      imageUrl: null,
      topic: 'Transformasi Geometri',
      difficulty: 'sedang',
      points: 20,
      matchingPairs: [
        { id: 'mm1', left: 'Refleksi terhadap sumbu-X', right: 'P\'(x, -y)' },
        { id: 'mm2', left: 'Refleksi terhadap sumbu-Y', right: 'P\'(-x, y)' },
        { id: 'mm3', left: 'Dilatasi pusat O(0,0) faktor k', right: 'P\'(kx, ky)' },
      ],
      correctAnswer: {
        mm1: 'P\'(x, -y)',
        mm2: 'P\'(-x, y)',
        mm3: 'P\'(kx, ky)',
      },
    },
    {
      id: 'q-mtk-5',
      examId: 'exam-mtk-9',
      orderIndex: 5,
      type: 'essay',
      prompt:
        'Sebuah taman berbentuk persegi panjang berukuran 20 m × 15 m. Di sekeliling tepi dalam taman dibuat jalan setapak selebar 2 m. Hitunglah luas jalan setapak tersebut beserta langkah perhitungannya!',
      imageUrl: null,
      topic: 'Bangun Datar',
      difficulty: 'sedang',
      points: 20,
      correctAnswer: '',
      rubric:
        'Luas total = 20 × 15 = 300 m². Ukuran dalam = (20-4) × (15-4) = 16 × 11 = 176 m². Luas jalan = 300 - 176 = 124 m².',
    },
  ];

  for (const q of mtkQuestions) {
    insertQuestion.run(
      q.id,
      q.examId,
      q.orderIndex,
      q.type,
      q.prompt,
      q.imageUrl,
      q.topic,
      q.difficulty,
      q.points,
      q.options ? JSON.stringify(q.options) : null,
      q.statements ? JSON.stringify(q.statements) : null,
      q.matchingPairs ? JSON.stringify(q.matchingPairs) : null,
      JSON.stringify(q.correctAnswer),
      q.rubric || ''
    );
  }

  // Seed realistic Exam Sessions, Submissions, and Proctoring Logs for Exam 1 (so Admin Monitor & Teacher Analytics have rich live data right away!)
  // Keep Alya (usr-stu-1) READY to take Exam 1 fresh, and GRADED on Exam 2 with a real notification!
  const insertSession = db.prepare(`
    INSERT INTO exam_sessions (
      id, exam_id, student_id, status, answered_count, total_questions, violations_count,
      max_violations, integrity_score, device_info, last_heartbeat_at, started_at, submitted_at, last_ai_summary, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertSubmission = db.prepare(`
    INSERT INTO submissions (
      id, session_id, exam_id, student_id, answers_json, item_scores_json, objective_score, essay_score,
      total_score, max_score, percentage, passed_kkm, e2ee_verified, e2ee_digest, teacher_feedback,
      essay_graded, synced_from_offline, submitted_at, graded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertLog = db.prepare(`
    INSERT INTO proctoring_logs (id, session_id, student_id, exam_id, source, severity, event_type, description, confidence, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Exam 1 sessions:
  // usr-stu-2 (Dimas): Graded 92
  insertSession.run('ses-ipa-2', 'exam-ipa-9', 'usr-stu-2', 'graded', 6, 6, 0, 3, 98, 'Chrome 134 / Windows 11', iso(-12), iso(-52), iso(-12), 'Wajah tunggal menghadap layar stabil', 'synced');
  insertSubmission.run(
    'sub-ipa-2', 'ses-ipa-2', 'exam-ipa-9', 'usr-stu-2',
    JSON.stringify({
      'q-ipa-1': 'A', 'q-ipa-2': 'B', 'q-ipa-3': ['A', 'C', 'D'],
      'q-ipa-4': { s1: true, s2: false, s3: true },
      'q-ipa-5': { m1: 'Ampere (Amperemeter)', m2: 'Volt (Voltmeter)', m3: 'Ohm (Ohmmeter)' },
      'q-ipa-6': 'Trafo step-down menurunkan tegangan AC dengan lilitan sekunder lebih sedikit dari lilitan primer melalui induksi elektromagnetik. Contohnya charger HP dan adaptor televisi.'
    }),
    JSON.stringify({ 'q-ipa-1': 15, 'q-ipa-2': 20, 'q-ipa-3': 20, 'q-ipa-4': 15, 'q-ipa-5': 15, 'q-ipa-6': 13 }),
    85, 13, 98, 100, 98, 1, 1, crypto.createHash('sha256').update('sub-ipa-2').digest('hex'),
    'Penjelasan prinsip kerja trafo sangat runtut dan tepat.', 1, 0, iso(-12), iso(-8)
  );

  // usr-stu-3 (Nabila): Submitted (Essay waiting teacher grading, objective 70/85)
  insertSession.run('ses-ipa-3', 'exam-ipa-9', 'usr-stu-3', 'submitted', 6, 6, 1, 3, 88, 'Safari / iPadOS 18', iso(-6), iso(-48), iso(-6), 'Terdeteksi menoleh singkat ke samping (1x peringatan)', 'synced');
  insertSubmission.run(
    'sub-ipa-3', 'ses-ipa-3', 'exam-ipa-9', 'usr-stu-3',
    JSON.stringify({
      'q-ipa-1': 'A', 'q-ipa-2': 'B', 'q-ipa-3': ['A', 'C'],
      'q-ipa-4': { s1: true, s2: false, s3: true },
      'q-ipa-5': { m1: 'Ampere (Amperemeter)', m2: 'Volt (Voltmeter)', m3: 'Ohm (Ohmmeter)' },
      'q-ipa-6': 'Trafo step-down digunakan untuk menurunkan tegangan listrik PLN sebelum masuk ke perangkat elektronik rumah seperti adaptor laptop dan radio karena jumlah lilitan sekunder lebih sedikit.'
    }),
    JSON.stringify({ 'q-ipa-1': 15, 'q-ipa-2': 20, 'q-ipa-3': 13.3, 'q-ipa-4': 15, 'q-ipa-5': 15, 'q-ipa-6': 0 }),
    78.3, 0, 78.3, 100, 78.3, 1, 1, crypto.createHash('sha256').update('sub-ipa-3').digest('hex'),
    '', 0, 1, iso(-6), null
  );
  insertLog.run('log-seed-1', 'ses-ipa-3', 'usr-stu-3', 'exam-ipa-9', 'ai_vision', 'warning', 'looking_away', 'AI Proctoring mendeteksi arah pandangan menjauh dari layar > 4 detik.', 0.84, iso(-22));

  // usr-stu-4 (Rafi): In-Progress actively working (4/6 answered, 1 warning)
  insertSession.run('ses-ipa-4', 'exam-ipa-9', 'usr-stu-4', 'in_progress', 4, 6, 1, 3, 86, 'Edge 133 / Windows 10', iso(-1), iso(-25), null, 'Wajah terverifikasi di tengah kamera', 'synced');
  insertLog.run('log-seed-2', 'ses-ipa-4', 'usr-stu-4', 'exam-ipa-9', 'browser_anticheat', 'warning', 'tab_switch', 'Siswa sempat berpindah tab browser (Peringatan 1/3).', 1.0, iso(-14));

  // usr-stu-5 (Siti Aisyah): Graded 84 (synced from offline!)
  insertSession.run('ses-ipa-5', 'exam-ipa-9', 'usr-stu-5', 'graded', 6, 6, 0, 3, 96, 'Chrome Mobile / Android 14', iso(-15), iso(-55), iso(-15), 'Kamera stabil sepanjang sesi', 'synced');
  insertSubmission.run(
    'sub-ipa-5', 'ses-ipa-5', 'exam-ipa-9', 'usr-stu-5',
    JSON.stringify({
      'q-ipa-1': 'A', 'q-ipa-2': 'C', 'q-ipa-3': ['A', 'C', 'D'],
      'q-ipa-4': { s1: true, s2: false, s3: true },
      'q-ipa-5': { m1: 'Ampere (Amperemeter)', m2: 'Volt (Voltmeter)', m3: 'Ohm (Ohmmeter)' },
      'q-ipa-6': 'Menurunkan tegangan tinggi dari gardu ke 220V atau tegangan DC lebih kecil dengan jumlah lilitan sekunder lebih sedikit dari primer. Contoh: charger ponsel dan speaker aktif.'
    }),
    JSON.stringify({ 'q-ipa-1': 15, 'q-ipa-2': 0, 'q-ipa-3': 20, 'q-ipa-4': 15, 'q-ipa-5': 15, 'q-ipa-6': 14 }),
    65, 14, 79, 100, 79, 1, 1, crypto.createHash('sha256').update('sub-ipa-5').digest('hex'),
    'Bagus! Periksa kembali perhitungan hambatan paralel pada soal nomor 2.', 1, 1, iso(-15), iso(-10)
  );

  // usr-stu-6 (Bagas): LOCKED due to 3 violations (so Admin can test real Unlock / Reset Device immediately!)
  insertSession.run('ses-ipa-6', 'exam-ipa-9', 'usr-stu-6', 'locked', 3, 6, 3, 3, 42, 'Chrome 134 / Android 13', iso(-2), iso(-31), null, 'Pelanggaran 3/3: Terdeteksi objek ponsel di dekat layar', 'synced');
  insertLog.run('log-seed-3', 'ses-ipa-6', 'usr-stu-6', 'exam-ipa-9', 'browser_anticheat', 'warning', 'window_blur', 'Jendela ujian kehilangan fokus (Peringatan 1/3).', 1.0, iso(-19));
  insertLog.run('log-seed-4', 'ses-ipa-6', 'usr-stu-6', 'exam-ipa-9', 'ai_vision', 'warning', 'looking_away', 'AI mendeteksi kepala menunduk berulang ke luar frame (Peringatan 2/3).', 0.89, iso(-11));
  insertLog.run('log-seed-5', 'ses-ipa-6', 'usr-stu-6', 'exam-ipa-9', 'ai_vision', 'critical', 'phone_or_device', 'AI mendeteksi gawai sekunder di dekat meja ujian. Sesi otomatis dikunci (3/3).', 0.94, iso(-3));

  // usr-stu-7 (Citra): Graded 66 (Remedial < KKM 75)
  insertSession.run('ses-ipa-7', 'exam-ipa-9', 'usr-stu-7', 'graded', 6, 6, 0, 3, 95, 'Chrome 134 / Chromebook', iso(-18), iso(-58), iso(-18), 'Normal, fokus penuh pada ujian', 'synced');
  insertSubmission.run(
    'sub-ipa-7', 'ses-ipa-7', 'exam-ipa-9', 'usr-stu-7',
    JSON.stringify({
      'q-ipa-1': 'A', 'q-ipa-2': 'A', 'q-ipa-3': ['A', 'B'],
      'q-ipa-4': { s1: true, s2: true, s3: true },
      'q-ipa-5': { m1: 'Ampere (Amperemeter)', m2: 'Ohm (Ohmmeter)', m3: 'Volt (Voltmeter)' },
      'q-ipa-6': 'Trafo step down menurunkan arus dan tegangan di rumah seperti untuk TV.'
    }),
    JSON.stringify({ 'q-ipa-1': 15, 'q-ipa-2': 0, 'q-ipa-3': 6.7, 'q-ipa-4': 10, 'q-ipa-5': 5, 'q-ipa-6': 8 }),
    36.7, 8, 44.7, 100, 44.7, 0, 1, crypto.createHash('sha256').update('sub-ipa-7').digest('hex'),
    'Perlu pendalaman materi rangkaian listrik paralel dan genetika Mendel. Silakan ikuti jadwal remedial.', 1, 0, iso(-18), iso(-11)
  );

  // usr-stu-8 (Farhan): Graded 91
  insertSession.run('ses-ipa-8', 'exam-ipa-9', 'usr-stu-8', 'graded', 6, 6, 0, 3, 99, 'Firefox / Linux', iso(-20), iso(-59), iso(-20), 'Normal sepanjang sesi', 'synced');
  insertSubmission.run(
    'sub-ipa-8', 'ses-ipa-8', 'exam-ipa-9', 'usr-stu-8',
    JSON.stringify({
      'q-ipa-1': 'A', 'q-ipa-2': 'B', 'q-ipa-3': ['A', 'C', 'D'],
      'q-ipa-4': { s1: true, s2: false, s3: true },
      'q-ipa-5': { m1: 'Ampere (Amperemeter)', m2: 'Volt (Voltmeter)', m3: 'Ohm (Ohmmeter)' },
      'q-ipa-6': 'Transformator step-down memiliki jumlah lilitan sekunder lebih kecil daripada lilitan primer sehingga menurunkan tegangan listrik. Contoh: adaptor laptop dan charger HP.'
    }),
    JSON.stringify({ 'q-ipa-1': 15, 'q-ipa-2': 20, 'q-ipa-3': 20, 'q-ipa-4': 15, 'q-ipa-5': 15, 'q-ipa-6': 15 }),
    85, 15, 100, 100, 100, 1, 1, crypto.createHash('sha256').update('sub-ipa-8').digest('hex'),
    'Sempurna! Penguasaan konsep dan analisis soal sangat baik.', 1, 0, iso(-20), iso(-12)
  );

  // Also seed Exam 2 graded result for Alya (usr-stu-1) so she sees a real history + automated notification!
  insertSession.run('ses-mtk-1', 'exam-mtk-9', 'usr-stu-1', 'graded', 5, 5, 0, 3, 100, 'Chrome 134 / Windows 11', iso(-120), iso(-165), iso(-120), 'Verifikasi AI Proctoring normal 100%', 'synced');
  insertSubmission.run(
    'sub-mtk-1', 'ses-mtk-1', 'exam-mtk-9', 'usr-stu-1',
    JSON.stringify({
      'q-mtk-1': 'B', 'q-mtk-2': ['A', 'B', 'D'],
      'q-mtk-3': { ms1: true, ms2: false },
      'q-mtk-4': { mm1: 'P\'(x, -y)', mm2: 'P\'(-x, y)', mm3: 'P\'(kx, ky)' },
      'q-mtk-5': 'Luas taman total = 20 x 15 = 300 m². Ukuran bagian dalam = 16 x 11 = 176 m². Jadi luas jalan setapak = 300 - 176 = 124 m².'
    }),
    JSON.stringify({ 'q-mtk-1': 20, 'q-mtk-2': 20, 'q-mtk-3': 20, 'q-mtk-4': 20, 'q-mtk-5': 18 }),
    80, 18, 98, 100, 98, 1, 1, crypto.createHash('sha256').update('sub-mtk-1').digest('hex'),
    'Langkah perhitungan sangat rapi dan sistematis. Pertahankan prestasimu!', 1, 0, iso(-120), iso(-90)
  );

  // Seed Notification for Alya
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, is_read, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'notif-seed-1',
    'usr-stu-1',
    'Nilai Tryout Matematika Telah Dipublikasikan',
    'Hasil penilaian Tryout Ujian Sekolah — Matematika SMP Anda telah diunggah oleh Budi Santoso, S.Pd. Nilai akhir: 98/100 (Tuntas KKM 75).',
    'grade_published',
    0,
    JSON.stringify({ examId: 'exam-mtk-9', score: 98, passedKkm: true }),
    iso(-90)
  );

  // Seed default LMS API key & Webhook config (safe non-secret demo prefix)
  const defaultRawKey = `nk_live_${crypto.randomBytes(12).toString('hex')}`;
  db.prepare(`
    INSERT INTO lms_api_keys (id, label, platform, key_prefix, key_hash, created_at, active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).run('key-seed-1', 'Sinkronisasi Moodle Sekolah', 'Moodle 4.x', defaultRawKey.slice(0, 14) + '...', hashApiKey(defaultRawKey), iso(-300));

  db.prepare(`
    INSERT INTO lms_webhooks (id, name, platform, target_url, secret_value, secret_hint, events_json, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    'wh-seed-1',
    'Webhook Rekap Nilai SIAKAD / Moodle',
    'Moodle LMS',
    'https://lms.smpn1-contoh.sch.id/webservice/cbt/webhook',
    `whsec_${crypto.randomBytes(16).toString('hex')}`,
    'whsec_••••••',
    JSON.stringify(['submission.graded', 'session.submitted']),
    iso(-240)
  );
}

function seedCrossGradeBatches(): void {
  const now = new Date();
  const iso = (offsetMinutes = 0) => new Date(now.getTime() + offsetMinutes * 60_000).toISOString();

  const existingBatch = db.prepare('SELECT COUNT(*) as count FROM exam_batches').get() as {
    count: number;
  };
  if (existingBatch.count > 0) {
    seedCrossGradeLiveSessions(iso);
    return;
  }

  const demoPass = hashPassword('smp12345');

  // 1. Create simultaneous cross-grade exam waves
  db.prepare(`
    INSERT INTO exam_batches (id, name, academic_year, session_slot, start_time, end_time, status, unified_token_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'batch-pas-sesi-1',
    'PAS Ganjil Serentak Lintas Jenjang (VII, VIII, IX)',
    '2026/2027',
    'Sesi 1',
    '07:30',
    '09:00',
    'active',
    0,
    iso(-60)
  );

  db.prepare(`
    INSERT INTO exam_batches (id, name, academic_year, session_slot, start_time, end_time, status, unified_token_mode, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'batch-tryout-sesi-2',
    'Asesmen Literasi & Numerasi Serentak',
    '2026/2027',
    'Sesi 2',
    '09:30',
    '11:00',
    'active',
    0,
    iso(-180)
  );

  // Link existing Grade IX exams to simultaneous batches
  db.prepare(`
    UPDATE exams SET batch_id = 'batch-pas-sesi-1', session_slot = 'Sesi 1', room_assignment = 'Lab Komputer 01 & 02'
    WHERE id = 'exam-ipa-9'
  `).run();
  db.prepare(`
    UPDATE exams SET batch_id = 'batch-tryout-sesi-2', session_slot = 'Sesi 2', room_assignment = 'Lab Komputer 01'
    WHERE id = 'exam-mtk-9'
  `).run();

  // 2. Seed Grade VII & VIII students idempotently
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, username, password_hash, name, role, class_name, room, nisn_or_nip, qr_code_token, subject)
    VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?, '')
  `);

  const extraStudents = [
    ['usr-stu-7a-1', '0071234501', demoPass, 'Rizky Maulana Yusuf', 'VII-A', 'Lab Komputer 03', '0071234501', 'QR-SMP-VIIA-01'],
    ['usr-stu-7b-1', '0071234502', demoPass, 'Putri Maharani Dewi', 'VII-B', 'Lab Komputer 03', '0071234502', 'QR-SMP-VIIB-01'],
    ['usr-stu-8a-1', '0081234501', demoPass, 'Fajar Ramadhan Putra', 'VIII-A', 'Lab Komputer 04', '0081234501', 'QR-SMP-VIIIA-01'],
    ['usr-stu-8b-1', '0081234502', demoPass, 'Intan Permata Sari', 'VIII-B', 'Lab Komputer 04', '0081234502', 'QR-SMP-VIIIB-01'],
  ];
  for (const s of extraStudents) {
    insertUser.run(...s);
  }

  // 3. Seed Grade VII & VIII Exams inside batch-pas-sesi-1
  const insertExam = db.prepare(`
    INSERT OR IGNORE INTO exams (
      id, title, subject, grade_level, duration_minutes, kkm, token, status, max_violations,
      shuffle_questions, proctoring_enabled, scheduled_at, created_by, batch_id, session_slot, room_assignment
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 3, 0, 1, ?, 'usr-teacher-1', ?, 'Sesi 1', ?)
  `);

  insertExam.run(
    'exam-bindo-7',
    'Penilaian Akhir Semester (PAS) — Bahasa Indonesia',
    'Bahasa Indonesia',
    'Kelas VII',
    60,
    75,
    'BIN726',
    iso(-30),
    'batch-pas-sesi-1',
    'Lab Komputer 03'
  );

  insertExam.run(
    'exam-ips-8',
    'Penilaian Akhir Semester (PAS) — IPS Terpadu',
    'IPS Terpadu',
    'Kelas VIII',
    60,
    75,
    'IPS826',
    iso(-30),
    'batch-pas-sesi-1',
    'Lab Komputer 04'
  );

  // Seed representative questions for Grade VII & VIII exams
  const insertQuestion = db.prepare(`
    INSERT OR IGNORE INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertQuestion.run(
    'q-bin7-1', 'exam-bindo-7', 1, 'single_choice',
    'Ciri utama teks deskripsi dalam Bahasa Indonesia Kelas VII adalah...',
    'Teks Deskripsi', 'mudah', 35,
    JSON.stringify([
      { id: 'A', label: 'A', text: 'Menggambarkan objek secara rinci sehingga pembaca seolah melihat atau merasakan langsung' },
      { id: 'B', label: 'B', text: 'Menyajikan langkah-langkah terurut untuk membuat sesuatu' },
      { id: 'C', label: 'C', text: 'Memaparkan argumen pro dan kontra suatu isu' },
      { id: 'D', label: 'D', text: 'Menceritakan kronologi peristiwa sejarah secara objektif' },
    ]),
    null, null, JSON.stringify('A'), ''
  );

  insertQuestion.run(
    'q-bin7-2', 'exam-bindo-7', 2, 'true_false',
    'Tentukan kebenaran pernyataan berikut mengenai struktur teks prosedur:',
    'Teks Prosedur', 'sedang', 35,
    null,
    JSON.stringify([
      { id: 'b1', text: 'Bagian tujuan menjelaskan hasil akhir yang ingin dicapai pembaca.' },
      { id: 'b2', text: 'Kalimat perintah (imperatif) tidak diperbolehkan dalam teks prosedur.' },
    ]),
    null, JSON.stringify({ b1: true, b2: false }), ''
  );

  insertQuestion.run(
    'q-bin7-3', 'exam-bindo-7', 3, 'essay',
    'Tuliskan satu paragraf deskripsi singkat tentang perpustakaan sekolahmu dengan minimal 2 kalimat yang melibatkan pancaindra!',
    'Menulis Kreatif', 'sedang', 30,
    null, null, null, JSON.stringify(''),
    'Skor penuh jika menggambarkan suasana perpustakaan secara konkret menggunakan minimal 2 citraan indra.'
  );

  insertQuestion.run(
    'q-ips8-1', 'exam-ips-8', 1, 'single_choice',
    'Organisasi kerja sama regional negara-negara Asia Tenggara (ASEAN) resmi didirikan melalui Deklarasi Bangkok pada tanggal...',
    'Interaksi Negara ASEAN', 'mudah', 35,
    JSON.stringify([
      { id: 'A', label: 'A', text: '17 Agustus 1945' },
      { id: 'B', label: 'B', text: '8 Agustus 1967' },
      { id: 'C', label: 'C', text: '28 Oktober 1968' },
      { id: 'D', label: 'D', text: '10 November 1965' },
    ]),
    null, null, JSON.stringify('B'), ''
  );

  insertQuestion.run(
    'q-ips8-2', 'exam-ips-8', 2, 'matching',
    'Jodohkan negara anggota ASEAN dengan ibu kotanya yang tepat:',
    'Geografi ASEAN', 'mudah', 35,
    null, null,
    JSON.stringify([
      { id: 'a1', left: 'Vietnam', right: 'Hanoi' },
      { id: 'a2', left: 'Thailand', right: 'Bangkok' },
      { id: 'a3', left: 'Filipina', right: 'Manila' },
    ]),
    JSON.stringify({ a1: 'Hanoi', a2: 'Bangkok', a3: 'Manila' }), ''
  );

  insertQuestion.run(
    'q-ips8-3', 'exam-ips-8', 3, 'essay',
    'Jelaskan 2 manfaat mobilitas sosial vertikal ke atas bagi peningkatan kualitas sumber daya manusia di Indonesia!',
    'Mobilitas Sosial', 'sedang', 30,
    null, null, null, JSON.stringify(''),
    'Skor penuh jika menjelaskan dorongan motivasi belajar/prestasi dan peningkatan kesejahteraan/produktivitas masyarakat.'
  );

  // 4. Seed Live Cross-Grade Sessions for Kelas VII & VIII so simultaneous cloud monitoring shows VII, VIII, IX live together!
  seedCrossGradeLiveSessions(iso);
}

function seedCrossGradeLiveSessions(iso: (offsetMinutes?: number) => string): void {
  const existing = db
    .prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE id IN ('ses-bin7-1', 'ses-ips8-1')")
    .get() as { c: number };
  if (existing.c > 0) return;

  const insertSession = db.prepare(`
    INSERT OR IGNORE INTO exam_sessions (
      id, exam_id, student_id, status, answered_count, total_questions, violations_count,
      max_violations, integrity_score, device_info, last_heartbeat_at, started_at, submitted_at, last_ai_summary, sync_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, 'synced')
  `);

  insertSession.run('ses-bin7-1', 'exam-bindo-7', 'usr-stu-7a-1', 'in_progress', 2, 3, 0, 97, 'Chrome / Chromebook Lab 03', iso(-1), iso(-20), null, 'Wajah tunggal fokus pada layar ujian');
  insertSession.run('ses-bin7-2', 'exam-bindo-7', 'usr-stu-7b-1', 'graded', 3, 3, 0, 99, 'Chrome / Android 14', iso(-8), iso(-45), iso(-8), 'Pengawasan AI normal 100%');
  insertSession.run('ses-ips8-1', 'exam-ips-8', 'usr-stu-8a-1', 'in_progress', 2, 3, 1, 85, 'Edge / Windows 11 Lab 04', iso(-1), iso(-22), null, 'Peringatan 1/3: Fokus jendela berpindah singkat');
  insertSession.run('ses-ips8-2', 'exam-ips-8', 'usr-stu-8b-1', 'locked', 1, 3, 3, 46, 'Safari / iPad Lab 04', iso(-2), iso(-28), null, 'Pelanggaran 3/3: Terdeteksi buku catatan di dekat kamera');
}

function seedSchoolClasses(): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number };
  if (existing.c > 0) return;

  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO classes (id, name, grade_level, homeroom_teacher, default_room, capacity, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const defaults: Array<[string, string, string, string, string, number]> = [
    ['cls-7a', 'VII-A', 'Kelas VII', 'Siti Aminah, S.Pd.', 'Lab Komputer 03', 32],
    ['cls-7b', 'VII-B', 'Kelas VII', 'Ahmad Fauzi, S.Pd.', 'Lab Komputer 03', 32],
    ['cls-8a', 'VIII-A', 'Kelas VIII', 'Dewi Kartika, M.Pd.', 'Lab Komputer 04', 32],
    ['cls-8b', 'VIII-B', 'Kelas VIII', 'Bambang Sutrisno, S.Pd.', 'Lab Komputer 04', 32],
    ['cls-9a', 'IX-A', 'Kelas IX', 'Ratna Sari, S.Pd.', 'Lab Komputer 01', 32],
    ['cls-9b', 'IX-B', 'Kelas IX', 'Budi Santoso, M.Pd.', 'Lab Komputer 02', 32],
  ];

  for (const row of defaults) {
    stmt.run(...row, now);
  }
}

function seedClassSpecificDemoExam(): void {
  const exists = db.prepare("SELECT id FROM exams WHERE id = 'exam-bing-9b'").get();
  if (exists) return;

  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO exams (
      id, title, subject, grade_level, duration_minutes, kkm, token, status, max_violations,
      shuffle_questions, proctoring_enabled, scheduled_at, created_by, batch_id, session_slot, room_assignment, target_classes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 3, 0, 1, ?, 'usr-teacher-1', 'batch-pas-sesi-1', 'Sesi 1', 'Lab Komputer 02', 'IX-B')
  `).run(
    'exam-bing-9b',
    'Penilaian Harian Khusus IX-B — Bahasa Inggris (Procedure Text)',
    'Bahasa Inggris',
    'Kelas IX',
    45,
    75,
    'ING92B',
    now
  );

  db.prepare(`
    INSERT OR IGNORE INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric
    ) VALUES (?, 'exam-bing-9b', 1, 'single_choice', ?, NULL, 'Procedure Text', 'mudah', 50, ?, NULL, NULL, ?, '')
  `).run(
    'q-bing9b-1',
    'What is the main communicative purpose of a Procedure Text?',
    JSON.stringify([
      { id: 'A', label: 'A', text: 'To explain step-by-step instructions on how to make or operate something' },
      { id: 'B', label: 'B', text: 'To entertain the readers with a fictional story from the past' },
      { id: 'C', label: 'C', text: 'To describe a specific person or tourist destination in detail' },
      { id: 'D', label: 'D', text: 'To persuade readers to agree with an opinion on social issues' },
    ]),
    JSON.stringify('A')
  );

  db.prepare(`
    INSERT OR IGNORE INTO questions (
      id, exam_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric
    ) VALUES (?, 'exam-bing-9b', 2, 'essay', ?, NULL, 'Procedure Text', 'sedang', 50, NULL, NULL, NULL, ?, ?)
  `).run(
    'q-bing9b-2',
    'Write 3 simple imperative sentences in English explaining how to prepare for a CBT exam!',
    JSON.stringify(''),
    'Full points for 3 clear imperative sentences starting with base verbs (e.g., Check, Enter, Submit).'
  );
}

function seedQuestionBanksFromExams(): void {
  const existingBanks = db.prepare('SELECT COUNT(*) as c FROM question_banks').get() as {
    c: number;
  };
  if (existingBanks.c > 0) return;

  const examRows = db.prepare('SELECT * FROM exams ORDER BY grade_level ASC, title ASC').all() as Array<
    Record<string, unknown>
  >;
  const selectQs = db.prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC');
  const insertBank = db.prepare(`
    INSERT OR IGNORE INTO question_banks (
      id, title, subject, grade_level, description, archived, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBankQ = db.prepare(`
    INSERT OR IGNORE INTO bank_questions (
      id, bank_id, order_index, type, prompt, image_url, topic, difficulty, points,
      options_json, statements_json, matching_pairs_json, correct_answer_json, rubric, archived
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const linkExam = db.prepare('UPDATE exams SET source_bank_id = ? WHERE id = ?');

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    for (const ex of examRows) {
      const eid = String(ex.id);
      const qRows = selectQs.all(eid) as Array<Record<string, unknown>>;
      if (qRows.length === 0) continue;
      const bankId = `bank-${eid}`;
      insertBank.run(
        bankId,
        String(ex.title),
        String(ex.subject),
        String(ex.grade_level),
        `Paket soal siap pakai (${String(ex.subject)} · ${String(ex.grade_level)})`,
        Number(ex.archived || 0),
        String(ex.created_by || 'usr-admin-1'),
        String(ex.scheduled_at || now)
      );
      for (const q of qRows) {
        insertBankQ.run(
          `bq-${String(q.id)}`,
          bankId,
          Number(q.order_index),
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
      }
      linkExam.run(bankId, eid);
    }
  });
  tx();
}

export function parseTeacherSubjects(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => String(item || '').trim())
    : String(raw || '')
        .split(/[,;|]+/)
        .map((item) => item.trim());
  const unique: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (unique.some((existing) => existing.toLowerCase() === part.toLowerCase())) continue;
    unique.push(part);
    if (unique.length >= 2) break;
  }
  return unique;
}

export const DEFAULT_TEACHER_PERMISSIONS: TeacherPermissions = {
  allowedClasses: [],
  onlyOwnSubject: false,
  canManageStudents: false,
  canResetExamSessions: true,
  canManageQuestionBank: true,
  canManageExams: true,
  canMonitorLive: true,
  canGradeAndAnalytics: true,
  canAccessSimulation: true,
  canPrintDocuments: false,
};

export function normalizeTeacherPermissions(raw: unknown): TeacherPermissions {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const allowedClasses = Array.isArray(obj.allowedClasses)
    ? obj.allowedClasses.map((c) => String(c).trim()).filter(Boolean)
    : [];
  const boolOrDefault = (val: unknown, def: boolean) => (typeof val === 'boolean' ? val : def);
  return {
    allowedClasses,
    onlyOwnSubject: boolOrDefault(obj.onlyOwnSubject, DEFAULT_TEACHER_PERMISSIONS.onlyOwnSubject),
    canManageStudents: boolOrDefault(obj.canManageStudents, DEFAULT_TEACHER_PERMISSIONS.canManageStudents),
    canResetExamSessions: boolOrDefault(
      obj.canResetExamSessions,
      DEFAULT_TEACHER_PERMISSIONS.canResetExamSessions
    ),
    canManageQuestionBank: boolOrDefault(
      obj.canManageQuestionBank,
      DEFAULT_TEACHER_PERMISSIONS.canManageQuestionBank
    ),
    canManageExams: boolOrDefault(obj.canManageExams, DEFAULT_TEACHER_PERMISSIONS.canManageExams),
    canMonitorLive: boolOrDefault(obj.canMonitorLive, DEFAULT_TEACHER_PERMISSIONS.canMonitorLive),
    canGradeAndAnalytics: boolOrDefault(
      obj.canGradeAndAnalytics,
      DEFAULT_TEACHER_PERMISSIONS.canGradeAndAnalytics
    ),
    canAccessSimulation: boolOrDefault(
      obj.canAccessSimulation,
      DEFAULT_TEACHER_PERMISSIONS.canAccessSimulation
    ),
    canPrintDocuments: false,
  };
}

export function mapUserRow(row: Record<string, unknown>): UserProfile {
  const role = row.role as UserProfile['role'];
  let permissions: TeacherPermissions | undefined;
  const subjects = role === 'teacher' ? parseTeacherSubjects(row.subject) : undefined;
  if (role === 'teacher') {
    try {
      const parsed = row.permissions_json ? JSON.parse(String(row.permissions_json)) : {};
      permissions = normalizeTeacherPermissions(parsed);
    } catch {
      permissions = { ...DEFAULT_TEACHER_PERMISSIONS };
    }
  }
  return {
    id: String(row.id),
    username: String(row.username),
    name: String(row.name),
    role,
    className: String(row.class_name || ''),
    room: String(row.room || ''),
    nisnOrNip: String(row.nisn_or_nip || ''),
    qrCodeToken: String(row.qr_code_token || ''),
    subject: subjects ? subjects.join(', ') : String(row.subject || ''),
    ...(subjects ? { subjects } : {}),
    ...(permissions ? { permissions } : {}),
  };
}

export function mapQuestionRow(row: Record<string, unknown>, includeAnswerKey: boolean): Question {
  const matchingPairs = row.matching_pairs_json
    ? (JSON.parse(String(row.matching_pairs_json)) as Array<{ id: string; left: string; right: string }>)
    : undefined;

  const matchingRightChoices = matchingPairs
    ? [...matchingPairs.map((p) => p.right)].sort()
    : undefined;

  return {
    id: String(row.id),
    examId: String(row.exam_id ?? row.bank_id ?? ''),
    orderIndex: Number(row.order_index),
    type: row.type as Question['type'],
    prompt: String(row.prompt),
    imageUrl: row.image_url ? String(row.image_url) : null,
    topic: String(row.topic || 'Umum'),
    difficulty: (row.difficulty as Question['difficulty']) || 'sedang',
    points: Number(row.points || 10),
    options: row.options_json ? JSON.parse(String(row.options_json)) : undefined,
    statements: row.statements_json ? JSON.parse(String(row.statements_json)) : undefined,
    matchingPairs: includeAnswerKey
      ? matchingPairs
      : matchingPairs?.map((p) => ({ id: p.id, left: p.left, right: '' })),
    matchingRightChoices,
    correctAnswer: includeAnswerKey && row.correct_answer_json ? JSON.parse(String(row.correct_answer_json)) : undefined,
    rubric: includeAnswerKey ? String(row.rubric || '') : undefined,
    archived: Boolean(row.archived),
    neutralMode: (row.neutral_mode as Question['neutralMode']) || 'normal',
  };
}
