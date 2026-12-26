import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  CalendarClock,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  Sigma,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import { UNIVERSAL_GRADE_GROUPS } from '../lib/gradeLevels';
import {
  downloadQuestionTemplateExcel,
  parseQuestionSpreadsheet,
} from '../lib/exportReports';
import {
  downloadQuestionTemplateWord,
  exportQuestionsToWord,
  parseWordQuestionsDocx,
} from '../lib/wordQuestionCodec';
import { MathText } from './MathText';
import type { Question, QuestionBank, QuestionType, UserRole } from '../types/cbt';

interface TeacherQuestionBankProps {
  currentUserId?: string;
  userRole?: UserRole;
  onScheduleBank?: (bankId: string) => void;
  onBanksChanged?: () => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: 'Pilihan Ganda (PG)',
  complex_choice: 'PG Kompleks (PGK)',
  true_false: 'Benar / Salah (BS)',
  matching: 'Jodohkan (JD)',
  essay: 'Esai / Uraian (ES)',
};

const MATH_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: 'Pecahan', snippet: '$\\frac{a}{b}$' },
  { label: 'Akar', snippet: '$\\sqrt{x^{2} + y^{2}}$' },
  { label: 'Pangkat', snippet: '$x^{2}$' },
  { label: 'Kuadrat ABC', snippet: '$x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}$' },
  { label: 'Energi Kinetik', snippet: '$E_{k} = \\frac{1}{2} m v^{2}$' },
  { label: 'Kimia H₂O', snippet: '$H_{2}O$' },
];

