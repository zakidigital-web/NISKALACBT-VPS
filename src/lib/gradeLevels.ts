export interface GradeGroupOption {
  category: string;
  options: Array<{ value: string; label: string }>;
}

export const UNIVERSAL_GRADE_GROUPS: GradeGroupOption[] = [
  {
    category: 'SD / MI',
    options: [
      { value: 'Kelas I', label: 'Kelas I (SD)' },
      { value: 'Kelas II', label: 'Kelas II (SD)' },
      { value: 'Kelas III', label: 'Kelas III (SD)' },
      { value: 'Kelas IV', label: 'Kelas IV (SD)' },
      { value: 'Kelas V', label: 'Kelas V (SD)' },
      { value: 'Kelas VI', label: 'Kelas VI (SD)' },
      { value: 'Tryout SD', label: 'Tryout SD' },
    ],
  },
  {
    category: 'SMP / MTs',
    options: [
      { value: 'Kelas VII', label: 'Kelas VII (SMP)' },
      { value: 'Kelas VIII', label: 'Kelas VIII (SMP)' },
      { value: 'Kelas IX', label: 'Kelas IX (SMP)' },
    ],
  },
  {
    category: 'SMA / SMK / MA',
    options: [
      { value: 'Kelas X', label: 'Kelas X (SMA/SMK)' },
      { value: 'Kelas XI', label: 'Kelas XI (SMA/SMK)' },
      { value: 'Kelas XII', label: 'Kelas XII (SMA/SMK)' },
    ],
  },
  {
    category: 'Kuliah / Mahasiswa & Umum',
    options: [
      { value: 'Mahasiswa / Kuliah', label: 'Mahasiswa / Kuliah' },
      { value: 'Umum / Lainnya', label: 'Umum / Lainnya' },
    ],
  },
];

export const ALL_UNIVERSAL_GRADES: string[] = UNIVERSAL_GRADE_GROUPS.flatMap((g) =>
  g.options.map((o) => o.value)
);

export function normalizeUniversalClassAndGrade(
  rawClass: string,
  explicitGrade?: string
): { className: string; gradeLevel: string } {
  const trimmed = String(rawClass || '').trim();
  const cleaned = trimmed.toUpperCase().replace(/^KELAS\s+/i, '');
  const cleanExplicit = String(explicitGrade || '').trim();

  if (!cleaned) {
    return {
      className: 'UMUM',
      gradeLevel: cleanExplicit || 'Umum / Lainnya',
    };
  }

  // Tryout SD
  if (/^SD[\s\-_]*TRYOUT/i.test(cleaned) || /^TRYOUT[\s\-_]*SD/i.test(cleaned) || cleaned.includes('TRYOUT')) {
    return {
      className: cleaned.replace(/^TRYOUT[\s\-_]*SD$/i, 'SD-TRYOUT') || 'SD-TRYOUT',
      gradeLevel: cleanExplicit || 'Tryout SD',
    };
  }

  // SMA/SMK: XII / 12, XI / 11, X / 10 (check XII before XI before X, and X before IX)
  if (/^(XII|12)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(XII|12)[\s\-_]*/, '');
    return {
      className: rest ? `XII-${rest}` : 'XII-A',
      gradeLevel: cleanExplicit || 'Kelas XII',
    };
  }
  if (/^(XI|11)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(XI|11)[\s\-_]*/, '');
    return {
      className: rest ? `XI-${rest}` : 'XI-A',
      gradeLevel: cleanExplicit || 'Kelas XI',
    };
  }
  if (/^(X|10)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(X|10)[\s\-_]*/, '');
    return {
      className: rest ? `X-${rest}` : 'X-A',
      gradeLevel: cleanExplicit || 'Kelas X',
    };
  }

  // SMP: IX / 9, VIII / 8, VII / 7
  if (/^(IX|9)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(IX|9)[\s\-_]*/, '');
    return {
      className: rest ? `IX-${rest}` : 'IX-A',
      gradeLevel: cleanExplicit || 'Kelas IX',
    };
  }
  if (/^(VIII|8)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(VIII|8)[\s\-_]*/, '');
    return {
      className: rest ? `VIII-${rest}` : 'VIII-A',
      gradeLevel: cleanExplicit || 'Kelas VIII',
    };
  }
  if (/^(VII|7)([\s\-_]|$)/.test(cleaned)) {
    const rest = cleaned.replace(/^(VII|7)[\s\-_]*/, '');
    return {
      className: rest ? `VII-${rest}` : 'VII-A',
      gradeLevel: cleanExplicit || 'Kelas VII',
    };
  }

  // SD: VI / 6 .. I / 1
  const sdMap: Array<[RegExp, string, string]> = [
    [/^(VI|6)([\s\-_]|$)/, 'VI', 'Kelas VI'],
    [/^(V|5)([\s\-_]|$)/, 'V', 'Kelas V'],
    [/^(IV|4)([\s\-_]|$)/, 'IV', 'Kelas IV'],
    [/^(III|3)([\s\-_]|$)/, 'III', 'Kelas III'],
    [/^(II|2)([\s\-_]|$)/, 'II', 'Kelas II'],
    [/^(I|1)([\s\-_]|$)/, 'I', 'Kelas I'],
  ];
  for (const [regex, prefix, grade] of sdMap) {
    if (regex.test(cleaned)) {
      const rest = cleaned.replace(regex, '').replace(/^[\s\-_]+/, '');
      return {
        className: rest ? `${prefix}-${rest}` : `${prefix}-A`,
        gradeLevel: cleanExplicit || grade,
      };
    }
  }
  if (/^SD([\s\-_]|$)/.test(cleaned)) {
    return {
      className: cleaned,
      gradeLevel: cleanExplicit || 'Kelas VI',
    };
  }

  // Kuliah / Mahasiswa
  if (/(MHS|MAHASISWA|KULIAH|SEMESTER|SMT|PRODI|UNIV|FAKULTAS|^S1|^S2|^D3|^D4)/.test(cleaned)) {
    return {
      className: cleaned.replace(/\s+/g, '-'),
      gradeLevel: cleanExplicit || 'Mahasiswa / Kuliah',
    };
  }

  // Custom / Universal class name (kept as-is!)
  return {
    className: cleaned.replace(/\s+/g, '-'),
    gradeLevel: cleanExplicit || 'Umum / Lainnya',
  };
}
