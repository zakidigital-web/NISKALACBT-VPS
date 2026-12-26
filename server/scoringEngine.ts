import { db, mapQuestionRow } from './database.ts';
import type {
  Exam,
  ExamAnalyticsSummary,
  ExamParticipantStatus,
  ItemAnalysisRow,
  Question,
  SubmissionRecord,
} from '../src/types/cbt.ts';

function normalizeClassForEligibility(raw: string): { className: string; gradeLevel: string } {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (
    cleaned.startsWith('SD') ||
    cleaned.includes('TRYOUT') ||
    /^VI([\s\-_]|$)/.test(cleaned) ||
    /^6([\s\-_]|$)/.test(cleaned)
  ) {
    return {
      className: cleaned.replace(/^TRYOUT[\s\-_]*SD$/i, 'SD-TRYOUT') || 'SD-TRYOUT',
      gradeLevel: 'Tryout SD',
    };
  }
  const numMatch = cleaned.match(/^(7|8|9)[\s\-_]*([A-Z0-9]+)?$/);
  if (numMatch) {
    const roman = numMatch[1] === '7' ? 'VII' : numMatch[1] === '8' ? 'VIII' : 'IX';
    return { className: `${roman}-${numMatch[2] || 'A'}`, gradeLevel: `Kelas ${roman}` };
  }
  const romMatch = cleaned.match(/^(VIII|VII|IX)[\s\-_]*([A-Z0-9]+)?$/);
  if (romMatch) {
    return { className: `${romMatch[1]}-${romMatch[2] || 'A'}`, gradeLevel: `Kelas ${romMatch[1]}` };
  }
  return { className: cleaned || 'VII-A', gradeLevel: 'Kelas VII' };
}

function isStudentEligible(className: string, examGrade: string, targetClasses?: string): boolean {
  const stu = normalizeClassForEligibility(className);
  const cleanGrade = String(examGrade || '').trim().toUpperCase();
  if (
    cleanGrade &&
    cleanGrade !== 'SEMUA JENJANG' &&
    cleanGrade !== 'ALL' &&
    cleanGrade !== stu.gradeLevel.toUpperCase()
  ) {
    return false;
  }
  const targets = String(targetClasses || '')
    .split(/[,;/|&+]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => normalizeClassForEligibility(t).className);
  if (targets.length > 0 && !targets.includes(stu.className)) {
    return false;
  }
  return true;
}

