import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Archive,
  CheckCircle2,
  ClipboardList,
  FileCheck,
  Printer,
  QrCode,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/apiClient';
import {
  exportAdminBundlePdf,
  exportAttendancePdf,
  exportBatchMinutesPdf,
  exportBatchSummaryReportPdf,
  exportMinutesPdf,
  exportParticipantCardsPdf,
  type PdfPaperSize,
} from '../lib/exportReports';
import { DEFAULT_SCHOOL_BRANDING } from '../lib/brandingDefaults';
import type { Exam, ExamSession, RoomAllocationSlot, SchoolBranding, UserProfile } from '../types/cbt';

interface AdminDocumentsCenterProps {
  user: UserProfile;
  branding?: SchoolBranding;
  exams: Exam[];
  selectedExamId: string;
  onSelectExam: (id: string) => void;
  mode?: 'qr_cards' | 'admin_docs' | 'all';
}

export const AdminDocumentsCenter: React.FC<AdminDocumentsCenterProps> = ({
  user,
  branding = DEFAULT_SCHOOL_BRANDING,
  exams,
  selectedExamId,
  onSelectExam,
  mode = 'all',
}) => {
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [exporting, setExporting] = useState(false);
  const [savingRooms, setSavingRooms] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Filters & Per-Room Configuration (Defaults to student's uploaded Ruang Ujian, separate from Kelas)
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [showArchivedExams, setShowArchivedExams] = useState(false);
  const [allocationMode, setAllocationMode] = useState<'registered_room' | 'auto_capacity'>(
    'registered_room'
  );
  const [roomPrefix, setRoomPrefix] = useState('Ruang Ujian');
  const [roomCapacity, setRoomCapacity] = useState<number>(20);
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>('all');
  const [paperSize, setPaperSize] = useState<PdfPaperSize>('A4');
  const [proctorNotes, setProctorNotes] = useState('');
  const [customProctorName, setCustomProctorName] = useState(user.name);
  const [minutesArchives, setMinutesArchives] = useState<
    Array<{
      id: string;
      examId: string;
      examTitle: string;
      examSubject: string;
      roomName: string;
      docNumber: string;
      proctorName: string;
      proctorNotes: string;
      registeredCount: number;
      presentCount: number;
      absentCount: number;
      submittedCount: number;
      lockedCount: number;
      totalViolations: number;
      updatedAt: string;
    }>
  >([]);
  const [savingArchive, setSavingArchive] = useState(false);
  const [docTab, setDocTab] = useState<'qr_cards' | 'admin_docs'>(
    mode === 'admin_docs' ? 'admin_docs' : 'qr_cards'
  );

  useEffect(() => {
    if (mode === 'qr_cards' || mode === 'admin_docs') {
      setDocTab(mode);
    }
  }, [mode]);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedExamIds, setSelectedExamIds] = useState<string[]>([]);

  const availableExams = useMemo(() => {
    const base = showArchivedExams ? exams : exams.filter((e) => !e.archived);
    return base.filter((ex) => {
      const exDate = ex.scheduledAt ? ex.scheduledAt.slice(0, 10) : '';
      if (startDate && exDate < startDate) return false;
      if (endDate && exDate > endDate) return false;
      return true;
    });
  }, [exams, showArchivedExams, startDate, endDate]);

  useEffect(() => {
    setSelectedExamIds((prev) => {
      const validIds = new Set(availableExams.map((e) => e.id));
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      if (selectedExamId && validIds.has(selectedExamId)) return [selectedExamId];
      return availableExams.length > 0 ? [availableExams[0].id] : [];
    });
  }, [availableExams, selectedExamId]);

  const selectedExamsForBatch = useMemo(
    () => availableExams.filter((e) => selectedExamIds.includes(e.id)),
    [availableExams, selectedExamIds]
  );

  const selectedExam =
    selectedExamsForBatch[0] || availableExams.find((e) => e.id === selectedExamId) || availableExams[0] || exams[0];

  const loadData = async () => {
    try {
      setErrorMsg(null);
      const [stuRes, monRes, archRes] = await Promise.all([
        apiFetch<{ students: UserProfile[] }>('/api/users/students'),
        apiFetch<{ sessions: ExamSession[] }>('/api/sessions/monitor?examId=all'),
        apiFetch<{ archives: typeof minutesArchives }>('/api/admin/minutes-archive'),
      ]);
      setStudents(stuRes.students);
      setSessions(monRes.sessions);
      setMinutesArchives(archRes.archives || []);

      const qrs: Record<string, string> = {};
      for (const s of stuRes.students) {
        qrs[s.id] = await QRCode.toDataURL(s.qrCodeToken, { width: 112, margin: 1 });
      }
      setQrMap(qrs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data peserta dan QR Code. Pastikan koneksi server aktif.'
      );
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const availableClasses = useMemo(
    () => Array.from(new Set(students.map((s) => s.className).filter(Boolean))).sort(),
    [students]
  );

  const filteredStudents = useMemo(() => {
    const base = students.filter((s) => {
      if (gradeFilter !== 'all') {
        const prefix =
          gradeFilter === 'Kelas VII' ? 'VII' : gradeFilter === 'Kelas VIII' ? 'VIII' : 'IX';
        if (!(s.className || '').startsWith(prefix)) return false;
      }
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      return true;
    });
    return [...base].sort(
      (a, b) =>
        (a.room || '').localeCompare(b.room || '') ||
        a.className.localeCompare(b.className) ||
        a.name.localeCompare(b.name)
    );
  }, [students, gradeFilter, classFilter]);

  const safeCapacity = Math.max(1, Math.min(100, Number(roomCapacity) || 20));

  const allRoomSlots = useMemo<RoomAllocationSlot[]>(() => {
    if (filteredStudents.length === 0) return [];

    if (allocationMode === 'registered_room') {
      const byRoom = new Map<string, UserProfile[]>();
      for (const stu of filteredStudents) {
        const key = (stu.room || 'Lab Komputer 01').trim() || 'Lab Komputer 01';
        const list = byRoom.get(key) || [];
        list.push(stu);
        byRoom.set(key, list);
      }
      return Array.from(byRoom.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([roomName, list]) => ({
          roomName,
          capacity: Math.max(safeCapacity, list.length),
          students: list.map((s, idx) => ({
            ...s,
            seatNumber: idx + 1,
            assignedRoom: roomName,
          })),
        }));
    }

    // Auto partition students into rooms based on configured room capacity
    const cleanPrefix = roomPrefix.trim() || 'Ruang Ujian';
    const slots: RoomAllocationSlot[] = [];
    for (let i = 0; i < filteredStudents.length; i += safeCapacity) {
      const chunk = filteredStudents.slice(i, i + safeCapacity);
      const roomIndex = slots.length + 1;
      const roomName = `${cleanPrefix} ${String(roomIndex).padStart(2, '0')}`;
      slots.push({
        roomName,
        capacity: safeCapacity,
        students: chunk.map((s, idx) => ({
          ...s,
          seatNumber: idx + 1,
          assignedRoom: roomName,
        })),
      });
    }
    return slots;
  }, [filteredStudents, allocationMode, roomPrefix, safeCapacity]);

  // Reset selected room filter if the room no longer exists after capacity/grade change
  useEffect(() => {
    if (
      selectedRoomFilter !== 'all' &&
      !allRoomSlots.some((slot) => slot.roomName === selectedRoomFilter)
    ) {
      setSelectedRoomFilter('all');
    }
  }, [allRoomSlots, selectedRoomFilter]);

  const activeRoomSlots = useMemo(
    () =>
      selectedRoomFilter === 'all'
        ? allRoomSlots
        : allRoomSlots.filter((r) => r.roomName === selectedRoomFilter),
    [allRoomSlots, selectedRoomFilter]
  );

  const visibleAssignedStudents = useMemo(
    () => activeRoomSlots.flatMap((slot) => slot.students),
    [activeRoomSlots]
  );

  const handleApplyRoomsToDatabase = async () => {
    if (allRoomSlots.length === 0) return;
    setSavingRooms(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const assignments = allRoomSlots.flatMap((slot) =>
        slot.students.map((s) => ({ studentId: s.id, room: slot.roomName }))
      );
      const res = await apiFetch<{ updatedCount: number }>('/api/users/students/assign-rooms', {
        method: 'POST',
        body: JSON.stringify({ assignments }),
      });
      setStatusMsg(
        `Pembagian ${allRoomSlots.length} ruang (kapasitas ${safeCapacity} kursi/ruang) berhasil disimpan ke ${res.updatedCount} data siswa.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan pembagian ruang ke data siswa.'
      );
    } finally {
      setSavingRooms(false);
    }
  };

  const handlePrintCards = async () => {
    if (activeRoomSlots.length === 0) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const permanentCardHeaderExam: Exam = selectedExam || {
        id: 'permanent-qr-card',
        title: 'KARTU PESERTA CBT PERMANEN',
        subject: 'Semua Mata Pelajaran & Simulasi',
        gradeLevel: gradeFilter === 'all' ? 'Semua Jenjang' : gradeFilter,
        durationMinutes: 60,
        kkm: 75,
        token: '-',
        status: 'active',
        maxViolations: 3,
        shuffleQuestions: false,
        proctoringEnabled: false,
        scheduledAt: new Date().toISOString(),
        createdBy: user.id,
      };
      await exportParticipantCardsPdf(
        visibleAssignedStudents,
        permanentCardHeaderExam,
        activeRoomSlots,
        branding,
        paperSize
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat dokumen PDF Kartu QR.');
    } finally {
      setExporting(false);
    }
  };

  const applyDatePreset = (preset: 'today' | 'week' | 'all') => {
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
      return;
    }
    const now = new Date();
    const toLocalIso = (d: Date) => {
      const tz = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
      return tz.toISOString().slice(0, 10);
    };
    if (preset === 'today') {
      const t = toLocalIso(now);
      setStartDate(t);
      setEndDate(t);
      return;
    }
    // Monday to Saturday of current week
    const day = now.getDay(); // 0=Sun, 1=Mon
    const diffToMon = day === 0 ? -6 : 1 - day;
    const mon = new Date(now);
    mon.setDate(now.getDate() + diffToMon);
    const sat = new Date(mon);
    sat.setDate(mon.getDate() + 5);
    setStartDate(toLocalIso(mon));
    setEndDate(toLocalIso(sat));
  };

  const handleSaveMinutesArchive = async () => {
    if (!selectedExam) return;
    setSavingArchive(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const roomLabel = selectedRoomFilter === 'all' ? 'Semua Ruang' : selectedRoomFilter;
      const exSessions = sessions.filter((s) => s.examId === selectedExam.id);
      const sessionByStudent = new Map(exSessions.map((s) => [s.studentId, s]));
      const scopedStudents = visibleAssignedStudents;
      const scopedIds = new Set(scopedStudents.map((s) => s.id));
      const scopedSessions = exSessions.filter((s) => scopedIds.has(s.studentId));
      const absentStudents = scopedStudents
        .filter((s) => !sessionByStudent.has(s.id))
        .map((s) => ({
          name: s.name,
          username: s.nisnOrNip || s.username,
          className: s.className,
          room: s.assignedRoom,
        }));

      const res = await apiFetch<{ archive: (typeof minutesArchives)[0] }>(
        '/api/admin/minutes-archive',
        {
          method: 'POST',
          body: JSON.stringify({
            examId: selectedExam.id,
            roomName: roomLabel,
            proctorName: customProctorName.trim() || user.name,
            proctorNotes,
            registeredCount: scopedStudents.length,
            presentCount: scopedSessions.length,
            absentCount: absentStudents.length,
            submittedCount: scopedSessions.filter(
              (s) => s.status === 'submitted' || s.status === 'graded'
            ).length,
            lockedCount: scopedSessions.filter((s) => s.status === 'locked').length,
            totalViolations: scopedSessions.reduce((acc, s) => acc + s.violationsCount, 0),
            absentStudents,
          }),
        }
      );
      setStatusMsg(
        `Berita Acara (${res.archive.docNumber}) untuk ${selectedExam.subject} · ${roomLabel} berhasil diarsipkan.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan arsip Berita Acara.');
    } finally {
      setSavingArchive(false);
    }
  };

  const handleDeleteArchive = async (id: string) => {
    try {
      await apiFetch(`/api/admin/minutes-archive/${id}`, { method: 'DELETE' });
      setMinutesArchives((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus arsip Berita Acara.');
    }
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full">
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

      {/* Tab Switcher: Kartu QR Permanen vs Administrasi Multi-Mapel */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-[#0F294D]">
            {mode === 'qr_cards'
              ? 'Cetak Kartu QR Peserta Permanen'
              : mode === 'admin_docs'
                ? 'Berita Acara, Daftar Hadir & Laporan Ujian'
                : 'Kartu QR Permanen & Administrasi Ujian'}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {mode === 'qr_cards'
              ? 'Kartu QR berlaku permanen untuk seluruh ujian & simulasi siswa (cukup cetak sekali).'
              : mode === 'admin_docs'
                ? 'Kelola Berita Acara, Daftar Hadir, arsip pengawas, dan laporan rekapitulasi multi-mapel sesuai rentang tanggal.'
                : 'Kartu QR berlaku permanen untuk seluruh ujian siswa; Berita Acara & Laporan mendukung rentang tanggal (mis. Senin–Sabtu) dan banyak mata pelajaran sekaligus.'}
          </p>
        </div>
        {mode === 'all' && (
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
            <button
              type="button"
              onClick={() => setDocTab('qr_cards')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                docTab === 'qr_cards'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              Kartu QR Permanen
            </button>
            <button
              type="button"
              onClick={() => setDocTab('admin_docs')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                docTab === 'admin_docs'
                  ? 'bg-white text-[#0F294D] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileCheck className="h-3.5 w-3.5" />
              Administrasi Multi-Mapel
            </button>
          </div>
        )}
      </div>

      {/* Primary Exam & Export Controls */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-end gap-3 min-w-0 flex-1">
          <div className="min-w-0 w-full sm:w-auto">
            <label htmlFor="doc-grade" className="block text-xs font-semibold text-slate-500">
              Filter Jenjang
            </label>
            <select
              id="doc-grade"
              value={gradeFilter}
              onChange={(e) => {
                setGradeFilter(e.target.value);
                setClassFilter('all');
              }}
              className="mt-1 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#0F294D]"
            >
              <option value="all">Semua Jenjang</option>
              <option value="Kelas VII">Kelas VII</option>
              <option value="Kelas VIII">Kelas VIII</option>
              <option value="Kelas IX">Kelas IX</option>
            </select>
          </div>
          <div className="min-w-0 w-full sm:w-auto">
            <label htmlFor="doc-class" className="block text-xs font-semibold text-slate-500">
              Filter Kelas (Rombel)
            </label>
            <select
              id="doc-class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="mt-1 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#0F294D]"
            >
              <option value="all">Semua Kelas</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  Kelas {cls}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0 w-full sm:w-auto">
            <label htmlFor="doc-paper" className="block text-xs font-semibold text-slate-500">
              Ukuran Kertas Cetak
            </label>
            <select
              id="doc-paper"
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as PdfPaperSize)}
              className="mt-1 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#0F294D]"
            >
              <option value="A4">A4 (210 × 297 mm)</option>
              <option value="F4">F4 / Folio (215 × 330 mm)</option>
            </select>
          </div>

          {docTab === 'admin_docs' && (
            <>
              <div className="min-w-0 w-full sm:w-auto">
                <label className="block text-xs font-semibold text-slate-500">
                  Dari Tanggal (mis. Senin)
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-1 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-[#0F294D]"
                />
              </div>
              <div className="min-w-0 w-full sm:w-auto">
                <label className="block text-xs font-semibold text-slate-500">
                  Sampai Tanggal (mis. Sabtu)
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-1 w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-[#0F294D]"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer pb-2">
                <input
                  type="checkbox"
                  checked={showArchivedExams}
                  onChange={(e) => setShowArchivedExams(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1D4ED8]"
                />
                Tampilkan Arsip
              </label>
              <div className="flex items-center gap-1.5 pb-1">
                <button
                  type="button"
                  onClick={() => applyDatePreset('today')}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => applyDatePreset('week')}
                  className="rounded-md border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                >
                  Senin–Sabtu
                </button>
                <button
                  type="button"
                  onClick={() => applyDatePreset('all')}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 cursor-pointer"
                >
                  Semua
                </button>
              </div>
            </>
          )}
        </div>

        {docTab === 'admin_docs' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Nama Pengawas / Proktor Ruang (untuk Tanda Tangan Berita Acara)
              </label>
              <input
                type="text"
                value={customProctorName}
                onChange={(e) => setCustomProctorName(e.target.value)}
                placeholder="Nama pengawas ruang..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Catatan Khusus Pengawas Ruang (Opsional)
              </label>
              <input
                type="text"
                value={proctorNotes}
                onChange={(e) => setProctorNotes(e.target.value)}
                placeholder="Misal: Seluruh perangkat berjalan lancar, 1 siswa pindah ke komputer cadangan."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
              />
            </div>
          </div>
        )}

        {docTab === 'admin_docs' && (
          <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#0F294D]">
                Pilih Mata Pelajaran / Ujian ({selectedExamsForBatch.length} dari {availableExams.length} dipilih):
              </p>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedExamIds(availableExams.map((e) => e.id))}
                  className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedExamIds([])}
                  className="font-semibold text-slate-500 hover:underline cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>
            {availableExams.length === 0 ? (
              <p className="text-xs text-slate-500">
                Tidak ada jadwal ujian pada rentang tanggal ini.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                {availableExams.map((ex) => {
                  const checked = selectedExamIds.includes(ex.id);
  return (
                    <label
                      key={ex.id}
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                        checked
                          ? 'border-blue-300 bg-white text-[#0F294D]'
                          : 'border-slate-200 bg-white/60 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedExamIds((prev) =>
                            checked ? prev.filter((id) => id !== ex.id) : [...prev, ex.id]
                          );
                          onSelectExam(ex.id);
                        }}
                        className="mt-0.5 accent-[#1D4ED8]"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold truncate">{ex.subject} · {ex.gradeLevel}</span>
                        <span className="block text-[11px] text-slate-500 truncate">{ex.title}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {docTab === 'qr_cards' ? (
            <button
              type="button"
              disabled={exporting || activeRoomSlots.length === 0}
              onClick={() => void handlePrintCards()}
              style={{ backgroundColor: branding.accentColor }}
              className="inline-flex items-center justify-center gap-2 rounded-lg px-4 min-h-[40px] text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              Cetak Kartu QR Permanen ({visibleAssignedStudents.length} Siswa)
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={selectedExamsForBatch.length === 0 || activeRoomSlots.length === 0}
                onClick={() =>
                  void exportBatchMinutesPdf(
                    selectedExamsForBatch,
                    sessions,
                    customProctorName.trim() || user.name,
                    {
                      roomSlots: activeRoomSlots,
                      selectedRoomLabel:
                        selectedRoomFilter === 'all' ? 'Semua Ruang' : selectedRoomFilter,
                      proctorNotes,
                      branding,
                      paperSize,
                    }
                  )
                }
                style={{ backgroundColor: branding.accentColor }}
                className="inline-flex items-center justify-center gap-2 rounded-lg px-4 min-h-[40px] text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <FileCheck className="h-4 w-4" />
                Cetak Berita Acara ({selectedExamsForBatch.length} Mapel)
              </button>
              <button
                type="button"
                disabled={selectedExamsForBatch.length === 0 || activeRoomSlots.length === 0}
                onClick={() =>
                  void exportAdminBundlePdf(
                    selectedExamsForBatch,
                    visibleAssignedStudents,
                    sessions,
                    customProctorName.trim() || user.name,
                    {
                      roomSlots: activeRoomSlots,
                      selectedRoomLabel:
                        selectedRoomFilter === 'all' ? 'Semua Ruang' : selectedRoomFilter,
                      proctorNotes,
                      branding,
                      paperSize,
                    }
                  )
                }
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F294D] px-3.5 min-h-[40px] text-xs font-semibold text-white hover:bg-[#173a6b] whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                Bundel 1-Klik (BA + Hadir)
              </button>
              <button
                type="button"
                disabled={!selectedExam || savingArchive}
                onClick={() => void handleSaveMinutesArchive()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 min-h-[40px] text-xs font-semibold text-[#15803D] hover:bg-emerald-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {savingArchive ? 'Mengarsipkan...' : 'Simpan Arsip BA'}
              </button>
              <button
                type="button"
                disabled={selectedExamsForBatch.length === 0}
                onClick={() =>
                  exportBatchSummaryReportPdf(
                    selectedExamsForBatch,
                    sessions,
                    visibleAssignedStudents.length,
                    {
                      dateRangeLabel:
                        startDate || endDate
                          ? `${startDate || 'Awal'} s/d ${endDate || 'Akhir'}`
                          : 'Semua Jadwal',
                      branding,
                      proctorName: user.name,
                      paperSize,
                    }
                  )
                }
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 min-h-[40px] text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                Laporan Rekap ({selectedExamsForBatch.length} Mapel)
              </button>
              <button
                type="button"
                disabled={!selectedExam || activeRoomSlots.length === 0}
                onClick={() =>
                  selectedExam &&
                  exportAttendancePdf(
                    visibleAssignedStudents,
                    selectedExam,
                    sessions,
                    activeRoomSlots,
                    branding,
                    paperSize
                  )
                }
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 min-h-[40px] text-xs font-semibold text-[#0F294D] hover:bg-slate-50 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <ClipboardList className="h-4 w-4" />
                Daftar Hadir ({selectedExam?.subject || '-'})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Per-Room Allocation & Berita Acara Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <SlidersHorizontal className="h-4 w-4 text-[#1D4ED8] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pengaturan Ruang Ujian (Terpisah dari Kelas) & Berita Acara
              </h2>
              <p className="text-xs text-slate-500">
                Secara bawaan cetak Kartu QR, Daftar Hadir, dan Berita Acara mengikuti <strong>Ruang Ujian masing-masing siswa</strong> dari hasil upload Excel (bisa gabungan beberapa kelas dalam satu ruang), atau pilih bagi ulang otomatis sesuai kapasitas.
              </p>
            </div>
          </div>
          {user.role === 'admin' && allocationMode === 'auto_capacity' && allRoomSlots.length > 0 && (
            <button
              type="button"
              disabled={savingRooms}
              onClick={() => void handleApplyRoomsToDatabase()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-[#EFF6FF] px-3.5 min-h-[38px] text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {savingRooms ? 'Menyimpan...' : 'Simpan Ruang ke Data Siswa'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Sumber Ruang Ujian
            </label>
            <select
              value={allocationMode}
              onChange={(e) =>
                setAllocationMode(e.target.value as 'registered_room' | 'auto_capacity')
              }
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="registered_room">Ruang Ujian Siswa (Hasil Upload)</option>
              <option value="auto_capacity">Bagi Ulang Otomatis per Kapasitas</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Nama Awalan Ruang
            </label>
            <input
              type="text"
              value={roomPrefix}
              disabled={allocationMode === 'registered_room'}
              onChange={(e) => setRoomPrefix(e.target.value)}
              placeholder="Contoh: Ruang Ujian / Lab"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 disabled:bg-slate-50 disabled:text-slate-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Kapasitas Maksimal / Ruang
            </label>
            <div className="mt-1 flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={100}
                value={roomCapacity}
                onChange={(e) => setRoomCapacity(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-xs font-bold text-[#0F294D] tabular-nums"
              />
              <div className="flex items-center gap-1">
                {[15, 20, 30].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setRoomCapacity(cap)}
                    className={`rounded-md border px-2 py-1.5 font-mono text-[11px] font-semibold cursor-pointer ${
                      safeCapacity === cap
                        ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cap}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Pilih Ruang yang Dicetak
            </label>
            <select
              value={selectedRoomFilter}
              onChange={(e) => setSelectedRoomFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F294D]"
            >
              <option value="all">
                Semua Ruang ({allRoomSlots.length} ruang · {filteredStudents.length} siswa)
              </option>
              {allRoomSlots.map((slot) => (
                <option key={slot.roomName} value={slot.roomName}>
                  {slot.roomName} ({slot.students.length}/{slot.capacity} siswa)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Optional Berita Acara Proctor Notes */}
        <div>
          <label className="block text-xs font-semibold text-slate-700">
            Catatan Tambahan Pengawas untuk Berita Acara (Opsional)
          </label>
          <input
            type="text"
            value={proctorNotes}
            onChange={(e) => setProctorNotes(e.target.value)}
            placeholder="Contoh: Seluruh perangkat ruang dalam kondisi stabil, pelaksanaan berjalan tertib."
            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800"
          />
        </div>

        {/* Interactive Room Selector Strip */}
        {allRoomSlots.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setSelectedRoomFilter('all')}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                selectedRoomFilter === 'all'
                  ? 'border-[#0F294D] bg-[#0F294D] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Semua Ruang ({allRoomSlots.length})
            </button>
            {allRoomSlots.map((slot) => {
              const active = selectedRoomFilter === slot.roomName;
  return (
                <button
                  key={slot.roomName}
                  type="button"
                  onClick={() => setSelectedRoomFilter(slot.roomName)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    active
                      ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {slot.roomName}{' '}
                  <span className="font-mono tabular-nums opacity-85">
                    ({slot.students.length}/{slot.capacity})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Preview Grouped Per Room */}
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Pratinjau Kartu Peserta per Ruang ({visibleAssignedStudents.length} Siswa ·{' '}
              {activeRoomSlots.length} Ruang)
            </h2>
            <p className="text-xs text-slate-500">
              Format PDF siap cetak pada ukuran kertas <strong>{paperSize}</strong> ({paperSize === 'F4' ? '10 kartu/halaman' : '8 kartu/halaman'}).
            </p>
          </div>
        </div>

        {activeRoomSlots.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Belum ada peserta pada filter jenjang yang dipilih.
          </div>
        ) : (
          activeRoomSlots.map((slot) => {
            const roomClasses = Array.from(new Set(slot.students.map((s) => s.className))).join(', ');
  return (
              <div key={slot.roomName} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F294D]">
                    <span>{slot.roomName}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums">
                      {slot.students.length} peserta
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      Kelas tercakup: <strong className="text-slate-700">{roomClasses}</strong>
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Kursi #01 s.d. #{String(slot.students.length).padStart(2, '0')}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {slot.students.map((stu) => (
                    <div
                      key={stu.id}
                      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                    >
                      <div
                        className="px-4 py-2.5 text-white flex items-center justify-between gap-2"
                        style={{ backgroundColor: branding.primaryColor }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {branding.schoolLogoUrl && (
                            <img
                              src={branding.schoolLogoUrl}
                              alt={`Logo ${branding.schoolName}`}
                              referrerPolicy="no-referrer"
                              className="h-6 w-6 rounded bg-white p-0.5 object-contain shrink-0"
                            />
                          )}
                          <div className="min-w-0 leading-tight">
                            <span className="block text-[11px] font-bold tracking-wide truncate">
                              {branding.cardHeaderTitle || 'KARTU PESERTA UJIAN CBT'}
                            </span>
                            <span className="block text-[10px] text-white/80 truncate">
                              {branding.schoolName}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-blue-100 tabular-nums shrink-0">
                          {stu.className} · #{String(stu.seatNumber).padStart(2, '0')}
                        </span>
                      </div>
                      <div className="p-4 flex items-center justify-between gap-3">
                        <div className="space-y-1 text-xs min-w-0">
                          <p className="font-bold text-sm text-slate-900 truncate">{stu.name}</p>
                          <p className="text-slate-600 font-mono tabular-nums">
                            User & Sandi: {stu.nisnOrNip || stu.username} · Kelas: {stu.className}
                          </p>
                          <p className="text-slate-600">
                            Ruang Ujian:{' '}
                            <strong className="text-slate-900">{stu.assignedRoom}</strong>
                          </p>
                          <p className="text-slate-600">
                            Kode QR:{' '}
                            <strong className="font-mono text-[#0F294D]">{stu.qrCodeToken}</strong>
                          </p>
                          {selectedExam && (
                            <p className="text-slate-500 truncate">
                              {selectedExam.subject} ·{' '}
                              {selectedExam.requireToken === false
                                ? 'Masuk Langsung (Tanpa Token)'
                                : `Token: ${selectedExam.token}`}
                            </p>
                          )}
                        </div>
                        {qrMap[stu.id] && (
                          <img
                            src={qrMap[stu.id]}
                            alt={`QR Login ${stu.name}`}
                            className="h-20 w-20 rounded border border-slate-200 p-1 shrink-0"
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
      {/* Arsip Berita Acara Tersimpan */}
      {docTab === 'admin_docs' && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="font-display text-sm font-bold text-[#0F294D]">
                Arsip Berita Acara Tersimpan ({minutesArchives.length})
              </h2>
            </div>
          </div>
          {minutesArchives.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Belum ada Berita Acara tersimpan. Klik &ldquo;Simpan Arsip BA&rdquo; di atas untuk menyimpan catatan pengawas & nomor dokumen resmi.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px]">
                  <tr>
                    <th className="px-3 py-2">No. Dokumen</th>
                    <th className="px-3 py-2">Mapel & Ujian</th>
                    <th className="px-3 py-2">Ruang</th>
                    <th className="px-3 py-2">Pengawas</th>
                    <th className="px-3 py-2 text-right">Hadir / Absen</th>
                    <th className="px-3 py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {minutesArchives.map((arch) => {
                    const matchedExam = exams.find((e) => e.id === arch.examId);
                    return (
                      <tr key={arch.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-bold text-[#0F294D]">
                          {arch.docNumber}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900">{arch.examSubject}</p>
                          <p className="text-[11px] text-slate-500 truncate max-w-xs">
                            {arch.examTitle}
                          </p>
                        </td>
                        <td className="px-3 py-2">{arch.roomName}</td>
                        <td className="px-3 py-2">{arch.proctorName}</td>
                        <td className="px-3 py-2 text-right font-mono">
                          <span className="text-[#15803D] font-semibold">{arch.presentCount}</span> /{' '}
                          <span className="text-[#B91C1C] font-semibold">{arch.absentCount}</span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {matchedExam && (
                              <button
                                type="button"
                                onClick={() =>
                                  void exportMinutesPdf(matchedExam, sessions, arch.proctorName, {
                                    roomSlots: activeRoomSlots,
                                    selectedRoomLabel: arch.roomName,
                                    proctorNotes: arch.proctorNotes,
                                    branding,
                                    docNumber: arch.docNumber,
                                    paperSize,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
                              >
                                <Printer className="h-3 w-3" />
                                Cetak Ulang
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteArchive(arch.id)}
                              className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              title="Hapus arsip"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
