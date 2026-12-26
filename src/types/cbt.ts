export type UserRole = 'admin' | 'teacher' | 'student';

export interface TeacherPermissions {
  allowedClasses: string[];
  onlyOwnSubject: boolean;
  canManageStudents: boolean;
  canResetExamSessions: boolean;
  canManageQuestionBank: boolean;
  canManageExams: boolean;
  canMonitorLive: boolean;
  canGradeAndAnalytics: boolean;
  canAccessSimulation: boolean;
  canPrintDocuments: boolean;
}

export type QuestionType =
  | 'single_choice'
  | 'complex_choice'
  | 'true_false'
  | 'matching'
  | 'essay';

export interface UserProfile {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  className: string;
  room: string;
  nisnOrNip: string;
  qrCodeToken: string;
  subject?: string;
  subjects?: string[];
  permissions?: TeacherPermissions;
}

export interface ChoiceOption {
  id: string;
  label: string;
  text: string;
}

export interface TrueFalseStatement {
  id: string;
  text: string;
  correct?: boolean;
}

export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface Question {
  id: string;
  examId: string;
  orderIndex: number;
  type: QuestionType;
  prompt: string;
  imageUrl?: string | null;
  topic: string;
  difficulty: 'mudah' | 'sedang' | 'sukar';
  points: number;
  options?: ChoiceOption[];
  statements?: TrueFalseStatement[];
  matchingPairs?: MatchingPair[];
  matchingRightChoices?: string[];
  correctAnswer?: unknown;
  rubric?: string;
  archived?: boolean;
  neutralMode?: 'normal' | 'bonus_all' | 'excluded';
}

export interface QuestionBank {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  description?: string;
  questionCount: number;
  archived?: boolean;
  archivedAt?: string | null;
  createdBy: string;
  creatorName?: string;
  creatorRole?: UserRole;
  createdAt: string;
}

export interface Exam {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  durationMinutes: number;
  kkm: number;
  token: string;
  status: 'active' | 'draft' | 'closed';
  maxViolations: number;
  shuffleQuestions: boolean;
  shuffleOptions?: boolean;
  proctoringEnabled: boolean;
  aiProctoringEnabled?: boolean;
  requireToken?: boolean;
  isSimulation?: boolean;
  archived?: boolean;
  archivedAt?: string | null;
  scheduledAt: string;
  createdBy: string;
  questionCount?: number;
  batchId?: string;
  sessionSlot?: string;
  roomAssignment?: string;
  targetClasses?: string;
  sourceBankId?: string;
  sourceBankTitle?: string;
  allowStudentReview?: boolean;
  showCorrectAnswers?: boolean;
  showScoreToStudent?: boolean;
  requireFullscreen?: boolean;
  showLeaderboard?: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  studentName: string;
  studentClass: string;
  studentRoom: string;
  finalScore: number;
  passedKkm: boolean;
  submittedAt: string;
  isMe?: boolean;
}

export type AttemptType = 'reguler' | 'susulan' | 'remedial';
export type RemedialPolicy = 'best_score' | 'kkm_cap' | 'latest_score';

export interface RoomAllocationSlot {
  roomName: string;
  capacity: number;
  students: Array<UserProfile & { seatNumber: number; assignedRoom: string }>;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
  homeroomTeacher: string;
  defaultRoom: string;
  capacity: number;
  studentCount: number;
  createdAt: string;
}

export interface ExamBatchItem extends Exam {
  activeSessions: number;
  lockedSessions: number;
  completedSessions: number;
  totalSessions: number;
  avgIntegrity: number;
}

export interface ExamBatch {
  id: string;
  name: string;
  academicYear: string;
  sessionSlot: string;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'active' | 'closed';
  unifiedTokenMode: boolean;
  createdAt: string;
  exams: ExamBatchItem[];
}

export type SessionStatus = 'ready' | 'in_progress' | 'locked' | 'submitted' | 'graded';

