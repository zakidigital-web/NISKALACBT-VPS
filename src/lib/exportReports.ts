import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type {
  AuditLogRecord,
  Exam,
  ExamAnalyticsSummary,
  ExamSession,
  LegerReportData,
  Question,
  QuestionType,
  RoomAllocationSlot,
  SchoolBranding,
  UserProfile,
} from '../types/cbt';
import { DEFAULT_SCHOOL_BRANDING, hexToRgbTuple } from './brandingDefaults';
import { normalizeQuestionModelCode } from './wordQuestionCodec';

function tryAddBrandLogo(
  doc: jsPDF,
  logoUrl: string | undefined,
  x: number,
  y: number,
  size: number
): boolean {
  if (!logoUrl || !logoUrl.startsWith('data:image/')) return false;
  try {
    const fmt = logoUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
    doc.addImage(logoUrl, fmt, x, y, size, size);
    return true;
  } catch {
    return false;
  }
}

export function exportAnalyticsToExcel(analytics: ExamAnalyticsSummary): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Rekap Nilai & Ketuntasan KKM
  const gradeRows = analytics.submissions.map((s, idx) => ({
    No: idx + 1,
    NISN: s.studentNisn || '-',
    'Nama Siswa': s.studentName || '-',
    Kelas: s.studentClass || '-',
    'Skor Objektif': s.objectiveScore,
    'Skor Esai': s.essayScore,
    'Nilai Akhir (0-100)': s.percentage,
    KKM: analytics.exam.kkm,
    'Status Ketuntasan': s.passedKkm ? 'TUNTAS' : 'REMEDIAL',
    'Verifikasi E2EE': s.e2eeVerified ? 'Terverifikasi SHA-256' : 'Belum',
    'Sumber Sinkron': s.syncedFromOffline ? 'Offline Auto-Sync' : 'Online Langsung',
    'Waktu Kumpul': new Date(s.submittedAt).toLocaleString('id-ID'),
  }));
  const wsGrades = XLSX.utils.json_to_sheet(
    gradeRows.length > 0 ? gradeRows : [{ Keterangan: 'Belum ada peserta yang mengumpulkan ujian.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsGrades, 'Rekap Nilai KKM');

  // Sheet 2: Analisis Butir Soal
  const itemRows = analytics.itemAnalysis.map((item) => ({
    'No Soal': item.orderIndex,
    Tipe: item.type,
    Topik: item.topic,
    'Cuplikan Soal': item.promptPreview,
    'Jumlah Penjawab': item.attempts,
    'Persentase Benar (%)': item.correctRate,
    'Indeks Kesukaran (P)': item.difficultyIndex,
    'Kategori Kesukaran': item.difficultyLabel,
    'Daya Pembeda (D)': item.discriminationIndex,
    'Kualitas Butir': item.qualityLabel,
  }));
  const wsItems = XLSX.utils.json_to_sheet(
    itemRows.length > 0 ? itemRows : [{ Keterangan: 'Belum ada data butir soal.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsItems, 'Analisis Butir Soal');

  // Sheet 3: Ringkasan per Kelas
  const classRows = analytics.classBreakdown.map((c) => ({
    Kelas: c.className,
    'Jumlah Peserta': c.count,
    'Rata-Rata Nilai': c.average,
    'Ketuntasan KKM (%)': c.passRate,
  }));
  const wsClass = XLSX.utils.json_to_sheet(
    classRows.length > 0 ? classRows : [{ Keterangan: 'Belum ada ringkasan kelas.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsClass, 'Ringkasan Kelas');

  // Sheet 4: Status Pengerjaan (Mengerjakan & Tidak Mengerjakan)
  const participationRows = (analytics.participantStatuses || []).map((p, idx) => ({
    No: idx + 1,
    NISN: p.studentNisn || '-',
    'Nama Siswa': p.studentName || '-',
    Kelas: p.studentClass || '-',
    Ruang: p.studentRoom || '-',
    'Status Pengerjaan':
      p.status === 'submitted'
        ? 'SUDAH MENGERJAKAN'
        : p.status === 'in_progress'
          ? 'SEDANG MENGERJAKAN'
          : 'TIDAK MENGERJAKAN',
    'Nilai Akhir': p.finalScore !== null ? p.finalScore : '-',
    'Waktu Kumpul': p.submittedAt ? new Date(p.submittedAt).toLocaleString('id-ID') : '-',
  }));
  const wsParticipation = XLSX.utils.json_to_sheet(
    participationRows.length > 0
      ? participationRows
      : [{ Keterangan: 'Belum ada data peserta terdaftar.' }]
  );
  XLSX.utils.book_append_sheet(wb, wsParticipation, 'Kehadiran & Pengerjaan');

  const safeTitle = analytics.exam.subject.replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Laporan_CBT_${safeTitle}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportAnalyticsToPdf(
  analytics: ExamAnalyticsSummary,
  brandingInput?: SchoolBranding
): void {
  const brand = brandingInput || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const accentRgb = hexToRgbTuple(brand.accentColor, [29, 78, 216]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(0, 0, 210, 30, 'F');
  const hasLogo = tryAddBrandLogo(doc, brand.schoolLogoUrl, 12, 5, 18);
  const titleX = hasLogo ? 34 : 14;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${brand.schoolName.toUpperCase()} — LAPORAN HASIL UJIAN`, titleX, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `${analytics.exam.title}  |  ${analytics.exam.subject} (${analytics.exam.gradeLevel})  |  KKM: ${analytics.exam.kkm}`,
    titleX,
    19
  );
  doc.setFontSize(8);
  doc.text(
    `${brand.appName}${brand.schoolAddress ? `  ·  ${brand.schoolAddress}` : ''}  ·  TA ${brand.academicYear}`,
    titleX,
    25
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  const notDoneCount = analytics.notSubmittedCount ?? Math.max(0, (analytics.participantStatuses?.length || 0) - analytics.submittedCount);
  doc.text(
    `Mengerjakan: ${analytics.submittedCount}   |   Tidak/Belum Mengerjakan: ${notDoneCount}   |   Rata-rata: ${analytics.averageScore}   |   Ketuntasan KKM: ${analytics.kkmPassRate}%`,
    14,
    38
  );

  autoTable(doc, {
    startY: 44,
    head: [['No', 'NISN', 'Nama Peserta', 'Kelas', 'Objektif', 'Esai', 'Nilai Akhir', 'Status KKM']],
    body: analytics.submissions.map((s, idx) => [
      idx + 1,
      s.studentNisn || '-',
      s.studentName || '-',
      s.studentClass || '-',
      s.objectiveScore,
      s.essayScore,
      s.percentage,
      s.passedKkm ? 'TUNTAS' : 'REMEDIAL',
    ]),
    headStyles: { fillColor: primaryRgb, textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const nextY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Analisis Butir Soal', 14, nextY);

  autoTable(doc, {
    startY: nextY + 4,
    head: [['No', 'Topik', 'Tipe', 'Benar (%)', 'Indeks P', 'Kesukaran', 'Daya Pembeda', 'Status']],
    body: analytics.itemAnalysis.map((item) => [
      item.orderIndex,
      item.topic,
      item.type,
      `${item.correctRate}%`,
      item.difficultyIndex,
      item.difficultyLabel,
      item.discriminationIndex,
      item.qualityLabel,
    ]),
    headStyles: { fillColor: accentRgb, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  const notSubmittedList = (analytics.participantStatuses || []).filter(
    (p) => p.status !== 'submitted'
  );
  const afterItemsY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 180) + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Peserta Tidak / Belum Mengerjakan (${notSubmittedList.length})`, 14, afterItemsY);

  autoTable(doc, {
    startY: afterItemsY + 4,
    head: [['No', 'NISN', 'Nama Peserta', 'Kelas', 'Ruang', 'Status']],
    body:
      notSubmittedList.length > 0
        ? notSubmittedList.map((p, idx) => [
            idx + 1,
            p.studentNisn || '-',
            p.studentName || '-',
            p.studentClass || '-',
            p.studentRoom || '-',
            p.status === 'in_progress' ? 'Sedang Mengerjakan' : 'Tidak Mengerjakan',
          ])
        : [['-', '-', 'Seluruh peserta terdaftar telah mengumpulkan ujian.', '-', '-', '-']],
    headStyles: { fillColor: [185, 28, 28], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  const safeTitle = analytics.exam.subject.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Laporan_Analitik_${safeTitle}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export type PdfPaperSize = 'A4' | 'F4';

function createPdfDoc(
  orientation: 'portrait' | 'landscape',
  paperSize: PdfPaperSize = 'A4'
): jsPDF {
  return new jsPDF({
    orientation,
    unit: 'mm',
    format: paperSize === 'F4' ? [215, 330] : 'a4',
  });
}

export async function exportParticipantCardsPdf(
  students: UserProfile[],
  exam: Exam,
  roomSlots?: RoomAllocationSlot[],
  brandingInput?: SchoolBranding,
  paperSize: PdfPaperSize = 'A4'
): Promise<void> {
  const brand = brandingInput || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const doc = createPdfDoc('portrait', paperSize);
  const cardW = paperSize === 'F4' ? 90 : 88;
  const cardH = 57;
  const startX = 14;
  const gapX = paperSize === 'F4' ? 7 : 6;
  const gapY = 5.5;
  const cardsPerPage = paperSize === 'F4' ? 10 : 8;

  const groups: RoomAllocationSlot[] =
    roomSlots && roomSlots.length > 0
      ? roomSlots
      : [
          {
            roomName: exam.roomAssignment || 'Semua Ruang',
            capacity: Math.max(students.length, 20),
            students: students.map((s, idx) => ({
              ...s,
              seatNumber: idx + 1,
              assignedRoom: s.room || 'Ruang Ujian 01',
            })),
          },
        ];

  let isFirstPage = true;
  const requiresToken = exam.requireToken !== false;

  for (const roomGroup of groups) {
    if (roomGroup.students.length === 0) continue;
    const classesInRoom = Array.from(new Set(roomGroup.students.map((s) => s.className))).join(', ');

    for (let i = 0; i < roomGroup.students.length; i++) {
      const posOnPage = i % cardsPerPage;
      if (posOnPage === 0) {
        if (!isFirstPage) doc.addPage();
        isFirstPage = false;

        // Room banner at top of each page
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(14, 7, 182, 9.5, 1.5, 1.5, 'FD');
        doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.text(
          `${brand.schoolName}  ·  ${roomGroup.roomName} (${roomGroup.students.length} Peserta · Kelas: ${classesInRoom})`,
          17,
          12.8
        );
      }

      const col = posOnPage % 2;
      const row = Math.floor(posOnPage / 2);
      const x = startX + col * (cardW + gapX);
      const y = 19.5 + row * (cardH + gapY);

      const stu = roomGroup.students[i];
      const qrDataUrl = await QRCode.toDataURL(stu.qrCodeToken, { width: 120, margin: 1 });

      // Card frame
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

      // Branded Header band
      doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.rect(x, y, cardW, 12, 'F');
      const hasCardLogo = tryAddBrandLogo(doc, brand.schoolLogoUrl, x + 2.5, y + 1.8, 8.2);
      const headerTextX = hasCardLogo ? x + 12.2 : x + 3;
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.text((brand.cardHeaderTitle || 'KARTU PESERTA UJIAN CBT').slice(0, 34), headerTextX, y + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.text(`${brand.schoolName.slice(0, 32)} · TA ${brand.academicYear}`, headerTextX, y + 9.4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(`#${String(stu.seatNumber).padStart(2, '0')}`, x + cardW - 9, y + 6.8);

      // Student details
      doc.setTextColor(15, 23, 42);
      doc.setFontSize(8.4);
      doc.setFont('helvetica', 'bold');
      doc.text(stu.name.slice(0, 26), x + 3, y + 17.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(`User / NISN  : ${stu.nisnOrNip || stu.username}`, x + 3, y + 22.8);
      doc.text(`Kelas        : ${stu.className}`, x + 3, y + 27.4);
      doc.setFont('helvetica', 'bold');
      doc.text(
        `Ruang Ujian  : ${stu.assignedRoom} (Kursi ${String(stu.seatNumber).padStart(2, '0')})`,
        x + 3,
        y + 32.1
      );
      doc.setFont('helvetica', 'normal');
      doc.text(`Mapel        : ${exam.subject.slice(0, 22)}`, x + 3, y + 36.8);
      doc.text(`Kode QR      : ${stu.qrCodeToken}`, x + 3, y + 41.8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        requiresToken
          ? `Akses: Akun + Token (${exam.token})`
          : 'Akses: Masuk Langsung via Akun & Jadwal',
        x + 3,
        y + 47.2
      );
      doc.text(`Sandi Awal   : ${stu.nisnOrNip || stu.username} (NISN)`, x + 3, y + 52.2);

      // QR Image
      doc.addImage(qrDataUrl, 'PNG', x + cardW - 26, y + 15.5, 22, 22);
      doc.setFontSize(6.2);
      doc.text('Scan / Input QR', x + cardW - 24.5, y + 41);
    }
  }

  doc.save(`Kartu_Peserta_Per_Ruang_${exam.subject.replace(/\s+/g, '_')}.pdf`);
}

function renderAttendanceOnDoc(
  doc: jsPDF,
  students: UserProfile[],
  exam: Exam,
  sessions: ExamSession[],
  roomSlots?: RoomAllocationSlot[],
  brandingInput?: SchoolBranding,
  startWithNewPage = false
): void {
  const brand = brandingInput || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const sessionByStudent = new Map(
    sessions.filter((s) => s.examId === exam.id).map((s) => [s.studentId, s])
  );

  const groups: RoomAllocationSlot[] =
    roomSlots && roomSlots.length > 0
      ? roomSlots
      : [
          {
            roomName: exam.roomAssignment || 'Semua Ruang',
            capacity: Math.max(students.length, 20),
            students: students.map((s, idx) => ({
              ...s,
              seatNumber: idx + 1,
              assignedRoom: s.room || 'Ruang Ujian 01',
            })),
          },
        ];

  const requiresToken = exam.requireToken !== false;
  let first = !startWithNewPage;

  for (const roomGroup of groups) {
    if (roomGroup.students.length === 0) continue;
    if (!first) doc.addPage();
    first = false;

    const classesInRoom = Array.from(new Set(roomGroup.students.map((s) => s.className))).join(', ');
    const hasLogo = tryAddBrandLogo(doc, brand.schoolLogoUrl, 14, 10, 14);
    const leftX = hasLogo ? 31 : 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text(`${brand.schoolName.toUpperCase()} — DAFTAR HADIR PESERTA CBT`, leftX, 15);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.8);
    doc.text(
      `Ujian: ${exam.title}  |  Mapel: ${exam.subject} (${exam.gradeLevel})  |  TA ${brand.academicYear}`,
      leftX,
      21
    );
    doc.text(
      `Ruang Ujian: ${roomGroup.roomName}  |  Kelas di Ruang: ${classesInRoom}  |  Peserta: ${roomGroup.students.length}  |  ${
        requiresToken ? `Token: ${exam.token}` : 'Token: Opsional'
      }`,
      14,
      29
    );

    autoTable(doc, {
      startY: 34,
      head: [['Kursi', 'NISN', 'Nama Peserta', 'Kelas', 'Ruang Ujian', 'Status Kehadiran', 'Tanda Tangan']],
      body: roomGroup.students.map((stu) => {
        const ses = sessionByStudent.get(stu.id);
        const statusText = !ses
          ? 'Belum Login'
          : ses.status === 'graded' || ses.status === 'submitted'
            ? 'Hadir — Selesai'
            : ses.status === 'locked'
              ? 'Hadir — Terkunci'
              : 'Hadir — Mengerjakan';
        return [
          String(stu.seatNumber).padStart(2, '0'),
          stu.nisnOrNip,
          stu.name,
          stu.className,
          stu.assignedRoom,
          statusText,
          '',
        ];
      }),
      headStyles: { fillColor: primaryRgb, textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, minCellHeight: 9 },
    });

    const finalY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 180) + 16;
    doc.setFontSize(9);
    doc.text(`Pengawas ${roomGroup.roomName},`, 140, finalY);
    doc.text('______________________________', 136, finalY + 20);
  }
}

export function exportAttendancePdf(
  students: UserProfile[],
  exam: Exam,
  sessions: ExamSession[],
  roomSlots?: RoomAllocationSlot[],
  brandingInput?: SchoolBranding,
  paperSize: PdfPaperSize = 'A4'
): void {
  const doc = createPdfDoc('portrait', paperSize);
  renderAttendanceOnDoc(doc, students, exam, sessions, roomSlots, brandingInput, false);
  doc.save(`Daftar_Hadir_Per_Ruang_${exam.subject.replace(/\s+/g, '_')}.pdf`);
}

function renderMinutesOnDoc(
  doc: jsPDF,
  exam: Exam,
  sessions: ExamSession[],
  proctorName: string,
  options?: {
    roomSlots?: RoomAllocationSlot[];
    selectedRoomLabel?: string;
    proctorNotes?: string;
    branding?: SchoolBranding;
    docNumber?: string;
    qrVerifyDataUrl?: string;
  }
): void {
  const brand = options?.branding || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const examSessions = sessions.filter((s) => s.examId === exam.id);
  const sessionByStudent = new Map(examSessions.map((s) => [s.studentId, s]));
  const roomSlots = options?.roomSlots?.filter((r) => r.students.length > 0) || [];

  const totalRegistered =
    roomSlots.length > 0
      ? roomSlots.reduce((acc, r) => acc + r.students.length, 0)
      : examSessions.length;
  const totalCapacity =
    roomSlots.length > 0 ? roomSlots.reduce((acc, r) => acc + r.capacity, 0) : totalRegistered;

  const scopedStudentIds =
    roomSlots.length > 0
      ? new Set(roomSlots.flatMap((r) => r.students.map((s) => s.id)))
      : null;
  const scopedSessions = scopedStudentIds
    ? examSessions.filter((s) => scopedStudentIds.has(s.studentId))
    : examSessions;

  const absentStudents = roomSlots
    .flatMap((slot) =>
      slot.students
        .filter((st) => !sessionByStudent.has(st.id))
        .map((st) => ({
          name: st.name,
          nisn: st.nisnOrNip || st.username,
          className: st.className,
          room: slot.roomName,
        }))
    )
    .slice(0, 40);

  const presentCount = scopedSessions.length;
  const absentCount = Math.max(0, totalRegistered - presentCount);
  const completed = scopedSessions.filter(
    (s) => s.status === 'submitted' || s.status === 'graded'
  ).length;
  const locked = scopedSessions.filter((s) => s.status === 'locked').length;
  const totalViolations = scopedSessions.reduce((acc, s) => acc + s.violationsCount, 0);

  const proctoringModeText = !exam.proctoringEnabled
    ? 'Tanpa Kamera (Anti-Cheat Browser Saja)'
    : exam.aiProctoringEnabled === false
      ? 'Kamera Pengawas Manual (Non-AI)'
      : 'Kamera + AI Proctoring Aktif';
  const tokenPolicyText =
    exam.requireToken === false
      ? 'Opsional (Siswa masuk langsung sesuai jadwal & akun masing-masing)'
      : `Wajib Token (${exam.token})`;
  const roomHeaderText =
    roomSlots.length === 1
      ? `${roomSlots[0].roomName} (${roomSlots[0].students.length} peserta)`
      : roomSlots.length > 1
        ? `${roomSlots.length} Ruang (${roomSlots.map((r) => r.roomName).join(', ')}) · Total Kapasitas ${totalCapacity} kursi`
        : options?.selectedRoomLabel || exam.roomAssignment || 'Ruang Ujian';

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(0, 0, 210, 28, 'F');
  const hasLogo = tryAddBrandLogo(doc, brand.schoolLogoUrl, 12, 4.5, 18);
  const titleX = hasLogo ? 34 : 14;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('BERITA ACARA PELAKSANAAN UJIAN CBT', titleX, 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(
    `${brand.schoolName}${brand.npsn ? ` (NPSN: ${brand.npsn})` : ''}  ·  Tahun Ajaran ${brand.academicYear}`,
    titleX,
    18
  );
  if (brand.schoolAddress) {
    doc.setFontSize(7.8);
    doc.text(brand.schoolAddress.slice(0, 92), titleX, 23.5);
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const todayStr = new Date().toLocaleDateString('id-ID', { dateStyle: 'full' });
  doc.text(
    `Pada hari ini, ${todayStr}, telah diselenggarakan ujian berbasis komputer pada sistem ${brand.appName} (${brand.schoolName}) dengan rincian pelaksanaan sebagai berikut:`,
    14,
    36,
    { maxWidth: 182 }
  );

  autoTable(doc, {
    startY: 47,
    body: [
      ['Nama Ujian', exam.title],
      ['Nomor Dokumen', options?.docNumber || `BA/CBT/${new Date().getFullYear()}/AUTO`],
      ['Mata Pelajaran / Jenjang', `${exam.subject} — ${exam.gradeLevel}`],
      ['Ruang Ujian & Kapasitas', roomHeaderText],
      ['Durasi & KKM', `${exam.durationMinutes} Menit  |  KKM: ${exam.kkm}`],
      ['Mode Pengawasan', proctoringModeText],
      ['Kebijakan Token Masuk', tokenPolicyText],
      ['Peserta Terdaftar / Hadir / Tidak Hadir', `${totalRegistered} terdaftar  |  ${presentCount} hadir  |  ${absentCount} belum hadir`],
      ['Peserta Selesai / Terkunci', `${completed} selesai mengumpulkan  |  ${locked} terkunci`],
      ['Total Insiden Tercatat', `${totalViolations} kejadian`],
      ['Keamanan Transmisi Data', 'End-to-End Encrypted (RSA-OAEP-256 + AES-256-GCM)'],
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.5 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 68, fillColor: [241, 245, 249] } },
  });

  let cursorY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 135) + 8;

  if (roomSlots.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Rincian Peserta & Kehadiran per Ruang Ujian', 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [['Nama Ruang', 'Kelas Tercakup', 'Terdaftar', 'Hadir', 'Belum Hadir', 'Selesai', 'Terkunci']],
      body: roomSlots.map((slot) => {
        const slotSessions = slot.students
          .map((st) => sessionByStudent.get(st.id))
          .filter((s): s is ExamSession => Boolean(s));
        const slotDone = slotSessions.filter(
          (s) => s.status === 'submitted' || s.status === 'graded'
        ).length;
        const slotLocked = slotSessions.filter((s) => s.status === 'locked').length;
        const classesList = Array.from(new Set(slot.students.map((s) => s.className))).join(', ');
        return [
          slot.roomName,
          classesList,
          `${slot.students.length} siswa`,
          `${slotSessions.length}`,
          `${Math.max(0, slot.students.length - slotSessions.length)}`,
          `${slotDone}`,
          `${slotLocked}`,
        ];
      }),
      headStyles: { fillColor: primaryRgb, textColor: 255, fontSize: 8.2 },
      bodyStyles: { fontSize: 8.2 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 35) + 10;
  }

  if (absentStudents.length > 0) {
    if (cursorY > 220) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`Lampiran Otomatis: Daftar Siswa Tidak Hadir (${absentStudents.length} siswa)`, 14, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      head: [['No', 'NISN', 'Nama Siswa', 'Kelas', 'Ruang']],
      body: absentStudents.map((st, idx) => [
        String(idx + 1),
        st.nisn,
        st.name,
        st.className,
        st.room,
      ]),
      headStyles: { fillColor: [185, 28, 28], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      alternateRowStyles: { fillColor: [254, 242, 242] },
    });
    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 25) + 8;
  }

  if (options?.proctorNotes?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Catatan Khusus Pengawas Ruang:', 14, cursorY);
    doc.setFont('helvetica', 'normal');
    doc.text(options.proctorNotes.trim(), 14, cursorY + 5, { maxWidth: 182 });
    cursorY += 16;
  }

  if (cursorY > 240) {
    doc.addPage();
    cursorY = 24;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    'Demikian Berita Acara ini dibuat dengan sebenar-benarnya sesuai kondisi pelaksanaan ujian per ruang untuk dipergunakan sebagaimana mestinya.',
    14,
    cursorY,
    { maxWidth: 182 }
  );

  doc.text('Mengetahui,', 18, cursorY + 14);
  doc.text('Kepala Sekolah / Ketua Panitia,', 18, cursorY + 19);
  doc.setFont('helvetica', 'bold');
  doc.text(brand.principalName || '______________________________', 18, cursorY + 39);

  doc.setFont('helvetica', 'normal');
  doc.text('Pengawas / Proktor Ruang,', 130, cursorY + 19);
  doc.setFont('helvetica', 'bold');
  doc.text(proctorName, 130, cursorY + 39);

  if (options?.qrVerifyDataUrl) {
    try {
      doc.addImage(options.qrVerifyDataUrl, 'PNG', 176, cursorY + 16, 20, 20);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text('QR Verifikasi', 178, cursorY + 39);
    } catch {
      // ignore QR draw error
    }
  }
}

export async function exportMinutesPdf(
  exam: Exam,
  sessions: ExamSession[],
  proctorName: string,
  options?: {
    roomSlots?: RoomAllocationSlot[];
    selectedRoomLabel?: string;
    proctorNotes?: string;
    branding?: SchoolBranding;
    docNumber?: string;
    paperSize?: PdfPaperSize;
  }
): Promise<void> {
  const doc = createPdfDoc('portrait', options?.paperSize || 'A4');
  const docNum = options?.docNumber || `BA/CBT/${new Date().getFullYear()}/${exam.id.slice(-4).toUpperCase()}`;
  const qrVerifyDataUrl = await QRCode.toDataURL(`BA|${docNum}|${exam.id}|${exam.subject}`, {
    width: 120,
    margin: 1,
  });
  renderMinutesOnDoc(doc, exam, sessions, proctorName, {
    ...options,
    docNumber: docNum,
    qrVerifyDataUrl,
  });
  const roomSlots = options?.roomSlots?.filter((r) => r.students.length > 0) || [];
  const roomSlug =
    roomSlots.length === 1
      ? `_${roomSlots[0].roomName.replace(/[^a-zA-Z0-9_-]/g, '_')}`
      : '_Semua_Ruang';
  doc.save(`Berita_Acara_${exam.subject.replace(/\s+/g, '_')}${roomSlug}.pdf`);
}

export async function exportBatchMinutesPdf(
  exams: Exam[],
  sessions: ExamSession[],
  proctorName: string,
  options?: {
    roomSlots?: RoomAllocationSlot[];
    selectedRoomLabel?: string;
    proctorNotes?: string;
    branding?: SchoolBranding;
    dateRangeLabel?: string;
    paperSize?: PdfPaperSize;
  }
): Promise<void> {
  if (exams.length === 0) return;
  const doc = createPdfDoc('portrait', options?.paperSize || 'A4');
  const year = new Date().getFullYear();
  for (let idx = 0; idx < exams.length; idx++) {
    const ex = exams[idx];
    if (idx > 0) doc.addPage();
    const docNum = `BA/CBT/${year}/${String(idx + 1).padStart(3, '0')}-${ex.id.slice(-4).toUpperCase()}`;
    const qrVerifyDataUrl = await QRCode.toDataURL(`BA|${docNum}|${ex.id}|${ex.subject}`, {
      width: 120,
      margin: 1,
    });
    renderMinutesOnDoc(doc, ex, sessions, proctorName, {
      ...options,
      docNumber: docNum,
      qrVerifyDataUrl,
    });
  }
  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Berita_Acara_Multi_Mapel_${exams.length}_Ujian_${stamp}.pdf`);
}

export async function exportAdminBundlePdf(
  exams: Exam[],
  students: UserProfile[],
  sessions: ExamSession[],
  proctorName: string,
  options?: {
    roomSlots?: RoomAllocationSlot[];
    selectedRoomLabel?: string;
    proctorNotes?: string;
    branding?: SchoolBranding;
    paperSize?: PdfPaperSize;
  }
): Promise<void> {
  if (exams.length === 0) return;
  const doc = createPdfDoc('portrait', options?.paperSize || 'A4');
  const year = new Date().getFullYear();
  for (let idx = 0; idx < exams.length; idx++) {
    const ex = exams[idx];
    if (idx > 0) doc.addPage();
    const docNum = `BA/CBT/${year}/${String(idx + 1).padStart(3, '0')}-${ex.id.slice(-4).toUpperCase()}`;
    const qrVerifyDataUrl = await QRCode.toDataURL(`BA|${docNum}|${ex.id}|${ex.subject}`, {
      width: 120,
      margin: 1,
    });
    renderMinutesOnDoc(doc, ex, sessions, proctorName, {
      ...options,
      docNumber: docNum,
      qrVerifyDataUrl,
    });
    renderAttendanceOnDoc(
      doc,
      students,
      ex,
      sessions,
      options?.roomSlots,
      options?.branding,
      true
    );
  }
  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Bundel_Administrasi_CBT_${exams.length}_Mapel_${stamp}.pdf`);
}

export function exportBatchSummaryReportPdf(
  exams: Exam[],
  sessions: ExamSession[],
  totalStudentsCount: number,
  options?: {
    dateRangeLabel?: string;
    branding?: SchoolBranding;
    proctorName?: string;
    paperSize?: PdfPaperSize;
  }
): void {
  if (exams.length === 0) return;
  const brand = options?.branding || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const doc = createPdfDoc('landscape', options?.paperSize || 'A4');

  doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('REKAPITULASI LAPORAN PELAKSANAAN UJIAN CBT MULTI-MAPEL', 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `${brand.schoolName} · Periode: ${options?.dateRangeLabel || 'Semua Jadwal'} · ${exams.length} Mata Pelajaran`,
    14,
    18.5
  );

  autoTable(doc, {
    startY: 32,
    head: [['No', 'Tanggal / Jam', 'Mata Pelajaran', 'Judul Ujian', 'Jenjang', 'Target', 'Hadir', 'Selesai', 'Terkunci', 'Insiden']],
    body: exams.map((ex, idx) => {
      const exSessions = sessions.filter((s) => s.examId === ex.id);
      const done = exSessions.filter((s) => s.status === 'submitted' || s.status === 'graded').length;
      const locked = exSessions.filter((s) => s.status === 'locked').length;
      const violations = exSessions.reduce((acc, s) => acc + s.violationsCount, 0);
      return [
        String(idx + 1),
        new Date(ex.scheduledAt).toLocaleString('id-ID', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
        ex.subject,
        ex.title,
        ex.gradeLevel,
        `${totalStudentsCount} siswa`,
        String(exSessions.length),
        String(done),
        String(locked),
        String(violations),
      ];
    }),
    headStyles: { fillColor: primaryRgb, textColor: 255, fontSize: 8.2 },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140) + 12;
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);
  doc.text('Mengetahui, Kepala Sekolah / Ketua Panitia', 20, finalY);
  doc.text(brand.principalName || '______________________________', 20, finalY + 18);
  doc.text('Proktor / Admin Utama', 210, finalY);
  doc.text(options?.proctorName || 'Administrator', 210, finalY + 18);

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Laporan_Rekap_Ujian_${exams.length}_Mapel_${stamp}.pdf`);
}

export function downloadQuestionTemplateExcel(): void {
  const templateRows = [
    {
      model: 'PG',
      topik: 'Hukum Newton',
      kesukaran: 'mudah',
      poin: 20,
      pertanyaan: 'Sebuah benda bermassa $m = 4\\text{ kg}$ diberi gaya $F = 20\\text{ N}$. Percepatan benda tersebut adalah...',
      opsi_a: '$2\\text{ m/s}^{2}$',
      opsi_b: '$4\\text{ m/s}^{2}$',
      opsi_c: '$5\\text{ m/s}^{2}$',
      opsi_d: '$8\\text{ m/s}^{2}$',
      pernyataan_bs: '',
      pasangan_jd: '',
      kunci: 'C',
      rubrik: '',
      gambar_url: '',
    },
    {
      model: 'PGK',
      topik: 'Energi Terbarukan',
      kesukaran: 'sedang',
      poin: 20,
      pertanyaan: 'Pilih sumber energi terbarukan yang ramah lingkungan (pisahkan kunci dengan koma):',
      opsi_a: 'Energi Surya',
      opsi_b: 'Batu Bara',
      opsi_c: 'Energi Angin',
      opsi_d: 'Panas Bumi',
      pernyataan_bs: '',
      pasangan_jd: '',
      kunci: 'A,C,D',
      rubrik: '',
      gambar_url: '',
    },
    {
      model: 'BS',
      topik: 'Teorema Pythagoras',
      kesukaran: 'mudah',
      poin: 20,
      pertanyaan: 'Tentukan Benar/Salah untuk setiap pernyataan tentang segitiga siku-siku dengan sisi 3, 4, 5:',
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      pernyataan_bs: '3² + 4² = 5² | BENAR ; Sisi terpanjang adalah 4 | SALAH',
      pasangan_jd: '',
      kunci: '',
      rubrik: '',
      gambar_url: '',
    },
    {
      model: 'JD',
      topik: 'Besaran & Satuan',
      kesukaran: 'sedang',
      poin: 20,
      pertanyaan: 'Jodohkan besaran fisika berikut dengan satuan SI yang sesuai:',
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      pernyataan_bs: '',
      pasangan_jd: 'Gaya => Newton ; Daya => Watt ; Hambatan => Ohm',
      kunci: '',
      rubrik: '',
      gambar_url: '',
    },
    {
      model: 'ES',
      topik: 'Pemanasan Global',
      kesukaran: 'sukar',
      poin: 20,
      pertanyaan: 'Jelaskan 2 dampak pemanasan global bagi ekosistem pesisir Indonesia!',
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      pernyataan_bs: '',
      pasangan_jd: '',
      kunci: '',
      rubrik: 'Skor penuh jika menyebutkan kenaikan muka air laut/abrasi dan pemutihan terumbu karang.',
      gambar_url: '',
    },
  ];

  const guideRows = [
    { Kode_Model: 'PG', Nama_Model: 'Pilihan Ganda (1 jawaban benar)', Kolom_Utama: 'opsi_a..opsi_d, kunci (contoh: C)' },
    { Kode_Model: 'PGK', Nama_Model: 'Pilihan Ganda Kompleks (>1 jawaban benar)', Kolom_Utama: 'opsi_a..opsi_d, kunci (contoh: A,C,D)' },
    { Kode_Model: 'BS', Nama_Model: 'Benar / Salah', Kolom_Utama: 'pernyataan_bs (pisahkan tiap pernyataan dengan ";" dan kunci dengan "| BENAR/SALAH")' },
    { Kode_Model: 'JD', Nama_Model: 'Jodohkan / Menjodohkan', Kolom_Utama: 'pasangan_jd (pisahkan tiap pasangan dengan ";" dan kiri=>kanan dengan "=>")' },
    { Kode_Model: 'ES', Nama_Model: 'Esai / Uraian', Kolom_Utama: 'rubrik (pedoman penilaian guru)' },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(templateRows);
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Soal_SMP');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Kode_Model_Soal');
  XLSX.writeFile(wb, 'Template_Soal_PG_PGK_BS_JD_ES_Niskala_CBT.xlsx');
}

export async function parseQuestionSpreadsheet(file: File): Promise<Array<Partial<Question>>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  return rows
    .filter((r) => Boolean(r.pertanyaan || r.prompt))
    .map((r) => {
      const rawType = String(r.model || r.tipe || r.type || 'PG').trim();
      const type: QuestionType = normalizeQuestionModelCode(rawType);
      const prompt = String(r.pertanyaan || r.prompt).trim();
      const topic = String(r.topik || r.topic || 'Umum').trim();
      const rawDiff = String(r.kesukaran || r.difficulty || 'sedang').toLowerCase();
      const difficulty: 'mudah' | 'sedang' | 'sukar' = rawDiff.includes('mudah')
        ? 'mudah'
        : rawDiff.includes('sukar') || rawDiff.includes('sulit')
          ? 'sukar'
          : 'sedang';
      const points = Math.max(1, Number(r.poin || r.points || 10));
      const rawImg = String(r.gambar_url || r.imageUrl || '').trim();
      const imageUrl =
        rawImg.startsWith('https://') || rawImg.startsWith('/src/assets/') ? rawImg : null;

      if (type === 'single_choice' || type === 'complex_choice') {
        const options = [
          { id: 'A', label: 'A', text: String(r.opsi_a || 'Pilihan A') },
          { id: 'B', label: 'B', text: String(r.opsi_b || 'Pilihan B') },
          { id: 'C', label: 'C', text: String(r.opsi_c || 'Pilihan C') },
          { id: 'D', label: 'D', text: String(r.opsi_d || 'Pilihan D') },
        ];
        const rawKey = String(r.kunci || r.correct || 'A').toUpperCase();
        const correctAnswer =
          type === 'complex_choice'
            ? rawKey
                .split(/[,;]+/)
                .map((k) => k.trim().slice(0, 1))
                .filter(Boolean)
            : rawKey.trim().slice(0, 1) || 'A';
        return { type, prompt, imageUrl, topic, difficulty, points, options, correctAnswer };
      }

      if (type === 'true_false') {
        const rawStmts = String(r.pernyataan_bs || r.pernyataan || '').trim();
        const parsedStmts = rawStmts
          .split(';')
          .map((chunk) => chunk.trim())
          .filter(Boolean)
          .map((chunk, idx) => {
            const sep = chunk.lastIndexOf('|');
            const text = sep >= 0 ? chunk.slice(0, sep).trim() : chunk;
            const flag = sep >= 0 ? chunk.slice(sep + 1).trim().toLowerCase() : 'benar';
            const correct = flag.startsWith('b') || flag === 'true' || flag === '1';
            return { id: `s${idx + 1}`, text, correct };
          });
        const correctMap: Record<string, boolean> = {};
        parsedStmts.forEach((s) => {
          correctMap[s.id] = s.correct;
        });
        return {
          type,
          prompt,
          imageUrl,
          topic,
          difficulty,
          points,
          statements: parsedStmts.map((s) => ({ id: s.id, text: s.text })),
          correctAnswer: correctMap,
        };
      }

      if (type === 'matching') {
        const rawPairs = String(r.pasangan_jd || r.pasangan || '').trim();
        const pairs = rawPairs
          .split(';')
          .map((chunk) => chunk.trim())
          .filter(Boolean)
          .map((chunk, idx) => {
            const parts = chunk.split(/=>|->|→|\|/);
            return {
              id: `m${idx + 1}`,
              left: (parts[0] || '').trim(),
              right: (parts.slice(1).join(' ') || '').trim(),
            };
          })
          .filter((p) => p.left && p.right);
        const correctMap: Record<string, string> = {};
        pairs.forEach((p) => {
          correctMap[p.id] = p.right;
        });
        return {
          type,
          prompt,
          imageUrl,
          topic,
          difficulty,
          points,
          matchingPairs: pairs,
          correctAnswer: correctMap,
        };
      }

      return {
        type: 'essay',
        prompt,
        imageUrl,
        topic,
        difficulty,
        points,
        correctAnswer: '',
        rubric: String(r.rubrik || r.rubric || ''),
      };
    });
}

function normalizeSmpClassLabel(rawClass: string): string {
  const cleaned = rawClass.trim().toUpperCase().replace(/^KELAS\s+/i, '');
  const numericMatch = cleaned.match(/^(7|8|9)[\s\-_]*([A-Z0-9]+)?$/);
  if (numericMatch) {
    const roman = numericMatch[1] === '7' ? 'VII' : numericMatch[1] === '8' ? 'VIII' : 'IX';
    const suffix = numericMatch[2] ? `-${numericMatch[2]}` : '-A';
    return `${roman}${suffix}`;
  }
  const romanMatch = cleaned.match(/^(VIII|VII|IX)[\s\-_]*([A-Z0-9]+)?$/);
  if (romanMatch) {
    const roman = romanMatch[1];
    const suffix = romanMatch[2] ? `-${romanMatch[2]}` : '-A';
    return `${roman}${suffix}`;
  }
  return cleaned || 'VII-A';
}

export function downloadStudentTemplateExcel(): void {
  const sampleRows = [
    {
      nama_lengkap: 'Azzahra Putri Mahardika',
      nisn: '0072026001',
      kelas: '7A',
      ruang_ujian: 'Ruang Ujian 01',
      password: '',
    },
    {
      nama_lengkap: 'Bima Sakti Pradana',
      nisn: '0082026002',
      kelas: 'VIII-C',
      ruang_ujian: 'Ruang Ujian 02',
      password: '',
    },
    {
      nama_lengkap: 'Calista Kirana Wijaya',
      nisn: '0092026003',
      kelas: '9B',
      ruang_ujian: 'Ruang Ujian 01',
      password: '',
    },
  ];

  const guideRows = [
    { Kolom: 'nama_lengkap', Wajib: 'Ya', Keterangan: 'Nama lengkap peserta didik' },
    { Kolom: 'nisn', Wajib: 'Ya', Keterangan: 'NISN unik (menjadi username login siswa)' },
    {
      Kolom: 'kelas',
      Wajib: 'Ya',
      Keterangan: 'Rombel akademik (7A, VII-A, 8C, IXB) — menentukan daftar ujian kelas siswa',
    },
    {
      Kolom: 'ruang_ujian',
      Wajib: 'Disarankan',
      Keterangan:
        'Ruang pelaksanaan ujian tersendiri per siswa (terpisah dari kelas, misal Ruang Ujian 01 / Lab 02) untuk cetak Kartu Ujian & Berita Acara per ruang',
    },
    {
      Kolom: 'password',
      Wajib: 'Opsional',
      Keterangan: 'Kosongkan agar kata sandi awal otomatis sama dengan NISN siswa',
    },
  ];

  const classSampleRows = [
    {
      nama_kelas: 'VII-A',
      jenjang: 'Kelas VII',
      wali_kelas: 'Siti Aminah, S.Pd.',
      ruang_default: 'Lab Komputer 01',
      kapasitas: 40,
    },
    {
      nama_kelas: 'VIII-A',
      jenjang: 'Kelas VIII',
      wali_kelas: 'Dewi Kartika, M.Pd.',
      ruang_default: 'Lab Komputer 02',
      kapasitas: 40,
    },
    {
      nama_kelas: 'IX-A',
      jenjang: 'Kelas IX',
      wali_kelas: 'Ratna Sari, S.Pd.',
      ruang_default: 'Lab Komputer 03',
      kapasitas: 400,
    },
  ];

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.json_to_sheet(sampleRows);
  const wsClasses = XLSX.utils.json_to_sheet(classSampleRows);
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  XLSX.utils.book_append_sheet(wb, wsData, 'Data_Siswa');
  XLSX.utils.book_append_sheet(wb, wsClasses, 'Data_Kelas');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk_Impor');
  XLSX.writeFile(wb, 'Template_Impor_Siswa_dan_Kelas_CBT.xlsx');
}

export function downloadClassTemplateExcel(): void {
  const sampleRows = [
    {
      nama_kelas: 'VII-A',
      jenjang: 'Kelas VII',
      wali_kelas: 'Siti Aminah, S.Pd.',
      ruang_default: 'Lab Komputer 01',
      kapasitas: 40,
    },
    {
      nama_kelas: 'VIII-A',
      jenjang: 'Kelas VIII',
      wali_kelas: 'Dewi Kartika, M.Pd.',
      ruang_default: 'Lab Komputer 02',
      kapasitas: 40,
    },
    {
      nama_kelas: 'IX-A',
      jenjang: 'Kelas IX',
      wali_kelas: 'Ratna Sari, S.Pd.',
      ruang_default: 'Lab Komputer 03',
      kapasitas: 400,
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Kelas');
  XLSX.writeFile(wb, 'Template_Impor_Kelas_CBT.xlsx');
}

export async function parseClassSpreadsheet(
  file: File
): Promise<
  Array<{
    name: string;
    gradeLevel?: string;
    homeroomTeacher?: string;
    defaultRoom?: string;
    capacity?: number;
  }>
> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const preferredSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('kelas')) || wb.SheetNames[0];
  const sheet = wb.Sheets[preferredSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const pickField = (row: Record<string, unknown>, keys: string[]): string => {
    for (const [k, v] of Object.entries(row)) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm)) {
        const val = String(v ?? '').trim();
        if (val) return val;
      }
    }
    return '';
  };

  return rawRows
    .map((row) => {
      const rawName = pickField(row, ['namakelas', 'kelas', 'rombel', 'classname', 'name']);
      if (!rawName) return null;
      const gradeLevel = pickField(row, ['jenjang', 'tingkat', 'gradelevel', 'grade']);
      const homeroomTeacher = pickField(row, ['walikelas', 'wali', 'homeroomteacher', 'teacher']);
      const defaultRoom = pickField(row, ['ruangdefault', 'ruangujian', 'ruang', 'defaultroom', 'room']);
      const capStr = pickField(row, ['kapasitas', 'capacity', 'kuota']);
      const cap = capStr ? Math.max(1, Math.min(5000, Number(capStr) || 32)) : 32;
      return {
        name: normalizeSmpClassLabel(rawName),
        gradeLevel: gradeLevel || undefined,
        homeroomTeacher: homeroomTeacher || '',
        defaultRoom: defaultRoom || 'Lab Komputer 01',
        capacity: cap,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

export async function parseStudentSpreadsheet(
  file: File
): Promise<Array<{ name: string; nisnOrNip: string; className: string; room: string; password?: string }>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  const pickField = (row: Record<string, unknown>, keys: string[]): string => {
    const entries = Object.entries(row);
    for (const [k, v] of entries) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm)) {
        const val = String(v ?? '').trim();
        if (val) return val;
      }
    }
    return '';
  };

  return rawRows
    .map((row) => {
      const name = pickField(row, ['namalengkap', 'nama', 'namasiswa', 'name', 'studentname']);
      const nisnOrNip = pickField(row, ['nisn', 'nis', 'username', 'nisnornip', 'nomorinduk']);
      const rawClass = pickField(row, ['kelas', 'rombel', 'classname', 'class']);
      const room = pickField(row, [
        'ruangujian',
        'ruangtes',
        'examroom',
        'ruang',
        'lab',
        'room',
      ]);
      const password = pickField(row, ['password', 'katasandi', 'sandi']);
      if (!name || !nisnOrNip || !rawClass) return null;
      return {
        name,
        nisnOrNip,
        className: normalizeSmpClassLabel(rawClass),
        room,
        password: password || undefined,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

export function exportLegerToExcel(
  leger: LegerReportData,
  branding?: SchoolBranding
): void {
  const brand = branding || DEFAULT_SCHOOL_BRANDING;
  const wb = XLSX.utils.book_new();

  const matrixRows = leger.rows.map((r, idx) => {
    const base: Record<string, string | number> = {
      No: idx + 1,
      Peringkat: r.rank > 0 ? r.rank : '-',
      NISN: r.nisnOrNip,
      'Nama Siswa': r.studentName,
      Kelas: r.className,
      'Ruang Ujian': r.room,
    };
    leger.selectedExams.forEach((ex) => {
      const cell = r.scores[ex.examId];
      const colName = `${ex.subject} (KKM ${ex.kkm})`;
      if (!cell || cell.score === null) {
        base[colName] = '-';
      } else {
        base[colName] = cell.score;
      }
    });
    base['Mapel Tuntas'] = `${r.passedCount}/${leger.selectedExams.length}`;
    base['Perlu Remedial'] = r.remedialCount;
    base['Jumlah Nilai'] = r.totalScore;
    base['Rata-rata'] = r.completedExams > 0 ? r.averageScore : '-';
    return base;
  });

  const wsLeger = XLSX.utils.json_to_sheet(matrixRows);
  XLSX.utils.book_append_sheet(wb, wsLeger, 'Leger Nilai (DKN)');

  const summaryRows = [
    { Keterangan: 'Sekolah', Nilai: brand.schoolName },
    { Keterangan: 'Tahun Ajaran', Nilai: brand.academicYear },
    { Keterangan: 'Filter Jenjang', Nilai: leger.gradeFilter === 'all' ? 'Semua Jenjang' : leger.gradeFilter },
    { Keterangan: 'Filter Kelas', Nilai: leger.classFilter === 'all' ? 'Semua Kelas' : leger.classFilter },
    { Keterangan: 'Jumlah Siswa', Nilai: leger.summary.totalStudents },
    { Keterangan: 'Rata-rata Kelas', Nilai: leger.summary.classAverage },
    { Keterangan: 'Rata-rata Tertinggi', Nilai: leger.summary.highestAverage },
    { Keterangan: 'Rata-rata Terendah', Nilai: leger.summary.lowestAverage },
    { Keterangan: 'Persentase Ketuntasan', Nilai: `${leger.summary.overallPassRate}%` },
    { Keterangan: 'Tanggal Ekspor', Nilai: new Date().toLocaleString('id-ID') },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan DKN');

  const safeClass = (leger.classFilter === 'all' ? 'Semua_Kelas' : leger.classFilter).replace(
    /[^a-zA-Z0-9_-]/g,
    '_'
  );
  XLSX.writeFile(wb, `Leger_DKN_${safeClass}.xlsx`);
}

export function exportLegerToPdf(
  leger: LegerReportData,
  branding?: SchoolBranding
): void {
  const brand = branding || DEFAULT_SCHOOL_BRANDING;
  const primaryRgb = hexToRgbTuple(brand.primaryColor, [15, 41, 77]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const hasLogo = tryAddBrandLogo(doc, brand.schoolLogoUrl, 14, 10, 14);
  const textX = hasLogo ? 32 : 14;

  doc.setFontSize(13);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text(`DAFTAR KUMPULAN NILAI (LEGER / DKN) — ${brand.schoolName.toUpperCase()}`, textX, 16);

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const filterSubtitle = `Tahun Ajaran ${brand.academicYear} · Jenjang: ${
    leger.gradeFilter === 'all' ? 'Semua' : leger.gradeFilter
  } · Kelas: ${leger.classFilter === 'all' ? 'Semua Kelas' : leger.classFilter} · Dicetak: ${new Date().toLocaleDateString('id-ID')}`;
  doc.text(filterSubtitle, textX, 22);

  const headers = [
    'Rank',
    'NISN',
    'Nama Siswa',
    'Kelas',
    ...leger.selectedExams.map((ex) => `${ex.subject}\n(KKM ${ex.kkm})`),
    'Jumlah',
    'Rata-rata',
    'Tuntas',
  ];

  const body = leger.rows.map((r) => [
    r.rank > 0 ? `#${r.rank}` : '-',
    r.nisnOrNip,
    r.studentName,
    r.className,
    ...leger.selectedExams.map((ex) => {
      const cell = r.scores[ex.examId];
      if (!cell || cell.score === null) return '-';
      return cell.passedKkm ? String(cell.score) : `${cell.score} (Rem)`;
    }),
    r.completedExams > 0 ? String(r.totalScore) : '-',
    r.completedExams > 0 ? String(r.averageScore) : '-',
    `${r.passedCount}/${leger.selectedExams.length}`,
  ]);

  autoTable(doc, {
    startY: 28,
    head: [headers],
    body,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: primaryRgb, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 160;
  const sigY = Math.min(182, finalY + 12);
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Ringkasan Kelas — Total Siswa: ${leger.summary.totalStudents} · Rata-rata: ${leger.summary.classAverage} · Ketuntasan: ${leger.summary.overallPassRate}%`,
    14,
    sigY
  );
  doc.text(`Kepala Sekolah,`, 225, sigY);
  doc.text(brand.principalName || 'Kepala Sekolah', 225, sigY + 16);

  const safeClass = (leger.classFilter === 'all' ? 'Semua_Kelas' : leger.classFilter).replace(
    /[^a-zA-Z0-9_-]/g,
    '_'
  );
  doc.save(`Leger_DKN_${safeClass}.pdf`);
}

export function exportAuditLogsToExcel(logs: AuditLogRecord[]): void {
  const wb = XLSX.utils.book_new();
  const rows = logs.map((l, idx) => ({
    No: idx + 1,
    Waktu: new Date(l.createdAt).toLocaleString('id-ID'),
    Pelaku: l.actorName,
    Peran: l.actorRole.toUpperCase(),
    Kategori: l.category,
    Tindakan: l.action,
    Sasaran: l.targetLabel,
    Detail: JSON.stringify(l.details),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Audit Log Panitia');
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Audit_Log_Panitia_CBT_${dateStamp}.xlsx`);
}