export function gradeObjectiveAnswers(
  questions: Question[],
  answers: Record<string, unknown>,
  existingEssayScores: Record<string, number> = {}
): {
  itemScores: Record<string, number>;
  objectiveScore: number;
  essayScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  hasEssay: boolean;
} {
  const itemScores: Record<string, number> = {};
  let objectiveScore = 0;
  let essayScore = 0;
  let maxScore = 0;
  let hasEssay = false;

  for (const q of questions) {
    if (q.neutralMode === 'excluded') {
      itemScores[q.id] = 0;
      continue;
    }

    maxScore += q.points;

    if (q.neutralMode === 'bonus_all') {
      itemScores[q.id] = q.points;
      if (q.type === 'essay') {
        essayScore += q.points;
      } else {
        objectiveScore += q.points;
      }
      continue;
    }

    const ans = answers[q.id];

    if (q.type === 'single_choice') {
      const earned = typeof ans === 'string' && ans === q.correctAnswer ? q.points : 0;
      itemScores[q.id] = earned;
      objectiveScore += earned;
    } else if (q.type === 'complex_choice') {
      const key = Array.isArray(q.correctAnswer) ? (q.correctAnswer as string[]) : [];
      const chosen = Array.isArray(ans) ? (ans as string[]) : [];
      if (key.length === 0) {
        itemScores[q.id] = 0;
      } else {
        const correctPicked = chosen.filter((c) => key.includes(c)).length;
        const wrongPicked = chosen.filter((c) => !key.includes(c)).length;
        const ratio = Math.max(0, (correctPicked - wrongPicked * 0.5) / key.length);
        const earned = Math.round(ratio * q.points * 10) / 10;
        itemScores[q.id] = earned;
        objectiveScore += earned;
      }
    } else if (q.type === 'true_false') {
      const key = (q.correctAnswer || {}) as Record<string, boolean>;
      const chosen = (ans || {}) as Record<string, boolean>;
      const ids = Object.keys(key);
      if (ids.length === 0) {
        itemScores[q.id] = 0;
      } else {
        let correctCount = 0;
        for (const id of ids) {
          if (chosen[id] === key[id]) correctCount++;
        }
        const earned = Math.round((correctCount / ids.length) * q.points * 10) / 10;
        itemScores[q.id] = earned;
        objectiveScore += earned;
      }
    } else if (q.type === 'matching') {
      const key = (q.correctAnswer || {}) as Record<string, string>;
      const chosen = (ans || {}) as Record<string, string>;
      const ids = Object.keys(key);
      if (ids.length === 0) {
        itemScores[q.id] = 0;
      } else {
        let correctCount = 0;
        for (const id of ids) {
          if (chosen[id] && chosen[id] === key[id]) correctCount++;
        }
        const earned = Math.round((correctCount / ids.length) * q.points * 10) / 10;
        itemScores[q.id] = earned;
        objectiveScore += earned;
      }
    } else if (q.type === 'essay') {
      hasEssay = true;
      const earned = Math.max(0, Math.min(q.points, Number(existingEssayScores[q.id] || 0)));
      itemScores[q.id] = earned;
      essayScore += earned;
    }
  }

  objectiveScore = Math.round(objectiveScore * 10) / 10;
  essayScore = Math.round(essayScore * 10) / 10;
  const totalScore = Math.round((objectiveScore + essayScore) * 10) / 10;
  const percentage = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;

  return {
    itemScores,
    objectiveScore,
    essayScore,
    totalScore,
    maxScore,
    percentage,
    hasEssay,
  };
}

export function mapExamRow(row: Record<string, unknown>, questionCount?: number): Exam {
  return {
    id: String(row.id),
    title: String(row.title),
    subject: String(row.subject),
    gradeLevel: String(row.grade_level),
    durationMinutes: Number(row.duration_minutes),
    kkm: Number(row.kkm),
    token: String(row.token),
    status: row.status as Exam['status'],
    maxViolations: Number(row.max_violations),
    shuffleQuestions: Boolean(row.shuffle_questions),
    shuffleOptions: Boolean(row.shuffle_options),
    proctoringEnabled: Boolean(row.proctoring_enabled),
    aiProctoringEnabled:
      row.ai_proctoring_enabled === undefined ? true : Boolean(row.ai_proctoring_enabled),
    requireToken: row.require_token === undefined ? true : Boolean(row.require_token),
    isSimulation: Boolean(row.is_simulation),
    archived: Boolean(row.archived),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    scheduledAt: String(row.scheduled_at),
    createdBy: String(row.created_by),
    questionCount,
    batchId: String(row.batch_id || ''),
    sessionSlot: String(row.session_slot || 'Sesi 1'),
    roomAssignment: String(row.room_assignment || 'Lab Komputer'),
    targetClasses: String(row.target_classes || ''),
    sourceBankId: String(row.source_bank_id || ''),
    sourceBankTitle: row.source_bank_title ? String(row.source_bank_title) : undefined,
    allowStudentReview: Boolean(row.allow_student_review),
    showCorrectAnswers:
      row.show_correct_answers === undefined ? true : Boolean(row.show_correct_answers),
    showScoreToStudent:
      row.show_score_to_student === undefined ? true : Boolean(row.show_score_to_student),
    requireFullscreen: Boolean(row.require_fullscreen),
    showLeaderboard: Boolean(row.show_leaderboard),
  };
}