export interface ExamSession {
  id: string;
  examId: string;
  examTitle?: string;
  examSubject?: string;
  examGradeLevel?: string;
  examBatchId?: string;
  studentId: string;
  studentName?: string;
  studentClass?: string;
  studentRoom?: string;
  studentNisn?: string;
  status: SessionStatus;
  answeredCount: number;
  totalQuestions: number;
  violationsCount: number;
  maxViolations: number;
  integrityScore: number;
  deviceInfo: string;
  clientIp?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  locationAccuracy?: number | null;
  locationDistanceM?: number | null;
  lastHeartbeatAt: string;
  startedAt?: string | null;
  submittedAt?: string | null;
  lockedAt?: string | null;
  lockCount?: number;
  lastSnapshot?: string | null;
  lastAiSummary?: string | null;
  syncStatus: 'synced' | 'offline_queued';
  extraMinutes?: number;
  attemptType?: AttemptType;
  attemptNumber?: number;
  remedialPolicy?: RemedialPolicy;
  previousBestScore?: number | null;
  followupNote?: string;
}

export type AutoUnlockMode = 'manual' | 'custom' | 'progressive';

export interface AutoUnlockConfig {
  mode: AutoUnlockMode;
  intervalMinutes: number;
  updatedAt?: string | null;
}

export interface ProctoringLog {
  id: string;
  sessionId: string;
  studentId: string;
  studentName?: string;
  examId: string;
  source: 'browser_anticheat' | 'ai_vision' | 'proctor_action';
  severity: 'info' | 'warning' | 'critical';
  eventType: string;
  description: string;
  confidence?: number | null;
  snapshotDataUrl?: string | null;
  createdAt: string;
}

export interface E2EEEnvelope {
  algorithm: 'RSA-OAEP-256+AES-256-GCM';
  encryptedKey: string;
  iv: string;
  ciphertext: string;
  sha256: string;
  timestamp: string;
}