export const TeacherQuestionBank: React.FC<TeacherQuestionBankProps> = ({
  currentUserId,
  userRole,
  onScheduleBank,
  onBanksChanged,
}) => {
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [bankSearch, setBankSearch] = useState('');
  const [bankGradeFilter, setBankGradeFilter] = useState('all');
  const [loadingBanks, setLoadingBanks] = useState(true);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(false);
  const [toolTab, setToolTab] = useState<'list' | 'manual' | 'ai' | 'import'>('list');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportingWord, setExportingWord] = useState(false);
  const [showArchivedBanks, setShowArchivedBanks] = useState(false);
  const [questionStatusFilter, setQuestionStatusFilter] = useState<'active' | 'archived'>('active');
  const [archivingBank, setArchivingBank] = useState(false);

  // Create new Question Bank modal (pure 3-field setup — no schedule/token clutter)
  const [showNewBank, setShowNewBank] = useState(false);
  const [newBank, setNewBank] = useState({
    title: '',
    subject: 'IPA Terpadu',
    gradeLevel: 'Kelas IX',
    description: '',
  });
  const [showEditBank, setShowEditBank] = useState(false);
  const [editBankForm, setEditBankForm] = useState({
    title: '',
    subject: '',
    gradeLevel: 'Kelas IX',
    description: '',
  });
  const [savingEditBank, setSavingEditBank] = useState(false);
  const [duplicatingBank, setDuplicatingBank] = useState(false);

  // Manual 5-type question form
  const [qType, setQType] = useState<QuestionType>('single_choice');
  const [qPrompt, setQPrompt] = useState('');
  const [qImageUrl, setQImageUrl] = useState('');
  const [qTopic, setQTopic] = useState('');
  const [qDifficulty, setQDifficulty] = useState<'mudah' | 'sedang' | 'sukar'>('sedang');
  const [qPoints, setQPoints] = useState(15);
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [singleKey, setSingleKey] = useState('A');
  const [complexKeys, setComplexKeys] = useState<string[]>(['A', 'B']);
  const [tfStatements, setTfStatements] = useState([
    { id: 's1', text: '', correct: true },
    { id: 's2', text: '', correct: false },
  ]);
  const [matchPairs, setMatchPairs] = useState([
    { id: 'm1', left: '', right: '' },
    { id: 'm2', left: '', right: '' },
  ]);
  const [qRubric, setQRubric] = useState('');
  const [savingQ, setSavingQ] = useState(false);

  // AI Generator state
  const [aiTopic, setAiTopic] = useState('Sistem Pernapasan Manusia');
  const [aiGrade, setAiGrade] = useState('Kelas VIII');
  const [aiType, setAiType] = useState<QuestionType>('single_choice');
  const [aiDifficulty, setAiDifficulty] = useState<'mudah' | 'sedang' | 'sukar'>('sedang');
  const [aiCount, setAiCount] = useState(2);
  const [aiIncludeImages, setAiIncludeImages] = useState(false);
  const [aiImageStyle, setAiImageStyle] = useState<
    'auto' | 'diagram_2d' | 'isometric_3d' | 'caricature' | 'infographic' | 'sketch'
  >('auto');
  const [aiImageFormat, setAiImageFormat] = useState<'raster' | 'svg'>('raster');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiPreview, setAiPreview] = useState<Array<Partial<Question>>>([]);

  // Word & Excel Import state
  const [importSource, setImportSource] = useState<'word' | 'excel' | null>(null);
  const [importPreview, setImportPreview] = useState<Array<Partial<Question>>>([]);
  const [wordEquationCount, setWordEquationCount] = useState(0);
  const [wordImageCount, setWordImageCount] = useState(0);
  const [wordWarnings, setWordWarnings] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  // Universal Question Edit Modal (Saved / AI Draft / Import Preview)
  const [editTarget, setEditTarget] = useState<
    | { kind: 'saved'; id: string }
    | { kind: 'ai'; index: number }
    | { kind: 'import'; index: number }
    | null
  >(null);
  const [editDraft, setEditDraft] = useState<{
    type: QuestionType;
    prompt: string;
    imageUrl: string;
    topic: string;
    difficulty: 'mudah' | 'sedang' | 'sukar';
    points: number;
    options: Array<{ id: string; label: string; text: string }>;
    correctSingle: string;
    correctComplex: string[];
    statements: Array<{ id: string; text: string; correct: boolean }>;
    matchingPairs: Array<{ id: string; left: string; right: string }>;
    rubric: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadBanks = async (preferId?: string) => {
    setLoadingBanks(true);
    try {
      const res = await apiFetch<{ banks: QuestionBank[] }>('/api/question-banks');
      setBanks(res.banks);
      if (preferId && res.banks.some((b) => b.id === preferId)) {
        setSelectedBankId(preferId);
      } else if (!selectedBankId || !res.banks.some((b) => b.id === selectedBankId)) {
        const firstActive = res.banks.find((b) => !b.archived);
        setSelectedBankId(firstActive?.id || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar paket bank soal.');
    } finally {
      setLoadingBanks(false);
    }
  };

  useEffect(() => {
    void loadBanks();
  }, []);

  const visibleBanks = showArchivedBanks ? banks : banks.filter((b) => !b.archived);
  const archivedBanksCount = banks.filter((b) => b.archived).length;
  const selectedBank =
    visibleBanks.find((b) => b.id === selectedBankId) || visibleBanks[0] || null;
  const canManageBank = (bk?: QuestionBank | null) =>
    Boolean(bk && (!userRole || userRole === 'admin' || bk.createdBy === currentUserId));
  const canManageSelected = canManageBank(selectedBank);

  useEffect(() => {
    if (!canManageSelected && toolTab !== 'list') {
      setToolTab('list');
    }
  }, [canManageSelected, selectedBank?.id, toolTab]);

  const activeQuestions = questions.filter((q) => !q.archived);
  const archivedQuestions = questions.filter((q) => Boolean(q.archived));
  const displayedQuestions =
    questionStatusFilter === 'archived' ? archivedQuestions : activeQuestions;

  const loadQuestions = async (bankId: string) => {
    if (!bankId) {
      setQuestions([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ questions: Question[] }>(
        `/api/question-banks/${bankId}/questions`
      );
      setQuestions(res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat butir soal.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedBank?.id) {
      void loadQuestions(selectedBank.id);
      setAiGrade(selectedBank.gradeLevel || 'Kelas IX');
    } else {
      setQuestions([]);
    }
  }, [selectedBank?.id]);

  const handleCreateBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ bank: QuestionBank }>('/api/question-banks', {
        method: 'POST',
        body: JSON.stringify(newBank),
      });
      setShowNewBank(false);
      setNewBank({
        title: '',
        subject: 'IPA Terpadu',
        gradeLevel: 'Kelas IX',
        description: '',
      });
      await loadBanks(res.bank.id);
      onBanksChanged?.();
      setFeedback(
        `Paket soal "${res.bank.title}" dibuat. Tambahkan soal manual, impor Word/Excel, atau pakai AI Generator, lalu klik "Jadwalkan Ujian".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat paket soal.');
    }
  };

  const handleOpenEditBank = () => {
    if (!selectedBank) return;
    setEditBankForm({
      title: selectedBank.title,
      subject: selectedBank.subject,
      gradeLevel: selectedBank.gradeLevel || 'Kelas IX',
      description: selectedBank.description || '',
    });
    setShowEditBank(true);
    setError(null);
  };

  const handleSaveEditBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBank) return;
    setSavingEditBank(true);
    setError(null);
    try {
      const res = await apiFetch<{ bank: QuestionBank }>(
        `/api/question-banks/${selectedBank.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(editBankForm),
        }
      );
      setShowEditBank(false);
      await loadBanks(res.bank.id);
      onBanksChanged?.();
      setFeedback(`Paket soal "${res.bank.title}" berhasil diperbarui.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui paket soal.');
    } finally {
      setSavingEditBank(false);
    }
  };

  const handleDuplicateBank = async () => {
    if (!selectedBank || duplicatingBank) return;
    setDuplicatingBank(true);
    setError(null);
    try {
      const res = await apiFetch<{ bank: QuestionBank; copiedQuestionsCount: number }>(
        `/api/question-banks/${selectedBank.id}/duplicate`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      await loadBanks(res.bank.id);
      onBanksChanged?.();
      setFeedback(
        `Paket soal "${selectedBank.title}" berhasil diduplikasi menjadi "${res.bank.title}" (${res.copiedQuestionsCount} butir soal disalin).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menduplikasi paket soal.');
    } finally {
      setDuplicatingBank(false);
    }
  };

  const handleDeleteBank = async () => {
    if (!selectedBank) return;
    setError(null);
    try {
      await apiFetch(`/api/question-banks/${selectedBank.id}`, { method: 'DELETE' });
      const deletedTitle = selectedBank.title;
      setSelectedBankId('');
      await loadBanks();
      onBanksChanged?.();
      setFeedback(`Paket soal "${deletedTitle}" telah dihapus.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus paket soal.');
    }
  };

  const handleExportWord = async () => {
    const exportList = activeQuestions.length > 0 ? activeQuestions : questions;
    if (!selectedBank || exportList.length === 0) {
      setError('Belum ada butir soal pada paket ini untuk diekspor ke Word.');
      return;
    }
    setExportingWord(true);
    setError(null);
    try {
      await exportQuestionsToWord(selectedBank, exportList);
      const imgCount = exportList.filter((q) => Boolean(q.imageUrl)).length;
      setFeedback(
        `${exportList.length} butir soal${imgCount > 0 ? ` (${imgCount} gambar tersemat)` : ''} berhasil diekspor ke Microsoft Word (.docx) dengan kode model PG/PGK/BS/JD/ES & Equation.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor soal ke Word (.docx).');
    } finally {
      setExportingWord(false);
    }
  };

  const handleDownloadWordTemplate = async () => {
    setError(null);
    try {
      await downloadQuestionTemplateWord();
      setFeedback(
        'Template Contoh Soal Word (.docx) lengkap dengan 5 model (PG, PGK, BS, JD, ES), rumus Equation, dan contoh gambar berhasil diunduh.'
      );
    } catch {
      setError('Gagal membuat file template Word (.docx).');
    }
  };

  const handleManualImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setError('Format gambar harus PNG, JPG, WebP, atau GIF.');
      e.target.value = '';
      return;
    }
    if (file.size > 1_500_000) {
      setError('Ukuran gambar maksimal 1,5 MB agar cepat dimuat di HP siswa.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setQImageUrl(reader.result);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleArchiveBank = async () => {
    if (!selectedBank) return;
    setArchivingBank(true);
    setError(null);
    try {
      const nextArchived = !selectedBank.archived;
      await apiFetch(`/api/question-banks/${selectedBank.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: nextArchived }),
      });
      await loadBanks(nextArchived ? undefined : selectedBank.id);
      onBanksChanged?.();
      setFeedback(
        nextArchived
          ? `Paket soal "${selectedBank.title}" diarsipkan sehingga tidak tampil di pilihan penentuan ujian.`
          : `Paket soal "${selectedBank.title}" dipulihkan dan siap dipilih saat menjadwalkan ujian.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status arsip paket soal.');
    } finally {
      setArchivingBank(false);
    }
  };

  const handleToggleArchiveQuestion = async (q: Question) => {
    if (!selectedBank) return;
    setError(null);
    try {
      const nextArchived = !q.archived;
      await apiFetch(`/api/bank-questions/${q.id}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: nextArchived }),
      });
      await loadQuestions(selectedBank.id);
      await loadBanks(selectedBank.id);
      onBanksChanged?.();
      setFeedback(
        nextArchived
          ? `Butir soal #${q.orderIndex} diarsipkan dan tidak akan ikut masuk saat paket ini dijadwalkan.`
          : `Butir soal #${q.orderIndex} diaktifkan kembali.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status arsip butir soal.');
    }
  };

  const handleSaveManualQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBank) return;
    setSavingQ(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        type: qType,
        prompt: qPrompt.trim(),
        imageUrl: qImageUrl || null,
        topic: qTopic.trim() || selectedBank.subject,
        difficulty: qDifficulty,
        points: qPoints,
      };

      if (qType === 'single_choice' || qType === 'complex_choice') {
        payload.options = [
          { id: 'A', label: 'A', text: optA.trim() },
          { id: 'B', label: 'B', text: optB.trim() },
          { id: 'C', label: 'C', text: optC.trim() },
          { id: 'D', label: 'D', text: optD.trim() },
        ];
        payload.correctAnswer = qType === 'single_choice' ? singleKey : complexKeys;
      } else if (qType === 'true_false') {
        payload.statements = tfStatements.map(({ id, text }) => ({ id, text: text.trim() }));
        const keyMap: Record<string, boolean> = {};
        tfStatements.forEach((s) => {
          keyMap[s.id] = s.correct;
        });
        payload.correctAnswer = keyMap;
      } else if (qType === 'matching') {
        payload.matchingPairs = matchPairs.map((p) => ({
          id: p.id,
          left: p.left.trim(),
          right: p.right.trim(),
        }));
        const keyMap: Record<string, string> = {};
        matchPairs.forEach((p) => {
          keyMap[p.id] = p.right.trim();
        });
        payload.correctAnswer = keyMap;
      } else {
        payload.correctAnswer = '';
        payload.rubric = qRubric.trim();
      }

      await apiFetch(`/api/question-banks/${selectedBank.id}/questions`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setQPrompt('');
      setQImageUrl('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setQRubric('');
      setFeedback('Butir soal berhasil disimpan ke paket bank soal.');
      setToolTab('list');
      await loadQuestions(selectedBank.id);
      await loadBanks(selectedBank.id);
      onBanksChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    } finally {
      setSavingQ(false);
    }
  };

  const openQuestionEditor = (
    target: { kind: 'saved'; id: string } | { kind: 'ai'; index: number } | { kind: 'import'; index: number },
    q: Partial<Question>
  ) => {
    const type = (q.type || 'single_choice') as QuestionType;
    const defaultOptions = [
      { id: 'A', label: 'A', text: '' },
      { id: 'B', label: 'B', text: '' },
      { id: 'C', label: 'C', text: '' },
      { id: 'D', label: 'D', text: '' },
    ];
    const options =
      q.options && q.options.length > 0
        ? q.options.map((o, idx) => ({
            id: o.id || String.fromCharCode(65 + idx),
            label: o.label || String.fromCharCode(65 + idx),
            text: o.text || '',
          }))
        : defaultOptions;

    const correctSingle =
      typeof q.correctAnswer === 'string' && q.correctAnswer ? q.correctAnswer : options[0]?.id || 'A';
    const correctComplex = Array.isArray(q.correctAnswer)
      ? q.correctAnswer.map(String)
      : [options[0]?.id || 'A'];

    const keyMap =
      q.correctAnswer && typeof q.correctAnswer === 'object' && !Array.isArray(q.correctAnswer)
        ? (q.correctAnswer as Record<string, boolean>)
        : {};
    const statements =
      q.statements && q.statements.length > 0
        ? q.statements.map((s, idx) => ({
            id: s.id || `s${idx + 1}`,
            text: s.text || '',
            correct: typeof keyMap[s.id] === 'boolean' ? keyMap[s.id] : true,
          }))
        : [
            { id: 's1', text: '', correct: true },
            { id: 's2', text: '', correct: false },
          ];

    const matchingPairs =
      q.matchingPairs && q.matchingPairs.length > 0
        ? q.matchingPairs.map((m, idx) => ({
            id: m.id || `m${idx + 1}`,
            left: m.left || '',
            right: m.right || '',
          }))
        : [
            { id: 'm1', left: '', right: '' },
            { id: 'm2', left: '', right: '' },
          ];

    setEditTarget(target);
    setEditDraft({
      type,
      prompt: q.prompt || '',
      imageUrl: q.imageUrl || '',
      topic: q.topic || 'Umum',
      difficulty: (q.difficulty || 'sedang') as 'mudah' | 'sedang' | 'sukar',
      points: Number(q.points || 10),
      options,
      correctSingle,
      correctComplex,
      statements,
      matchingPairs,
      rubric: q.rubric || '',
    });
  };

  const handleSaveEditedQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editDraft) return;
    if (!editDraft.prompt.trim()) {
      setError('Teks pertanyaan tidak boleh kosong.');
      return;
    }

    let correctAnswer: unknown = '';
    if (editDraft.type === 'single_choice') {
      correctAnswer = editDraft.correctSingle;
    } else if (editDraft.type === 'complex_choice') {
      correctAnswer = editDraft.correctComplex;
    } else if (editDraft.type === 'true_false') {
      correctAnswer = Object.fromEntries(editDraft.statements.map((s) => [s.id, s.correct]));
    } else if (editDraft.type === 'matching') {
      correctAnswer = Object.fromEntries(editDraft.matchingPairs.map((m) => [m.id, m.right]));
    }

    const updatedPayload: Partial<Question> = {
      type: editDraft.type,
      prompt: editDraft.prompt.trim(),
      imageUrl: editDraft.imageUrl.trim() || null,
      topic: editDraft.topic.trim() || 'Umum',
      difficulty: editDraft.difficulty,
      points: Math.max(1, Number(editDraft.points) || 10),
      options:
        editDraft.type === 'single_choice' || editDraft.type === 'complex_choice'
          ? editDraft.options
          : undefined,
      statements:
        editDraft.type === 'true_false'
          ? editDraft.statements.map((s) => ({ id: s.id, text: s.text }))
          : undefined,
      matchingPairs: editDraft.type === 'matching' ? editDraft.matchingPairs : undefined,
      correctAnswer,
      rubric: editDraft.type === 'essay' ? editDraft.rubric : '',
    };

    if (editTarget.kind === 'ai') {
      setAiPreview((prev) =>
        prev.map((item, idx) => (idx === editTarget.index ? { ...item, ...updatedPayload } : item))
      );
      setEditTarget(null);
      setEditDraft(null);
      setFeedback(`Draf soal AI #${editTarget.index + 1} berhasil diperbarui.`);
      return;
    }

    if (editTarget.kind === 'import') {
      setImportPreview((prev) =>
        prev.map((item, idx) => (idx === editTarget.index ? { ...item, ...updatedPayload } : item))
      );
      setEditTarget(null);
      setEditDraft(null);
      setFeedback(`Pratinjau soal impor #${editTarget.index + 1} berhasil diperbarui.`);
      return;
    }

    setSavingEdit(true);
    setError(null);
    try {
      await apiFetch(`/api/bank-questions/${editTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify(updatedPayload),
      });
      if (selectedBank) await loadQuestions(selectedBank.id);
      setEditTarget(null);
      setEditDraft(null);
      setFeedback('Perubahan butir soal berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan soal.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    if (!selectedBank) return;
    await apiFetch(`/api/bank-questions/${id}`, { method: 'DELETE' });
    await loadQuestions(selectedBank.id);
    await loadBanks(selectedBank.id);
    onBanksChanged?.();
  };

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBank) return;
    setAiGenerating(true);
    setError(null);
    setAiPreview([]);
    try {
      const res = await apiFetch<{ questions: Array<Partial<Question>> }>(
        '/api/ai/generate-questions',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: selectedBank.subject,
            gradeLevel: aiGrade,
            topic: aiTopic,
            questionType: aiType,
            difficulty: aiDifficulty,
            count: Math.max(1, Math.min(10, Number(aiCount) || 2)),
            includeImages: aiIncludeImages,
            imageStyle: aiIncludeImages ? aiImageStyle : undefined,
            imageFormat: aiIncludeImages ? aiImageFormat : undefined,
          }),
        }
      );
      setAiPreview(res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghasilkan soal dengan AI.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleCommitBatch = async (items: Array<Partial<Question>>, sourceLabel: string) => {
    if (!selectedBank || items.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await apiFetch<{ importedCount: number }>(
        `/api/question-banks/${selectedBank.id}/questions/import`,
        {
          method: 'POST',
          body: JSON.stringify({ items }),
        }
      );
      setAiPreview([]);
      setImportPreview([]);
      setImportSource(null);
      setWordEquationCount(0);
      setWordImageCount(0);
      setWordWarnings([]);
      setFeedback(
        `${res.importedCount} soal dari ${sourceLabel} berhasil masuk ke paket "${selectedBank.title}".`
      );
      setToolTab('list');
      await loadQuestions(selectedBank.id);
      await loadBanks(selectedBank.id);
      onBanksChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kumpulan soal.');
    } finally {
      setImporting(false);
    }
  };

  const handleWordImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setWordWarnings([]);
    try {
      const res = await parseWordQuestionsDocx(file);
      if (res.questions.length === 0) {
        setError(
          'Tidak ditemukan butir soal bernomor (1., 2., ...) pada file Word tersebut. Pastikan mengikuti format template PG/PGK/BS/JD/ES.'
        );
        setImportPreview([]);
        setImportSource(null);
      } else {
        setImportSource('word');
        setImportPreview(res.questions);
        setWordEquationCount(res.equationCount);
        setWordImageCount(res.imageCount);
        setWordWarnings(res.warnings);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file Word (.docx). Pastikan berkas berformat .docx modern (bukan .doc lama).'
      );
    }
    e.target.value = '';
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setWordWarnings([]);
    try {
      const parsed = await parseQuestionSpreadsheet(file);
      if (parsed.length === 0) {
        setError('Tidak ditemukan baris soal valid. Pastikan kolom mengikuti template Excel (PG/PGK/BS/JD/ES).');
        setImportPreview([]);
        setImportSource(null);
      } else {
        setImportSource('excel');
        setImportPreview(parsed);
        setWordEquationCount(0);
        setWordImageCount(parsed.filter((item) => Boolean(item.imageUrl)).length);
      }
    } catch {
      setError('Gagal membaca file Excel/CSV. Gunakan file .xlsx atau .csv yang valid.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Top Controls Bar: Pure Question-Bank-First Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#1D4ED8]">
              Langkah 1 · Siapkan Paket Soal Dulu Sebelum Menjadwalkan Ujian
            </p>
            <h1 className="mt-0.5 text-lg sm:text-xl font-bold text-slate-900">
              Bank Soal Sekolah
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Buat paket soal dan isi butir soal di sini (Manual, Word + Gambar/Equation, Excel, atau AI). Setelah siap, tinggal pilih paket ini di Manajemen Ujian.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNewBank(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <Plus className="h-4 w-4 text-[#1D4ED8]" />
              Paket Soal Baru
            </button>
            {onScheduleBank &&
              selectedBank &&
              !selectedBank.archived &&
              (!userRole || userRole === 'admin' || selectedBank.createdBy === currentUserId) && (
              <button
                type="button"
                onClick={() => onScheduleBank(selectedBank.id)}
                disabled={activeQuestions.length === 0}
                title={
                  activeQuestions.length === 0
                    ? 'Tambahkan minimal 1 butir soal terlebih dahulu'
                    : 'Jadwalkan ujian menggunakan paket soal ini'
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] whitespace-nowrap cursor-pointer min-h-[40px] disabled:opacity-50"
              >
                <CalendarClock className="h-4 w-4" />
                Jadwalkan Ujian ({activeQuestions.length} soal)
              </button>
            )}
          </div>
        </div>

        {/* Bank List Directory & Packet Actions */}
        <div className="space-y-3 border-t border-slate-100 pt-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#0F294D]">
                Daftar Paket Bank Soal ({visibleBanks.length})
              </span>
              {archivedBanksCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedBanks}
                    onChange={(e) => setShowArchivedBanks(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1D4ED8]"
                  />
                  Tampilkan Arsip ({archivedBanksCount})
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Cari judul, mapel, pembuat..."
                  className="w-48 sm:w-56 rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 py-1.5 text-xs focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
              <select
                value={bankGradeFilter}
                onChange={(e) => setBankGradeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Jenjang</option>
                {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                  <optgroup key={grp.category} label={grp.category}>
                    {grp.options.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          {(() => {
            const q = bankSearch.trim().toLowerCase();
            const filteredDirectory = visibleBanks.filter((bk) => {
              if (bankGradeFilter !== 'all' && bk.gradeLevel !== bankGradeFilter) return false;
              if (!q) return true;
              return (
                bk.title.toLowerCase().includes(q) ||
                bk.subject.toLowerCase().includes(q) ||
                (bk.creatorName || '').toLowerCase().includes(q)
              );
            });
            const canManageBank = (bk?: QuestionBank | null) => {
              if (!bk) return false;
              if (!userRole || userRole === 'admin') return true;
              return bk.createdBy === currentUserId;
            };
            const canManageSelected = canManageBank(selectedBank);

            return (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-[#F8FAFC]">
                  {loadingBanks ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      Memuat daftar paket bank soal...
                    </div>
                  ) : filteredDirectory.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      {banks.length === 0
                        ? 'Belum ada paket bank soal. Klik "Paket Soal Baru" untuk memulai.'
                        : 'Tidak ada paket bank soal yang sesuai filter.'}
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3.5 py-2.5">Paket Bank Soal</th>
                          <th className="px-3.5 py-2.5">Mapel &amp; Jenjang</th>
                          <th className="px-3.5 py-2.5">Butir Soal</th>
                          <th className="px-3.5 py-2.5">Pembuat</th>
                          <th className="px-3.5 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {filteredDirectory.map((bk) => {
                          const isSelected = selectedBank?.id === bk.id;
                          const isMine = bk.createdBy === currentUserId;
                          const manageable = canManageBank(bk);
                          return (
                            <tr
                              key={bk.id}
                              onClick={() => setSelectedBankId(bk.id)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-[#EFF6FF]/80' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="px-3.5 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-[#0F294D]">{bk.title}</span>
                                  {isSelected && (
                                    <span className="rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                      Aktif
                                    </span>
                                  )}
                                  {bk.archived && (
                                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E]">
                                      Arsip
                                    </span>
                                  )}
                                </div>
                                {bk.description && (
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                                    {bk.description}
                                  </p>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 whitespace-nowrap">
                                <div className="font-semibold text-slate-800">{bk.subject}</div>
                                <div className="text-[11px] text-slate-500">{bk.gradeLevel}</div>
                              </td>
                              <td className="px-3.5 py-2.5 whitespace-nowrap font-mono font-bold text-[#0F294D]">
                                {bk.questionCount} soal
                              </td>
                              <td className="px-3.5 py-2.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-medium text-slate-700">
                                    {bk.creatorName || (bk.creatorRole === 'admin' ? 'Admin' : 'Guru')}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      bk.creatorRole === 'admin'
                                        ? 'bg-purple-100 text-purple-800'
                                        : isMine
                                          ? 'bg-emerald-100 text-[#15803D]'
                                          : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {bk.creatorRole === 'admin'
                                      ? 'Admin'
                                      : isMine
                                        ? 'Saya'
                                        : 'Guru'}
                                  </span>
                                </div>
                              </td>
                              <td
                                className="px-3.5 py-2.5 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedBankId(bk.id);
                                      setToolTab('list');
                                    }}
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F294D] hover:bg-slate-100 cursor-pointer"
                                  >
                                    Buka
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedBankId(bk.id);
                                      void handleDuplicateBank();
                                    }}
                                    disabled={duplicatingBank}
                                    title="Duplikasi paket soal"
                                    className="rounded border border-slate-200 bg-white p-1.5 text-emerald-700 hover:bg-emerald-50 cursor-pointer disabled:opacity-50"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                  {manageable ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedBankId(bk.id);
                                        if (isSelected) {
                                          void handleDeleteBank();
                                        } else {
                                          setFeedback('Paket dipilih. Klik ikon hapus pada toolbar di bawah untuk menghapus.');
                                        }
                                      }}
                                      title="Hapus paket soal"
                                      className="rounded border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-[#B91C1C] cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  ) : (
                                    <span
                                      title={
                                        bk.creatorRole === 'admin'
                                          ? 'Bank soal milik Admin tidak dapat dihapus/diubah oleh Guru'
                                          : 'Hanya pembuat bank soal atau Admin yang dapat menghapus'
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-500"
                                    >
                                      <Lock className="h-3 w-3" />
                                      Terkunci
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                {selectedBank && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                    <div className="text-xs text-slate-600">
                      <span className="font-bold text-[#0F294D]">{selectedBank.title}</span> ·{' '}
                      {selectedBank.subject} · {selectedBank.gradeLevel} ·{' '}
                      <strong className="font-mono text-[#0F294D] tabular-nums">
                        {activeQuestions.length}
                      </strong>{' '}
                      butir aktif
                      {!canManageSelected && (
                        <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-[#92400E]">
                          <Lock className="h-3 w-3" />
                          {selectedBank.creatorRole === 'admin'
                            ? 'Milik Admin (Hanya Baca · Bisa Duplikasi)'
                            : 'Milik Guru Lain (Hanya Baca · Bisa Duplikasi)'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canManageSelected && (
                        <button
                          type="button"
                          onClick={handleOpenEditBank}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          title="Ubah Nama, Mapel, atau Kelas Paket Soal"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          Edit Paket
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDuplicateBank()}
                        disabled={duplicatingBank}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                        title="Gandakan Paket Soal Beserta Seluruh Butir Soalnya"
                      >
                        <Copy className="h-3.5 w-3.5 text-emerald-600" />
                        {duplicatingBank ? 'Menduplikasi...' : 'Duplikasi'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportWord()}
                        disabled={exportingWord || questions.length === 0}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <FileText className="h-3.5 w-3.5 text-[#1D4ED8]" />
                        {exportingWord ? 'Mengekspor...' : 'Ekspor Word'}
                      </button>
                      {canManageSelected && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchiveBank()}
                            disabled={archivingBank}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                              selectedBank.archived
                                ? 'border-emerald-200 bg-emerald-50 text-[#15803D] hover:bg-emerald-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {selectedBank.archived ? (
                              <>
                                <ArchiveRestore className="h-3.5 w-3.5" />
                                Pulihkan
                              </>
                            ) : (
                              <>
                                <Archive className="h-3.5 w-3.5 text-slate-500" />
                                Arsipkan
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteBank()}
                            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:text-[#B91C1C] cursor-pointer"
                            title="Hapus Paket Soal"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {/* Mode Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit max-w-full">
          {[
            {
              id: 'list',
              label: `Daftar Soal (${activeQuestions.length}${archivedQuestions.length > 0 ? ` · ${archivedQuestions.length} arsip` : ''})`,
            },
            ...(canManageSelected
              ? [
                  { id: 'import', label: 'Impor Word & Excel' },
                  { id: 'manual', label: 'Tambah Manual' },
                  { id: 'ai', label: 'AI Generator' },
                ]
              : []),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setToolTab(tab.id as typeof toolTab);
                setError(null);
              }}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                toolTab === tab.id
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {!canManageSelected && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
            Mode baca saja — duplikasi paket ini jika ingin mengedit atau menambah soal.
          </span>
        )}
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#15803D]">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-[#B91C1C]">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* TAB 1: QUESTION LIST */}
      {toolTab === 'list' && (
        <div className="space-y-3">
          {selectedBank?.archived && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-[#92400E]">
              <span>
                <strong>Paket Soal Diarsipkan:</strong> Paket ini tidak muncul di daftar pilihan Manajemen Ujian sampai dipulihkan.
              </span>
              {canManageSelected ? (
                <button
                  type="button"
                  onClick={() => void handleToggleArchiveBank()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-[#0F294D] hover:bg-amber-100 whitespace-nowrap cursor-pointer self-start sm:self-auto"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Pulihkan Paket
                </button>
              ) : (
                <span className="text-[11px] font-medium text-amber-800">
                  Hanya pembuat paket atau admin yang dapat memulihkan.
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setQuestionStatusFilter('active')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  questionStatusFilter === 'active'
                    ? 'bg-white text-[#0F294D] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Soal Aktif ({activeQuestions.length})
              </button>
              <button
                type="button"
                onClick={() => setQuestionStatusFilter('archived')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  questionStatusFilter === 'archived'
                    ? 'bg-white text-[#0F294D] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Arsip Butir ({archivedQuestions.length})
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedBank && (
                <button
                  type="button"
                  onClick={() => {
                    setToolTab('manual');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Buat Soal Baru
                </button>
              )}
              <p className="text-xs text-slate-500">
                Soal yang sudah pernah diujikan dapat diarsipkan agar tidak ikut keluar saat paket dijadwalkan ulang.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {loading || loadingBanks ? (
              <div className="p-8 text-center text-sm text-slate-500">Memuat butir soal...</div>
            ) : !selectedBank ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  Belum ada paket bank soal. Buat paket soal pertama Anda sebelum menjadwalkan ujian.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewBank(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Buat Paket Soal Pertama
                </button>
              </div>
            ) : displayedQuestions.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  {questionStatusFilter === 'archived'
                    ? 'Belum ada butir soal yang diarsipkan pada paket ini.'
                    : canManageSelected
                      ? 'Paket soal ini masih kosong. Impor dari Word (.docx) + Gambar/Equation, Excel, tambah manual, atau pakai AI Generator.'
                      : 'Paket soal ini masih kosong.'}
                </p>
                {questionStatusFilter === 'active' && canManageSelected && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setToolTab('manual')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Buat Soal Baru
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolTab('import')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#1D4ED8]" />
                      Impor Word / Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolTab('ai')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Buat Soal dengan AI
                    </button>
                  </div>
                )}
              </div>
            ) : (
              displayedQuestions.map((q) => (
                <div key={q.id} className="p-5 flex items-start justify-between gap-4">
                  <div className="space-y-2 max-w-4xl min-w-0">
                    <div className="text-xs text-slate-500">
                      <span className="font-mono font-bold text-[#0F294D]">#{q.orderIndex}</span>
                      <span> · </span>
                      <span className="font-semibold text-[#1D4ED8]">{QUESTION_TYPE_LABELS[q.type]}</span>
                      <span> · </span>
                      <span>{q.topic}</span>
                      <span> · </span>
                      <span className="capitalize">{q.difficulty}</span>
                      <span> · </span>
                      <span className="font-mono tabular-nums">{q.points} poin</span>
                      {q.imageUrl && (
                        <>
                          <span> · </span>
                          <span className="font-semibold text-[#15803D]">Memiliki Gambar</span>
                        </>
                      )}
                      {q.archived && (
                        <>
                          <span> · </span>
                          <span className="font-semibold text-[#B45309]">Diarsipkan</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm text-slate-900 leading-relaxed">
                      <MathText text={q.prompt} />
                    </div>

                    {q.imageUrl && (
                      <div className="max-w-sm overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC] p-2">
                        <img
                          src={q.imageUrl}
                          alt={`Ilustrasi soal #${q.orderIndex}`}
                          referrerPolicy="no-referrer"
                          className="max-h-48 w-full object-contain bg-white rounded"
                        />
                      </div>
                    )}

                    {q.options && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs text-slate-600">
                        {q.options.map((o) => {
                          const isKey =
                            q.correctAnswer === o.id ||
                            (Array.isArray(q.correctAnswer) && q.correctAnswer.includes(o.id));
                          return (
                            <div
                              key={o.id}
                              className={isKey ? 'font-semibold text-[#15803D]' : ''}
                            >
                              <span className="font-mono mr-1">{o.label}.</span>
                              <MathText text={o.text} /> {isKey ? '(Kunci)' : ''}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'true_false' && q.statements && (
                      <div className="space-y-1 pt-1 text-xs text-slate-600">
                        {q.statements.map((stmt, idx) => {
                          const keyMap = (q.correctAnswer || {}) as Record<string, boolean>;
                          const isTrue = keyMap[stmt.id];
                          return (
                            <div key={stmt.id} className="flex items-start gap-2">
                              <span className="font-mono text-slate-400">P{idx + 1}.</span>
                              <span className="flex-1">
                                <MathText text={stmt.text} />
                              </span>
                              <span
                                className={`font-semibold shrink-0 ${
                                  isTrue ? 'text-[#15803D]' : 'text-[#B91C1C]'
                                }`}
                              >
                                [{isTrue ? 'Benar' : 'Salah'}]
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'matching' && q.matchingPairs && (
                      <div className="space-y-1 pt-1 text-xs text-slate-600">
                        {q.matchingPairs.map((pair, idx) => (
                          <div key={pair.id} className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-slate-400">K{idx + 1}.</span>
                            <span className="font-medium text-slate-800">
                              <MathText text={pair.left} />
                            </span>
                            <span className="text-slate-400">→</span>
                            <span className="font-semibold text-[#15803D]">
                              <MathText text={pair.right} />
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {q.rubric && (
                      <p className="text-xs text-slate-600 pt-1">
                        <strong>{q.type === 'essay' ? 'Rubrik:' : 'Pembahasan:'}</strong>{' '}
                        <MathText text={q.rubric} />
                      </p>
                    )}
                  </div>

                  {canManageSelected && (
                    <div className="flex flex-col sm:flex-row items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openQuestionEditor({ kind: 'saved', id: q.id }, q)}
                        className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-[#1D4ED8] cursor-pointer"
                        title="Edit butir soal"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleArchiveQuestion(q)}
                        className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:border-amber-200 hover:bg-amber-50 hover:text-[#B45309] cursor-pointer"
                        title={q.archived ? 'Pulihkan dari arsip' : 'Arsipkan soal ini'}
                      >
                        {q.archived ? (
                          <ArchiveRestore className="h-4 w-4 text-[#15803D]" />
                        ) : (
                          <Archive className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuestion(q.id)}
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-[#B91C1C] cursor-pointer"
                        title="Hapus permanen soal"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MANUAL 5-TYPE EDITOR WITH LIVE MATH EQUATION PREVIEW */}
      {toolTab === 'manual' && (
        <form
          onSubmit={handleSaveManualQuestion}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Tipe Soal CBT</label>
              <select
                value={qType}
                onChange={(e) => setQType(e.target.value as QuestionType)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="single_choice">Pilihan Ganda (PG)</option>
                <option value="complex_choice">Pilihan Ganda Kompleks (PGK)</option>
                <option value="true_false">Benar / Salah (BS)</option>
                <option value="matching">Jodohkan (JD)</option>
                <option value="essay">Esai / Uraian (ES)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Topik Materi</label>
              <input
                type="text"
                value={qTopic}
                onChange={(e) => setQTopic(e.target.value)}
                placeholder="Misal: Persamaan Kuadrat"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Kesukaran</label>
              <select
                value={qDifficulty}
                onChange={(e) => setQDifficulty(e.target.value as 'mudah' | 'sedang' | 'sukar')}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="mudah">Mudah</option>
                <option value="sedang">Sedang</option>
                <option value="sukar">Sukar</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Bobot Poin</label>
              <input
                type="number"
                min={1}
                max={50}
                value={qPoints}
                onChange={(e) => setQPoints(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                Naskah Pertanyaan (mendukung rumus <code className="font-mono">$...$</code>)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                  <Sigma className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  Sisipkan Rumus:
                </span>
                {MATH_SNIPPETS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      setQPrompt((prev) => (prev ? `${prev} ${item.snippet}` : item.snippet))
                    }
                    className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#0F294D] hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={qPrompt}
              onChange={(e) => setQPrompt(e.target.value)}
              placeholder="Tuliskan soal SMP secara jelas. Contoh: Hitung nilai $x$ jika $x^{2} - 9 = 0$."
              className="w-full rounded-lg border border-slate-200 p-3 text-sm"
              required
            />
            {qPrompt.includes('$') && (
              <div className="rounded-lg border border-blue-200 bg-[#F8FAFC] p-3 text-sm text-slate-900">
                <p className="text-[11px] font-semibold text-[#1D4ED8] mb-1">
                  Pratinjau Tampilan Rumus di Layar Siswa:
                </p>
                <MathText text={qPrompt} />
              </div>
            )}

            {/* Optional Question Illustration Image Upload */}
            <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <ImageIcon className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  Gambar / Diagram Soal (Opsional · Ikut diekspor ke Word)
                </span>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 cursor-pointer">
                  <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  {qImageUrl ? 'Ganti Gambar' : 'Unggah Gambar (PNG/JPG)'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleManualImagePick}
                    className="hidden"
                  />
                </label>
              </div>
              {qImageUrl && (
                <div className="relative inline-block rounded-lg border border-slate-200 bg-white p-2">
                  <img
                    src={qImageUrl}
                    alt="Pratinjau gambar soal"
                    className="max-h-40 rounded object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setQImageUrl('')}
                    className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:text-[#B91C1C] cursor-pointer"
                    title="Hapus gambar"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {(qType === 'single_choice' || qType === 'complex_choice') && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'A', val: optA, set: setOptA },
                  { key: 'B', val: optB, set: setOptB },
                  { key: 'C', val: optC, set: setOptC },
                  { key: 'D', val: optD, set: setOptD },
                ].map((o) => (
                  <div key={o.key}>
                    <label className="block text-xs font-semibold text-slate-600">
                      Pilihan {o.key}
                    </label>
                    <input
                      type="text"
                      value={o.val}
                      onChange={(e) => o.set(e.target.value)}
                      placeholder={`Isi opsi ${o.key} (boleh memakai $rumus$)`}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                      required
                    />
                    {o.val.includes('$') && (
                      <div className="mt-1 text-xs text-[#0F294D]">
                        Pratinjau: <MathText text={o.val} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {qType === 'single_choice' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Kunci Jawaban</label>
                  <select
                    value={singleKey}
                    onChange={(e) => setSingleKey(e.target.value)}
                    className="mt-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                  >
                    <option value="A">A</option>
                    <option value="B">B</option>
                    <option value="C">C</option>
                    <option value="D">D</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Kunci Jawaban Kompleks (pilih lebih dari satu)
                  </label>
                  <div className="mt-1.5 flex items-center gap-3">
                    {['A', 'B', 'C', 'D'].map((k) => {
                      const active = complexKeys.includes(k);
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() =>
                            setComplexKeys((prev) =>
                              active ? prev.filter((x) => x !== k) : [...prev, k]
                            )
                          }
                          className={`h-9 w-9 rounded-lg border font-mono text-xs font-bold cursor-pointer ${
                            active
                              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {k}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {qType === 'true_false' && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-700">Daftar Pernyataan & Kunci</p>
              {tfStatements.map((s, idx) => (
                <div key={s.id} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={s.text}
                    onChange={(e) =>
                      setTfStatements((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item))
                      )
                    }
                    placeholder={`Pernyataan ${idx + 1} (mendukung $rumus$)`}
                    className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                  <select
                    value={s.correct ? 'true' : 'false'}
                    onChange={(e) =>
                      setTfStatements((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, correct: e.target.value === 'true' } : item
                        )
                      )
                    }
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="true">Benar</option>
                    <option value="false">Salah</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {qType === 'matching' && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-700">Pasangan Menjodohkan</p>
              {matchPairs.map((p, idx) => (
                <div key={p.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={p.left}
                    onChange={(e) =>
                      setMatchPairs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, left: e.target.value } : item))
                      )
                    }
                    placeholder={`Premis Kiri ${idx + 1}`}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                  <input
                    type="text"
                    value={p.right}
                    onChange={(e) =>
                      setMatchPairs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, right: e.target.value } : item))
                      )
                    }
                    placeholder={`Pasangan Benar ${idx + 1} (misal $H_{2}O$)`}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                </div>
              ))}
            </div>
          )}

          {qType === 'essay' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Rubrik Penilaian Esai
              </label>
              <textarea
                rows={2}
                value={qRubric}
                onChange={(e) => setQRubric(e.target.value)}
                placeholder="Pedoman penskoran untuk guru dan rekomendasi AI..."
                className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingQ}
              className="rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
            >
              {savingQ ? 'Menyimpan...' : 'Simpan Butir Soal'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: AI GENERATOR SOAL SMP */}
      {toolTab === 'ai' && (
        <div className="space-y-5">
          <form
            onSubmit={handleGenerateAi}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">
                AI Generator Soal SMP (Kurikulum Merdeka)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Susun butir soal otomatis beserta kunci jawaban, rumus matematis, dan rubrik menggunakan provider AI aktif (Google Gemini atau AI lain yang dipilih Admin).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-700">Topik Materi</label>
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Kelas</label>
                <select
                  value={aiGrade}
                  onChange={(e) => setAiGrade(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                    <optgroup key={grp.category} label={grp.category}>
                      {grp.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Tipe Soal</label>
                <select
                  value={aiType}
                  onChange={(e) => setAiType(e.target.value as QuestionType)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="single_choice">Pilihan Ganda</option>
                  <option value="complex_choice">PG Kompleks</option>
                  <option value="true_false">Benar / Salah</option>
                  <option value="matching">Menjodohkan</option>
                  <option value="essay">Esai / Uraian</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Jumlah (1–10) &amp; Level
                </label>
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={aiCount}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      if (Number.isNaN(raw)) return;
                      setAiCount(Math.max(1, Math.min(10, Math.floor(raw))));
                    }}
                    placeholder="1–10"
                    className="rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm"
                  />
                  <select
                    value={aiDifficulty}
                    onChange={(e) => setAiDifficulty(e.target.value as 'mudah' | 'sedang' | 'sukar')}
                    className="rounded-lg border border-slate-200 px-2 py-2 text-xs"
                  >
                    <option value="mudah">Mudah</option>
                    <option value="sedang">Sedang</option>
                    <option value="sukar">Sukar</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <label className="inline-flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiIncludeImages}
                    onChange={(e) => setAiIncludeImages(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
                  />
                  <span>
                    <strong className="text-[#0F294D]">Sertakan Soal Bergambar (AI Image / SVG)</strong>
                    <span className="block text-[11px] text-slate-500">
                      AI otomatis membuat ilustrasi gambar (PNG non-SVG atau SVG vektor) yang cocok dengan soal dan penjelasannya.
                    </span>
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={aiGenerating}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {aiGenerating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {aiGenerating ? 'Menyusun Soal AI...' : 'Buat Draf Soal AI'}
                </button>
              </div>

              {aiIncludeImages && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0F294D]">
                      Format &amp; Model Gambar AI
                    </p>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setAiImageFormat('raster')}
                        className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                          aiImageFormat === 'raster'
                            ? 'bg-[#1D4ED8] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Non-SVG (PNG AI)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiImageFormat('svg')}
                        className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                          aiImageFormat === 'svg'
                            ? 'bg-[#1D4ED8] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        SVG Edukatif
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {[
                      { id: 'auto', label: 'Otomatis', desc: 'Sesuai materi' },
                      { id: 'diagram_2d', label: '2D Datar', desc: 'Diagram & grafik' },
                      { id: 'isometric_3d', label: '3D Isometrik', desc: 'Shading & volume' },
                      { id: 'caricature', label: 'Karikatur', desc: 'Kartun edukatif' },
                      { id: 'infographic', label: 'Infografis', desc: 'Bagan & alur' },
                      { id: 'sketch', label: 'Sketsa', desc: 'Blueprint / pensil' },
                    ].map((styleOpt) => (
                      <button
                        key={styleOpt.id}
                        type="button"
                        onClick={() =>
                          setAiImageStyle(
                            styleOpt.id as
                              | 'auto'
                              | 'diagram_2d'
                              | 'isometric_3d'
                              | 'caricature'
                              | 'infographic'
                              | 'sketch'
                          )
                        }
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          aiImageStyle === styleOpt.id
                            ? 'border-[#1D4ED8] bg-white text-[#0F294D] shadow-xs ring-1 ring-[#1D4ED8]'
                            : 'border-slate-200 bg-white/70 text-slate-600 hover:border-blue-300'
                        }`}
                      >
                        <span className="block text-xs font-bold">{styleOpt.label}</span>
                        <span className="block text-[10px] text-slate-500">{styleOpt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </form>

          {aiGenerating && (
            <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1D4ED8] text-white shrink-0">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0F294D]">
                    Sedang menyusun {aiCount} soal {selectedBank?.subject || ''} ({aiGrade})
                    {aiIncludeImages ? ' beserta ilustrasi gambar...' : '...'}
                  </p>
                  <p className="text-xs text-slate-600">
                    AI sedang merangkai naskah soal, opsi jawaban, kunci, dan pembahasan. Estimasi 5–25 detik tergantung jumlah soal.
                  </p>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/80">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-[#1D4ED8]" />
              </div>
            </div>
          )}

          {aiPreview.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-slate-900">
                  Pratinjau {aiPreview.length} Soal Hasil AI
                </p>
                <button
                  type="button"
                  onClick={() => void handleCommitBatch(aiPreview, 'AI Generator')}
                  disabled={importing}
                  className="rounded-lg bg-[#0F294D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] cursor-pointer"
                >
                  {importing ? 'Menyimpan...' : 'Simpan Semua ke Bank Soal'}
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {aiPreview.map((item, i) => {
                  const tfKeyMap =
                    item.type === 'true_false' &&
                    item.correctAnswer &&
                    typeof item.correctAnswer === 'object' &&
                    !Array.isArray(item.correctAnswer)
                      ? (item.correctAnswer as Record<string, boolean>)
                      : {};
                  return (
                    <div key={i} className="py-3.5 flex items-start justify-between gap-3 text-sm">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="font-semibold text-slate-900">
                          {i + 1}. <MathText text={item.prompt} />
                        </div>

                        {item.imageUrl && (
                          <div className="max-w-md overflow-hidden rounded-lg border border-slate-200 bg-white p-2.5">
                            <img
                              src={item.imageUrl}
                              alt={`Ilustrasi AI soal #${i + 1}`}
                              className="max-h-56 w-full object-contain rounded"
                            />
                          </div>
                        )}

                        {(item.type === 'single_choice' || item.type === 'complex_choice') &&
                          Array.isArray(item.options) &&
                          item.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-4">
                              {item.options.map((opt) => {
                                const isCorrect =
                                  item.type === 'single_choice'
                                    ? String(item.correctAnswer || '') === opt.id
                                    : Array.isArray(item.correctAnswer) &&
                                      item.correctAnswer.includes(opt.id);
                                return (
                                  <div
                                    key={opt.id}
                                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                      isCorrect
                                        ? 'border-emerald-300 bg-emerald-50 text-[#15803D] font-semibold'
                                        : 'border-slate-200 bg-slate-50/70 text-slate-700'
                                    }`}
                                  >
                                    <span className="font-mono font-bold shrink-0">{opt.label}.</span>
                                    <span className="flex-1 min-w-0">
                                      <MathText text={opt.text} />
                                    </span>
                                    {isCorrect && (
                                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shrink-0">
                                        Benar
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                        {item.type === 'true_false' &&
                          Array.isArray(item.statements) &&
                          item.statements.length > 0 && (
                            <div className="space-y-1 pl-4">
                              {item.statements.map((st, sIdx) => {
                                const isTrue = Boolean(tfKeyMap[st.id]);
                                return (
                                  <div
                                    key={st.id || sIdx}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-700"
                                  >
                                    <span>
                                      {sIdx + 1}. <MathText text={st.text} />
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                        isTrue
                                          ? 'bg-emerald-100 text-[#15803D]'
                                          : 'bg-rose-100 text-[#B91C1C]'
                                      }`}
                                    >
                                      {isTrue ? 'Benar' : 'Salah'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                        {item.type === 'matching' &&
                          Array.isArray(item.matchingPairs) &&
                          item.matchingPairs.length > 0 && (
                            <div className="space-y-1 pl-4">
                              {item.matchingPairs.map((pair, pIdx) => (
                                <div
                                  key={pair.id || pIdx}
                                  className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-700"
                                >
                                  <span className="font-semibold">
                                    <MathText text={pair.left} />
                                  </span>
                                  <span className="text-slate-400">→</span>
                                  <span className="font-semibold text-[#15803D]">
                                    <MathText text={pair.right} />
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                        {item.rubric && (
                          <div className="ml-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                            <span className="font-semibold text-slate-800">
                              {item.type === 'essay' ? 'Rubrik Penilaian: ' : 'Penjelasan / Pembahasan: '}
                            </span>
                            <MathText text={item.rubric} />
                          </div>
                        )}

                        <p className="text-xs text-slate-500">
                          Topik: {item.topic} · Bobot: {item.points} poin
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openQuestionEditor({ kind: 'ai', index: i }, item)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAiPreview((prev) => prev.filter((_, idx) => idx !== i))
                          }
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Hapus draf ini"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: WORD (.DOCX) + EQUATION & EXCEL IMPORT / EXPORT */}
      {toolTab === 'import' && (
        <div className="space-y-5">
          {/* Card 1: Microsoft Word (.docx) + Equation */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#1D4ED8]">
                  Dukungan Word Equation (OMML), Deteksi Gambar & 5 Model Soal
                </p>
                <h3 className="mt-0.5 text-base font-bold text-slate-900">
                  Impor & Ekspor Bank Soal Microsoft Word (.docx) + Gambar & Equation
                </h3>
                <p className="mt-1 text-xs text-slate-500 max-w-2xl leading-relaxed">
                  Gambar yang disisipkan di Microsoft Word (diagram, grafik, foto) serta rumus <strong>Insert → Equation</strong> otomatis terdeteksi saat impor dan ikut disematkan kembali saat ekspor. Gunakan kode model resmi: <strong>PG</strong> (Pilihan Ganda), <strong>PGK</strong> (PG Kompleks), <strong>BS</strong> (Benar/Salah), <strong>JD</strong> (Jodohkan), dan <strong>ES</strong> (Esai).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownloadWordTemplate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-4 w-4 text-[#1D4ED8]" />
                  Unduh Template Word (PG/PGK/BS/JD/ES)
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWord()}
                  disabled={exportingWord || questions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#173a6b] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <FileText className="h-4 w-4" />
                  {exportingWord ? 'Mengekspor...' : `Ekspor ${activeQuestions.length || questions.length} Soal ke Word`}
                </button>
              </div>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-blue-300 bg-[#F8FAFC] p-7 text-center cursor-pointer hover:border-[#1D4ED8] hover:bg-blue-50/40 transition-colors">
              <FileText className="h-8 w-8 text-[#1D4ED8]" />
              <span className="mt-2 text-sm font-semibold text-slate-900">
                Unggah File Microsoft Word (.docx) Berisi Soal, Gambar & Rumus
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Otomatis mendeteksi gambar Word, Equation (m:oMath), serta kode model TIPE: PG · PGK · BS · JD · ES
              </span>
              <input
                type="file"
                accept=".docx"
                onChange={(e) => void handleWordImport(e)}
                className="hidden"
              />
            </label>
          </div>

          {/* Shared Rich Import Preview (with rendered KaTeX formulas & Word images) */}
          {importPreview.length > 0 && (
            <div className="rounded-xl border border-blue-200 bg-white p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    Pratinjau {importPreview.length} Soal dari{' '}
                    {importSource === 'word' ? 'Microsoft Word (.docx)' : 'Spreadsheet Excel/CSV'}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Target paket soal:{' '}
                    <strong className="text-[#0F294D]">{selectedBank?.title}</strong>
                    {importSource === 'word' && (
                      <>
                        {' '}
                        ·{' '}
                        <span className="font-semibold text-[#1D4ED8]">
                          {wordEquationCount} rumus Equation · {wordImageCount} gambar terdeteksi
                        </span>
                      </>
                    )}
                    {importSource === 'excel' && wordImageCount > 0 && (
                      <>
                        {' '}
                        ·{' '}
                        <span className="font-semibold text-[#15803D]">
                          {wordImageCount} gambar tertaut
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview([]);
                      setImportSource(null);
                      setWordImageCount(0);
                      setWordWarnings([]);
                    }}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCommitBatch(
                        importPreview,
                        importSource === 'word' ? 'Impor Word (.docx)' : 'Impor Excel/CSV'
                      )
                    }
                    disabled={importing}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {importing ? 'Menyimpan...' : `Simpan ${importPreview.length} Soal ke Bank Soal`}
                  </button>
                </div>
              </div>

              {wordWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-[#92400E]">
                  <strong>Catatan Parser:</strong> {wordWarnings.join(' · ')}
                </div>
              )}

              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto pr-1">
                {importPreview.map((item, idx) => (
                  <div key={idx} className="py-3 space-y-1.5 text-xs text-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#0F294D]">#{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#1D4ED8]">
                          {QUESTION_TYPE_LABELS[(item.type || 'single_choice') as QuestionType]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.topic || 'Umum'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{item.points || 10} poin</span>
                        {item.imageUrl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#15803D]">Gambar Terdeteksi</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openQuestionEditor({ kind: 'import', index: idx }, item)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setImportPreview((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Hapus dari pratinjau"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="text-sm text-slate-900 leading-relaxed">
                      <MathText text={item.prompt} />
                    </div>

                    {item.imageUrl && (
                      <div className="max-w-xs overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC] p-1.5">
                        <img
                          src={item.imageUrl}
                          alt={`Pratinjau gambar impor #${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="max-h-40 w-full object-contain bg-white rounded"
                        />
                      </div>
                    )}

                    {item.options && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pt-0.5">
                        {item.options.map((o) => {
                          const isKey =
                            item.correctAnswer === o.id ||
                            (Array.isArray(item.correctAnswer) &&
                              item.correctAnswer.includes(o.id));
                          return (
                            <div
                              key={o.id}
                              className={isKey ? 'font-semibold text-[#15803D]' : 'text-slate-600'}
                            >
                              <span className="font-mono mr-1">{o.label}.</span>
                              <MathText text={o.text} /> {isKey ? '(Kunci)' : ''}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {item.statements && (
                      <div className="space-y-0.5 pt-0.5">
                        {item.statements.map((s, sIdx) => {
                          const keyMap = (item.correctAnswer || {}) as Record<string, boolean>;
                          return (
                            <div key={s.id}>
                              <span className="font-mono text-slate-400 mr-1">P{sIdx + 1}:</span>
                              <MathText text={s.text} />{' '}
                              <strong className="text-[#1D4ED8]">
                                [{keyMap[s.id] ? 'Benar' : 'Salah'}]
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {item.matchingPairs && (
                      <div className="space-y-0.5 pt-0.5">
                        {item.matchingPairs.map((p, pIdx) => (
                          <div key={p.id}>
                            <span className="font-mono text-slate-400 mr-1">K{pIdx + 1}:</span>
                            <MathText text={p.left} /> →{' '}
                            <strong className="text-[#15803D]">
                              <MathText text={p.right} />
                            </strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {item.rubric && (
                      <p className="text-slate-500">
                        <strong>Rubrik:</strong> <MathText text={item.rubric} />
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Card 2: Microsoft Excel / CSV */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Impor Massal Soal dari Excel / CSV (.xlsx / .csv)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Unduh template spreadsheet resmi berisi 5 contoh model kode (<strong>PG, PGK, BS, JD, ES</strong>), susun soal di Excel atau Google Sheets, lalu unggah ke bank soal.
                </p>
              </div>
              <button
                type="button"
                onClick={downloadQuestionTemplateExcel}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Unduh Template .xlsx (PG/PGK/BS/JD/ES)
              </button>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] p-7 text-center cursor-pointer hover:border-[#1D4ED8] transition-colors">
              <FileSpreadsheet className="h-8 w-8 text-[#1D4ED8]" />
              <span className="mt-2 text-sm font-semibold text-slate-900">
                Pilih File Excel (.xlsx) atau CSV
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Mendukung seluruh 5 kode model: PG · PGK · BS · JD · ES serta kolom gambar_url
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleExcelImport(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {/* New Question Bank Modal (Simple 3-field setup) */}
      {showNewBank && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-lg font-bold text-slate-900">Buat Paket Bank Soal Baru</h3>
            <p className="mt-1 text-xs text-slate-500">
              Siapkan paket soal terlebih dahulu. Pengaturan tanggal, ruang, dan kelas dilakukan nanti di Manajemen Ujian.
            </p>
            <form onSubmit={handleCreateBank} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Paket Soal
                </label>
                <input
                  type="text"
                  value={newBank.title}
                  onChange={(e) => setNewBank((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Misal: PTS Matematika Kelas VIII — Aljabar"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mata Pelajaran</label>
                  <input
                    type="text"
                    value={newBank.subject}
                    onChange={(e) => setNewBank((p) => ({ ...p, subject: e.target.value }))}
                    placeholder="Matematika"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Jenjang Kelas</label>
                  <select
                    value={newBank.gradeLevel}
                    onChange={(e) => setNewBank((p) => ({ ...p, gradeLevel: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                      <optgroup key={grp.category} label={grp.category}>
                        {grp.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Catatan Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={newBank.description}
                  onChange={(e) => setNewBank((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Misal: Bab 1–3 Semester Genap"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewBank(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                >
                  Simpan Paket Soal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT BUTIR SOAL (SAVED / AI / IMPORT) */}
      {editTarget && editDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-bold text-[#0F294D]">
                Edit Butir Soal
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setEditDraft(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedQuestion} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Tipe Soal</label>
                  <select
                    value={editDraft.type}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, type: e.target.value as QuestionType } : prev
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  >
                    <option value="single_choice">Pilihan Ganda</option>
                    <option value="complex_choice">PG Kompleks</option>
                    <option value="true_false">Benar / Salah</option>
                    <option value="matching">Menjodohkan</option>
                    <option value="essay">Esai / Uraian</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Topik</label>
                  <input
                    type="text"
                    value={editDraft.topic}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, topic: e.target.value } : prev))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Kesukaran</label>
                  <select
                    value={editDraft.difficulty}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              difficulty: e.target.value as 'mudah' | 'sedang' | 'sukar',
                            }
                          : prev
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs"
                  >
                    <option value="mudah">Mudah</option>
                    <option value="sedang">Sedang</option>
                    <option value="sukar">Sukar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Bobot Poin</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={editDraft.points}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, points: Number(e.target.value) || 10 } : prev
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Pertanyaan (mendukung rumus LaTeX $...$)
                </label>
                <textarea
                  rows={3}
                  required
                  value={editDraft.prompt}
                  onChange={(e) =>
                    setEditDraft((prev) => (prev ? { ...prev, prompt: e.target.value } : prev))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
                {editDraft.prompt.trim() && (
                  <div className="mt-1.5 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-slate-800">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mr-2">
                      Pratinjau:
                    </span>
                    <MathText text={editDraft.prompt} />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  URL Gambar / Data URI (Opsional)
                </label>
                <input
                  type="text"
                  value={editDraft.imageUrl}
                  onChange={(e) =>
                    setEditDraft((prev) => (prev ? { ...prev, imageUrl: e.target.value } : prev))
                  }
                  placeholder="Kosongkan jika tidak ada gambar"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
                />
              </div>

              {(editDraft.type === 'single_choice' || editDraft.type === 'complex_choice') && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pilihan Jawaban & Kunci
                  </label>
                  {editDraft.options.map((opt, idx) => {
                    const isSelected =
                      editDraft.type === 'single_choice'
                        ? editDraft.correctSingle === opt.id
                        : editDraft.correctComplex.includes(opt.id);
                    return (
                      <div key={opt.id} className="flex items-center gap-2">
                        <input
                          type={editDraft.type === 'single_choice' ? 'radio' : 'checkbox'}
                          name="edit-correct-choice"
                          checked={isSelected}
                          onChange={() =>
                            setEditDraft((prev) => {
                              if (!prev) return prev;
                              if (prev.type === 'single_choice') {
                                return { ...prev, correctSingle: opt.id };
                              }
                              const exists = prev.correctComplex.includes(opt.id);
                              return {
                                ...prev,
                                correctComplex: exists
                                  ? prev.correctComplex.filter((c) => c !== opt.id)
                                  : [...prev.correctComplex, opt.id],
                              };
                            })
                          }
                          className="cursor-pointer"
                        />
                        <span className="font-mono text-xs font-bold text-slate-600 w-5">
                          {opt.label}.
                        </span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            setEditDraft((prev) => {
                              if (!prev) return prev;
                              const next = [...prev.options];
                              next[idx] = { ...next[idx], text: e.target.value };
                              return { ...prev, options: next };
                            })
                          }
                          className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {editDraft.type === 'true_false' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pernyataan Benar / Salah
                  </label>
                  {editDraft.statements.map((stmt, idx) => (
                    <div key={stmt.id} className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500 w-6">P{idx + 1}.</span>
                      <input
                        type="text"
                        value={stmt.text}
                        onChange={(e) =>
                          setEditDraft((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.statements];
                            next[idx] = { ...next[idx], text: e.target.value };
                            return { ...prev, statements: next };
                          })
                        }
                        className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={stmt.correct ? 'true' : 'false'}
                        onChange={(e) =>
                          setEditDraft((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.statements];
                            next[idx] = { ...next[idx], correct: e.target.value === 'true' };
                            return { ...prev, statements: next };
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                      >
                        <option value="true">Benar</option>
                        <option value="false">Salah</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}

              {editDraft.type === 'matching' && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pasangan Menjodohkan
                  </label>
                  {editDraft.matchingPairs.map((pair, idx) => (
                    <div key={pair.id} className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={pair.left}
                        placeholder={`Premis ${idx + 1}`}
                        onChange={(e) =>
                          setEditDraft((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.matchingPairs];
                            next[idx] = { ...next[idx], left: e.target.value };
                            return { ...prev, matchingPairs: next };
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={pair.right}
                        placeholder={`Pasangan ${idx + 1}`}
                        onChange={(e) =>
                          setEditDraft((prev) => {
                            if (!prev) return prev;
                            const next = [...prev.matchingPairs];
                            next[idx] = { ...next[idx], right: e.target.value };
                            return { ...prev, matchingPairs: next };
                          })
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}

              {editDraft.type === 'essay' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Rubrik Penilaian Esai
                  </label>
                  <textarea
                    rows={3}
                    value={editDraft.rubric}
                    onChange={(e) =>
                      setEditDraft((prev) => (prev ? { ...prev, rubric: e.target.value } : prev))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditTarget(null);
                    setEditDraft(null);
                  }}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Question Bank Modal */}
      {showEditBank && selectedBank && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-lg font-bold text-slate-900">Edit Paket Bank Soal</h3>
            <p className="mt-1 text-xs text-slate-500">
              Perbarui nama paket, mata pelajaran, jenjang kelas, atau catatan singkat paket soal ini.
            </p>
            <form onSubmit={handleSaveEditBank} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Nama Paket Soal
                </label>
                <input
                  type="text"
                  value={editBankForm.title}
                  onChange={(e) => setEditBankForm((p) => ({ ...p, title: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mata Pelajaran</label>
                  <input
                    type="text"
                    value={editBankForm.subject}
                    onChange={(e) => setEditBankForm((p) => ({ ...p, subject: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Jenjang Kelas</label>
                  <select
                    value={editBankForm.gradeLevel}
                    onChange={(e) =>
                      setEditBankForm((p) => ({ ...p, gradeLevel: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {UNIVERSAL_GRADE_GROUPS.map((grp) => (
                      <optgroup key={grp.category} label={grp.category}>
                        {grp.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Catatan Singkat (Opsional)
                </label>
                <input
                  type="text"
                  value={editBankForm.description}
                  onChange={(e) =>
                    setEditBankForm((p) => ({ ...p, description: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditBank(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEditBank}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer disabled:opacity-50"
                >
                  {savingEditBank ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