export function computeExamAnalytics(examId: string): ExamAnalyticsSummary | null {
  const examRow = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId) as
    | Record<string, unknown>
    | undefined;
  if (!examRow) return null;

  const questionRows = db
    .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
    .all(examId) as Array<Record<string, unknown>>;
  const questions = questionRows.map((r) => mapQuestionRow(r, true));

  const subRows = db
    .prepare(`
      SELECT s.*, u.name as student_name, u.class_name as student_class, u.nisn_or_nip as student_nisn,
             e.title as exam_title, e.subject as exam_subject, e.kkm as exam_kkm
      FROM submissions s
      JOIN users u ON u.id = s.student_id
      JOIN exams e ON e.id = s.exam_id
      WHERE s.exam_id = ?
      ORDER BY s.percentage DESC
    `)
    .all(examId) as Array<Record<string, unknown>>;

  const sessionRows = db
    .prepare('SELECT * FROM exam_sessions WHERE exam_id = ?')
    .all(examId) as Array<Record<string, unknown>>;

  const submissions: SubmissionRecord[] = subRows.map((r) => ({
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
    answers: JSON.parse(String(r.answers_json || '{}')),
    itemScores: JSON.parse(String(r.item_scores_json || '{}')),
    objectiveScore: Number(r.objective_score),
    essayScore: Number(r.essay_score),
    totalScore: Number(r.total_score),
    maxScore: Number(r.max_score),
    percentage: Number(r.percentage),
    passedKkm: Boolean(r.passed_kkm),
    e2eeVerified: Boolean(r.e2ee_verified),
    e2eeDigest: String(r.e2ee_digest),
    teacherFeedback: String(r.teacher_feedback || ''),
    essayGraded: Boolean(r.essay_graded),
    syncedFromOffline: Boolean(r.synced_from_offline),
    submittedAt: String(r.submitted_at),
    gradedAt: r.graded_at ? String(r.graded_at) : null,
  }));

  const scores = submissions.map((s) => s.percentage);
  const submittedCount = submissions.length;
  const passedKkmCount = submissions.filter((s) => s.passedKkm).length;
  const kkmPassRate = submittedCount > 0 ? Math.round((passedKkmCount / submittedCount) * 1000) / 10 : 0;
  const averageScore =
    submittedCount > 0
      ? Math.round((scores.reduce((a, b) => a + b, 0) / submittedCount) * 10) / 10
      : 0;
  const highestScore = submittedCount > 0 ? Math.max(...scores) : 0;
  const lowestScore = submittedCount > 0 ? Math.min(...scores) : 0;
  const averageIntegrityScore =
    sessionRows.length > 0
      ? Math.round(
          sessionRows.reduce((acc, row) => acc + Number(row.integrity_score || 100), 0) /
            sessionRows.length
        )
      : 100;

  const bins = [
    { range: '0–49', min: 0, max: 49.99, count: 0 },
    { range: '50–64', min: 50, max: 64.99, count: 0 },
    { range: '65–74', min: 65, max: 74.99, count: 0 },
    { range: '75–84', min: 75, max: 84.99, count: 0 },
    { range: '85–100', min: 85, max: 100, count: 0 },
  ];
  for (const s of scores) {
    const bin = bins.find((b) => s >= b.min && s <= b.max);
    if (bin) bin.count++;
  }

  // Class breakdown
  const classMap = new Map<string, { sum: number; passed: number; count: number }>();
  for (const sub of submissions) {
    const cls = sub.studentClass || 'Umum';
    const cur = classMap.get(cls) || { sum: 0, passed: 0, count: 0 };
    cur.sum += sub.percentage;
    if (sub.passedKkm) cur.passed++;
    cur.count++;
    classMap.set(cls, cur);
  }
  const classBreakdown = Array.from(classMap.entries()).map(([className, stats]) => ({
    className,
    average: Math.round((stats.sum / stats.count) * 10) / 10,
    passRate: Math.round((stats.passed / stats.count) * 1000) / 10,
    count: stats.count,
  }));

  // Item analysis (Difficulty Index P & Discrimination Index D)
  const sortedSubs = [...submissions].sort((a, b) => b.percentage - a.percentage);
  const groupSize = Math.max(1, Math.ceil(sortedSubs.length * 0.33));
  const upperGroup = sortedSubs.slice(0, groupSize);
  const lowerGroup = sortedSubs.slice(-groupSize);

  const itemAnalysis: ItemAnalysisRow[] = questions.map((q) => {
    const attempts = submissions.length;
    if (attempts === 0 || q.points <= 0) {
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        type: q.type,
        topic: q.topic,
        promptPreview: q.prompt.slice(0, 72) + (q.prompt.length > 72 ? '...' : ''),
        attempts: 0,
        correctRate: 0,
        difficultyIndex: 0,
        difficultyLabel: 'Sedang',
        discriminationIndex: 0,
        qualityLabel: 'Evaluasi',
        neutralMode: q.neutralMode || 'normal',
      };
    }

    const ratioOf = (sub: SubmissionRecord) =>
      Math.max(0, Math.min(1, Number(sub.itemScores[q.id] || 0) / q.points));

    const pIndex =
      submissions.reduce((acc, sub) => acc + ratioOf(sub), 0) / attempts;
    const upperAvg =
      upperGroup.reduce((acc, sub) => acc + ratioOf(sub), 0) / upperGroup.length;
    const lowerAvg =
      lowerGroup.reduce((acc, sub) => acc + ratioOf(sub), 0) / lowerGroup.length;
    const dIndex = Math.round((upperAvg - lowerAvg) * 100) / 100;
    const roundedP = Math.round(pIndex * 100) / 100;

    const difficultyLabel: ItemAnalysisRow['difficultyLabel'] =
      roundedP > 0.7 ? 'Mudah' : roundedP >= 0.3 ? 'Sedang' : 'Sukar';
    const qualityLabel: ItemAnalysisRow['qualityLabel'] =
      dIndex >= 0.3 ? 'Baik' : dIndex >= 0.15 ? 'Evaluasi' : 'Revisi';

    return {
      questionId: q.id,
      orderIndex: q.orderIndex,
      type: q.type,
      topic: q.topic,
      promptPreview: q.prompt.slice(0, 72) + (q.prompt.length > 72 ? '...' : ''),
      attempts,
      correctRate: Math.round(roundedP * 1000) / 10,
      difficultyIndex: roundedP,
      difficultyLabel,
      discriminationIndex: dIndex,
      qualityLabel,
      neutralMode: q.neutralMode || 'normal',
    };
  });

  const mappedExam = mapExamRow(examRow, questions.length);
  const allStudents = db
    .prepare("SELECT id, name, nisn_or_nip, class_name, room FROM users WHERE role = 'student' ORDER BY class_name ASC, name ASC")
    .all() as Array<Record<string, unknown>>;

  const subByStudent = new Map<string, SubmissionRecord>();
  for (const sub of submissions) {
    if (!subByStudent.has(sub.studentId)) subByStudent.set(sub.studentId, sub);
  }
  const sessionByStudent = new Map<string, Record<string, unknown>>();
  for (const sess of sessionRows) {
    const sid = String(sess.student_id || '');
    if (sid && !sessionByStudent.has(sid)) sessionByStudent.set(sid, sess);
  }

  const participantStatuses: ExamParticipantStatus[] = [];
  for (const stu of allStudents) {
    const studentId = String(stu.id);
    const className = String(stu.class_name || '');
    const sub = subByStudent.get(studentId);
    const sess = sessionByStudent.get(studentId);
    if (!sub && !sess && !isStudentEligible(className, mappedExam.gradeLevel, mappedExam.targetClasses)) {
      continue;
    }
    participantStatuses.push({
      studentId,
      studentName: String(stu.name || 'Peserta'),
      studentNisn: String(stu.nisn_or_nip || '-'),
      studentClass: className || '-',
      studentRoom: String(stu.room || ''),
      status: sub ? 'submitted' : sess ? 'in_progress' : 'not_started',
      finalScore: sub ? sub.percentage : null,
      passedKkm: sub ? sub.passedKkm : null,
      submittedAt: sub ? sub.submittedAt : null,
    });
  }

  const notSubmittedCount = participantStatuses.filter((p) => p.status !== 'submitted').length;

  return {
    exam: mappedExam,
    totalParticipants: participantStatuses.length || sessionRows.length,
    submittedCount,
    notSubmittedCount,
    passedKkmCount,
    kkmPassRate,
    averageScore,
    highestScore,
    lowestScore,
    averageIntegrityScore,
    scoreDistribution: bins.map(({ range, count }) => ({ range, count })),
    classBreakdown,
    itemAnalysis,
    submissions,
    participantStatuses,
  };
}