export interface SubmissionRecord {
  id: string;
  sessionId: string;
  examId: string;
  examTitle?: string;
  examSubject?: string;
  examKkm?: number;
  studentId: string;
  studentName?: string;
  studentClass?: string;
  studentNisn?: string;
  answers: Record<string, unknown>;
  itemScores: Record<string, number>;
  objectiveScore: number;
  essayScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passedKkm: boolean;
  e2eeVerified: boolean;
  e2eeDigest: string;
  teacherFeedback?: string;
  essayGraded: boolean;
  syncedFromOffline: boolean;
  submittedAt: string;
  gradedAt?: string | null;
  violationsCount?: number;
  maxViolations?: number;
  lockCount?: number;
  integrityScore?: number;
  allowStudentReview?: boolean;
  showCorrectAnswers?: boolean;
  showScoreToStudent?: boolean;
  attemptType?: AttemptType;
  attemptNumber?: number;
  rawPercentage?: number | null;
  remedialPolicy?: RemedialPolicy;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: 'grade_published' | 'proctor_alert' | 'sync_complete' | 'system';
  isRead: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface ItemAnalysisRow {
  questionId: string;
  orderIndex: number;
  type: QuestionType;
  topic: string;
  promptPreview: string;
  attempts: number;
  correctRate: number;
  difficultyIndex: number;
  difficultyLabel: 'Mudah' | 'Sedang' | 'Sukar';
  discriminationIndex: number;
  qualityLabel: 'Baik' | 'Revisi' | 'Evaluasi';
  neutralMode?: 'normal' | 'bonus_all' | 'excluded';
}

export interface ExamParticipantStatus {
  studentId: string;
  studentName: string;
  studentNisn: string;
  studentClass: string;
  studentRoom: string;
  status: 'submitted' | 'in_progress' | 'not_started';
  finalScore: number | null;
  passedKkm: boolean | null;
  submittedAt: string | null;
}

export interface ExamAnalyticsSummary {
  exam: Exam;
  totalParticipants: number;
  submittedCount: number;
  notSubmittedCount?: number;
  passedKkmCount: number;
  kkmPassRate: number;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  averageIntegrityScore: number;
  scoreDistribution: Array<{ range: string; count: number }>;
  classBreakdown: Array<{ className: string; average: number; passRate: number; count: number }>;
  itemAnalysis: ItemAnalysisRow[];
  submissions: SubmissionRecord[];
  participantStatuses?: ExamParticipantStatus[];
}

export interface LmsApiKeyRecord {
  id: string;
  label: string;
  platform: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
  active: boolean;
}

export interface LmsWebhookRecord {
  id: string;
  name: string;
  platform: string;
  targetUrl: string;
  secretHint: string;
  events: string[];
  active: boolean;
  createdAt: string;
  lastTriggeredAt?: string | null;
  lastStatus?: number | null;
}

export interface WebhookDeliveryLog {
  id: string;
  webhookId: string;
  webhookName?: string;
  event: string;
  statusCode: number;
  success: boolean;
  responsePreview: string;
  createdAt: string;
}

export interface AiProctoringVerdict {
  anomalyDetected: boolean;
  eventType:
    | 'normal'
    | 'no_face'
    | 'multiple_faces'
    | 'looking_away'
    | 'phone_or_device'
    | 'notes_or_book'
    | 'camera_obstructed';
  severity: 'info' | 'warning' | 'critical';
  confidence: number;
  summary: string;
  shouldCountViolation: boolean;
}

export type AiProviderId =
  | 'google_gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'openrouter'
  | 'apimurah'
  | 'custom_openai';

export interface AiProviderStatus {
  id: AiProviderId;
  name: string;
  vendor: string;
  envVarName: string;
  configured: boolean;
  secretSource?: 'manual' | 'env' | null;
  maskedKey?: string | null;
  customBaseUrl?: string | null;
  supportsVision: boolean;
  models: Array<{ id: string; label: string; vision?: boolean }>;
  defaultModel: string;
  description: string;
}

export interface AiRoutingConfig {
  proctoringProvider: AiProviderId;
  proctoringModel: string;
  questionGenProvider: AiProviderId;
  questionGenModel: string;
  essayGradingProvider: AiProviderId;
  essayGradingModel: string;
  lastTestedAt?: string | null;
  lastTestSummary?: string | null;
}

export interface StudentExcelRow {
  name: string;
  nisnOrNip: string;
  className: string;
  room: string;
  password?: string;
}

export interface StudentImportResult {
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  autoCreatedClasses: string[];
  assignedRooms?: Array<{ room: string; count: number }>;
  errors: string[];
}

export type CbtBgPattern = 'default' | 'plain' | 'grid' | 'dots' | 'gradient';

export interface SchoolBranding {
  appName: string;
  schoolName: string;
  schoolSubtitle: string;
  npsn: string;
  schoolAddress: string;
  academicYear: string;
  principalName: string;
  schoolLogoUrl: string;
  loginHeroImageUrl: string;
  loginSubheadline: string;
  loginHeadline: string;
  loginFormTitle: string;
  loginFormSubtitle: string;
  cardHeaderTitle: string;
  primaryColor: string;
  accentColor: string;
  bgPattern?: CbtBgPattern;
  showDemoAccounts: boolean;
  showCreatedBy?: boolean;
  leaderboardPageEnabled?: boolean;
  geofenceEnabled?: boolean;
  geofenceLat?: number | null;
  geofenceLng?: number | null;
  geofenceRadiusMeters?: number;
  geofenceAllowedIps?: string;
  demoAdminName?: string;
}

export interface FollowupCandidate {
  studentId: string;
  studentName: string;
  nisnOrNip: string;
  className: string;
  room: string;
  category: 'susulan' | 'remedial';
  currentStatus: 'not_started' | 'in_progress' | 'locked' | 'submitted' | 'graded';
  currentScore: number | null;
  kkm: number;
  attemptNumber: number;
  attemptType: AttemptType;
  alreadyAssignedFollowup: boolean;
  followupNote?: string;
  submittedAt?: string | null;
}

export interface StudentFollowupNotice {
  examId: string;
  examTitle: string;
  examSubject: string;
  attemptType: AttemptType;
  attemptNumber: number;
  remedialPolicy: RemedialPolicy;
  previousBestScore: number | null;
  followupNote: string;
  extraMinutes: number;
  status: SessionStatus;
}

export interface LegerExamColumn {
  examId: string;
  title: string;
  subject: string;
  gradeLevel: string;
  kkm: number;
  scheduledAt: string;
  allowStudentReview: boolean;
}

export interface LegerStudentScoreCell {
  examId: string;
  score: number | null;
  passedKkm: boolean;
  status: 'graded' | 'pending_essay' | 'not_taken';
  attemptType: AttemptType;
  attemptNumber: number;
}

export interface LegerStudentRow {
  rank: number;
  studentId: string;
  nisnOrNip: string;
  studentName: string;
  className: string;
  room: string;
  scores: Record<string, LegerStudentScoreCell>;
  completedExams: number;
  passedCount: number;
  remedialCount: number;
  totalScore: number;
  averageScore: number;
}

export interface LegerReportData {
  classFilter: string;
  gradeFilter: string;
  availableClasses: string[];
  availableExams: LegerExamColumn[];
  selectedExams: LegerExamColumn[];
  rows: LegerStudentRow[];
  summary: {
    totalStudents: number;
    classAverage: number;
    highestAverage: number;
    lowestAverage: number;
    overallPassRate: number;
  };
}

export interface StudentReviewItem {
  questionId: string;
  orderIndex: number;
  type: QuestionType;
  prompt: string;
  imageUrl?: string | null;
  topic: string;
  points: number;
  earnedPoints: number;
  options?: ChoiceOption[];
  statements?: TrueFalseStatement[];
  matchingPairs?: MatchingPair[];
  studentAnswer: unknown;
  correctAnswer?: unknown;
  rubric?: string;
}

export interface StudentSubmissionReview {
  submission: SubmissionRecord;
  examTitle: string;
  examSubject: string;
  examKkm: number;
  showCorrectAnswers: boolean;
  items: StudentReviewItem[];
}

export type AuditLogCategory =
  | 'proctoring'
  | 'followup'
  | 'exam'
  | 'users'
  | 'branding'
  | 'backup'
  | 'auth';

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  category: AuditLogCategory;
  action: string;
  targetLabel: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface BackupTableCounts {
  users: number;
  classes: number;
  questionBanks: number;
  bankQuestions: number;
  examBatches: number;
  exams: number;
  questions: number;
  examSessions: number;
  submissions: number;
  submissionAttempts: number;
  proctoringLogs: number;
  notifications: number;
  auditLogs: number;
  systemConfig: number;
}

export interface BackupOverview {
  schoolName: string;
  counts: BackupTableCounts;
  lastBackupAt: string | null;
  lastRestoreAt: string | null;
  hasPreRestoreSafetySnapshot: boolean;
}

export interface ExamBrowserConfig {
  enabled: boolean;
  serverUrl: string;
  kioskPin: string;
  blockScreenshot: boolean;
  lockTaskMode: boolean;
  blockStatusBar: boolean;
  requireExamBrowser: boolean;
  androidApkUrl: string;
  windowsExeUrl: string;
  updatedAt?: string;
}

export interface BackupValidationPreview {
  valid: boolean;
  schemaVersion: number;
  exportedAt: string;
  schoolName: string;
  checksumVerified: boolean;
  checksum: string;
  counts: BackupTableCounts;
  warnings: string[];
}



