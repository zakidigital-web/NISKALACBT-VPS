import JSZip from 'jszip';
import type { Exam, Question, QuestionType } from '../types/cbt';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture';

export const QUESTION_TYPE_TO_MODEL_CODE: Record<QuestionType, 'PG' | 'PGK' | 'BS' | 'JD' | 'ES'> = {
  single_choice: 'PG',
  complex_choice: 'PGK',
  true_false: 'BS',
  matching: 'JD',
  essay: 'ES',
};

function xmlEscape(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getLocalName(node: Element): string {
  return (node.localName || node.nodeName.split(':').pop() || '').toLowerCase();
}

function directChildren(el: Element, localName?: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i];
    if (child.nodeType === 1) {
      const cel = child as Element;
      if (!localName || getLocalName(cel) === localName) {
        out.push(cel);
      }
    }
  }
  return out;
}

function firstChild(el: Element, localName: string): Element | null {
  return directChildren(el, localName)[0] || null;
}

function mimeFromExtension(ext: string): string | null {
  const clean = ext.toLowerCase().replace(/^\./, '');
  if (clean === 'png') return 'image/png';
  if (clean === 'jpg' || clean === 'jpeg') return 'image/jpeg';
  if (clean === 'gif') return 'image/gif';
  if (clean === 'webp') return 'image/webp';
  return null;
}

function extensionFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('png')) return 'png';
  if (m.includes('gif')) return 'gif';
  if (m.includes('webp')) return 'webp';
  return 'jpeg';
}

/**
 * Converts Microsoft Word native OMML (<m:oMath> / <m:oMathPara>) nodes into clean LaTeX.
 */
function ommlNodeToLatex(node: Element): string {
  const tag = getLocalName(node);

  if (tag === 't') {
    return (node.textContent || '')
      .replace(/±/g, '\\pm ')
      .replace(/×/g, '\\times ')
      .replace(/÷/g, '\\div ')
      .replace(/≤/g, '\\le ')
      .replace(/≥/g, '\\ge ')
      .replace(/≠/g, '\\ne ')
      .replace(/≈/g, '\\approx ')
      .replace(/∞/g, '\\infty ')
      .replace(/π/g, '\\pi ')
      .replace(/α/g, '\\alpha ')
      .replace(/β/g, '\\beta ')
      .replace(/θ/g, '\\theta ')
      .replace(/°/g, '^{\\circ}');
  }

  if (tag === 'r') {
    return directChildren(node).map(ommlNodeToLatex).join('');
  }

  if (tag === 'f') {
    const numEl = firstChild(node, 'num');
    const denEl = firstChild(node, 'den');
    const num = numEl ? ommlChildrenToLatex(numEl).trim() : '';
    const den = denEl ? ommlChildrenToLatex(denEl).trim() : '';
    return `\\frac{${num}}{${den}}`;
  }

  if (tag === 'rad') {
    const degEl = firstChild(node, 'deg');
    const eEl = firstChild(node, 'e');
    const deg = degEl ? ommlChildrenToLatex(degEl).trim() : '';
    const base = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    return deg ? `\\sqrt[${deg}]{${base}}` : `\\sqrt{${base}}`;
  }

  if (tag === 'ssup') {
    const eEl = firstChild(node, 'e');
    const supEl = firstChild(node, 'sup');
    const base = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    const sup = supEl ? ommlChildrenToLatex(supEl).trim() : '';
    return `${base}^{${sup}}`;
  }

  if (tag === 'ssub') {
    const eEl = firstChild(node, 'e');
    const subEl = firstChild(node, 'sub');
    const base = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    const sub = subEl ? ommlChildrenToLatex(subEl).trim() : '';
    return `${base}_{${sub}}`;
  }

  if (tag === 'ssubsup') {
    const eEl = firstChild(node, 'e');
    const subEl = firstChild(node, 'sub');
    const supEl = firstChild(node, 'sup');
    const base = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    const sub = subEl ? ommlChildrenToLatex(subEl).trim() : '';
    const sup = supEl ? ommlChildrenToLatex(supEl).trim() : '';
    return `${base}_{${sub}}^{${sup}}`;
  }

  if (tag === 'd') {
    const dPr = firstChild(node, 'dpr');
    let begChr = '(';
    let endChr = ')';
    if (dPr) {
      const beg = firstChild(dPr, 'begchr');
      const end = firstChild(dPr, 'endchr');
      if (beg) begChr = beg.getAttribute('m:val') || beg.getAttribute('val') || '(';
      if (end) endChr = end.getAttribute('m:val') || end.getAttribute('val') || ')';
    }
    const inner = directChildren(node, 'e').map(ommlChildrenToLatex).join(', ');
    return `${begChr}${inner}${endChr}`;
  }

  if (tag === 'nary') {
    const pr = firstChild(node, 'narypr');
    let sym = '\\sum';
    if (pr) {
      const chr = firstChild(pr, 'chr');
      const val = chr?.getAttribute('m:val') || chr?.getAttribute('val') || '';
      if (val === '∫') sym = '\\int';
      else if (val === '∏') sym = '\\prod';
    }
    const subEl = firstChild(node, 'sub');
    const supEl = firstChild(node, 'sup');
    const eEl = firstChild(node, 'e');
    const sub = subEl ? ommlChildrenToLatex(subEl).trim() : '';
    const sup = supEl ? ommlChildrenToLatex(supEl).trim() : '';
    const body = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    return `${sym}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${body}`;
  }

  if (tag === 'func') {
    const fNameEl = firstChild(node, 'fname');
    const eEl = firstChild(node, 'e');
    const fn = fNameEl ? ommlChildrenToLatex(fNameEl).trim() : '';
    const arg = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    return `\\operatorname{${fn}}\\left(${arg}\\right)`;
  }

  if (tag === 'bar') {
    const eEl = firstChild(node, 'e');
    const body = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    return `\\overline{${body}}`;
  }

  if (tag === 'acc') {
    const eEl = firstChild(node, 'e');
    const body = eEl ? ommlChildrenToLatex(eEl).trim() : '';
    return `\\hat{${body}}`;
  }

  if (tag === 'm') {
    const rows = directChildren(node, 'mr').map((mr) =>
      directChildren(mr, 'e').map(ommlChildrenToLatex).join(' & ')
    );
    return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
  }

  if (
    tag === 'rpr' ||
    tag === 'ctrlpr' ||
    tag === 'fpr' ||
    tag === 'radpr' ||
    tag === 'ssuppr' ||
    tag === 'ssubpr' ||
    tag === 'dpr' ||
    tag === 'narypr' ||
    tag === 'omathparapr'
  ) {
    return '';
  }

  return ommlChildrenToLatex(node);
}

function ommlChildrenToLatex(el: Element): string {
  return directChildren(el).map(ommlNodeToLatex).join('');
}

/**
 * Collects all embedded image relationship IDs (<a:blip r:embed="..."/> and <v:imagedata r:id="..."/>)
 * inside a Word paragraph or container element.
 */
function collectEmbeddedRelIds(container: Element): string[] {
  const relIds: string[] = [];
  const walk = (el: Element) => {
    const tag = getLocalName(el);
    if (tag === 'blip') {
      const rid =
        el.getAttributeNS(R_NS, 'embed') ||
        el.getAttribute('r:embed') ||
        el.getAttribute('embed') ||
        '';
      if (rid) relIds.push(rid);
    } else if (tag === 'imagedata') {
      const rid =
        el.getAttributeNS(R_NS, 'id') || el.getAttribute('r:id') || el.getAttribute('id') || '';
      if (rid) relIds.push(rid);
    }
    for (let i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 1) {
        walk(el.childNodes[i] as Element);
      }
    }
  };
  walk(container);
  return Array.from(new Set(relIds));
}

function extractParagraphTextWithEquations(pEl: Element): string {
  let out = '';
  for (let i = 0; i < pEl.childNodes.length; i++) {
    const child = pEl.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const tag = getLocalName(el);

    if (tag === 'r') {
      const rPr = firstChild(el, 'rpr');
      const vertAlignEl = rPr ? firstChild(rPr, 'vertalign') : null;
      const vertVal = vertAlignEl?.getAttribute('w:val') || vertAlignEl?.getAttribute('val') || '';

      let runText = '';
      for (let j = 0; j < el.childNodes.length; j++) {
        const rc = el.childNodes[j];
        if (rc.nodeType !== 1) continue;
        const rTag = getLocalName(rc as Element);
        if (rTag === 't') runText += rc.textContent || '';
        else if (rTag === 'tab') runText += ' ';
        else if (rTag === 'br') runText += '\n';
      }

      if (runText) {
        if (vertVal === 'superscript') {
          out += `$^{${runText}}$`;
        } else if (vertVal === 'subscript') {
          out += `$_{${runText}}$`;
        } else {
          out += runText;
        }
      }
    } else if (tag === 'omath' || tag === 'omathpara') {
      const latex = ommlChildrenToLatex(el).trim().replace(/\s+/g, ' ');
      if (latex) {
        out += tag === 'omathpara' ? ` $$${latex}$$ ` : ` $${latex}$ `;
      }
    } else if (tag === 'hyperlink' || tag === 'ins' || tag === 'sdt' || tag === 'sdtcontent') {
      out += extractParagraphTextWithEquations(el);
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

interface ParsedDocLine {
  text: string;
  images: string[];
}

async function extractMediaDataUrlsByRelId(
  zip: JSZip,
  warnings: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (!relsFile) return map;

  const relsXml = await relsFile.async('string');
  const parser = new DOMParser();
  const relsDoc = parser.parseFromString(relsXml, 'application/xml');
  const relNodes = relsDoc.getElementsByTagName('Relationship');

  for (let i = 0; i < relNodes.length; i++) {
    const node = relNodes[i];
    const id = node.getAttribute('Id') || '';
    const type = node.getAttribute('Type') || '';
    const target = node.getAttribute('Target') || '';
    if (!id || !target || !type.toLowerCase().includes('/image')) continue;
    if (target.includes('..') || /^https?:\/\//i.test(target)) continue;

    const normalizedPath = target.startsWith('/')
      ? target.replace(/^\/+/, '')
      : target.startsWith('word/')
        ? target
        : `word/${target.replace(/^\.?\//, '')}`;

    const mediaEntry = zip.file(normalizedPath);
    if (!mediaEntry) continue;

    const ext = normalizedPath.split('.').pop()?.toLowerCase() || '';
    const mime = mimeFromExtension(ext);
    if (!mime) {
      warnings.push(
        `Format gambar .${ext || 'tidak dikenal'} pada Word dilewati (gunakan PNG, JPG, GIF, atau WebP).`
      );
      continue;
    }

    const base64 = await mediaEntry.async('base64');
    const dataUrl = `data:${mime};base64,${base64}`;
    if (dataUrl.length > 1_900_000) {
      warnings.push(
        `Gambar ${normalizedPath.split('/').pop()} melebihi 1,4 MB dan dilewati agar paket soal tetap ringan.`
      );
      continue;
    }
    map.set(id, dataUrl);
  }

  return map;
}

function extractLinesFromDocxXml(
  xmlString: string,
  mediaMap: Map<string, string>
): ParsedDocLine[] {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString, 'application/xml');
  const body =
    xmlDoc.getElementsByTagNameNS(W_NS, 'body')[0] || xmlDoc.getElementsByTagName('w:body')[0];
  if (!body) return [];

  const lines: ParsedDocLine[] = [];

  const resolveImages = (el: Element): string[] =>
    collectEmbeddedRelIds(el)
      .map((rid) => mediaMap.get(rid))
      .filter((u): u is string => Boolean(u));

  const processContainer = (container: Element) => {
    for (let i = 0; i < container.childNodes.length; i++) {
      const child = container.childNodes[i];
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const tag = getLocalName(el);
      if (tag === 'p') {
        const text = extractParagraphTextWithEquations(el);
        const images = resolveImages(el);
        if (text || images.length > 0) {
          lines.push({ text, images });
        }
      } else if (tag === 'tbl') {
        const rows = directChildren(el, 'tr');
        for (const tr of rows) {
          const cellsText: string[] = [];
          const rowImages: string[] = [];
          for (const tc of directChildren(tr, 'tc')) {
            const pText = directChildren(tc, 'p')
              .map(extractParagraphTextWithEquations)
              .filter(Boolean)
              .join(' ');
            if (pText) cellsText.push(pText);
            rowImages.push(...resolveImages(tc));
          }
          const joined = cellsText.join(' | ').trim();
          if (joined || rowImages.length > 0) {
            lines.push({ text: joined, images: Array.from(new Set(rowImages)) });
          }
        }
      }
    }
  };

  processContainer(body);
  return lines;
}

export function normalizeQuestionModelCode(raw: string): QuestionType {
  const v = raw
    .trim()
    .toLowerCase()
    .replace(/[\[\]()]/g, '')
    .trim();
  if (
    v === 'pgk' ||
    v === 'complex_choice' ||
    v.includes('kompleks') ||
    v.includes('pg kompleks')
  ) {
    return 'complex_choice';
  }
  if (v === 'bs' || v === 'true_false' || v.includes('benar')) {
    return 'true_false';
  }
  if (v === 'jd' || v === 'jodoh' || v === 'matching' || v.includes('jodoh')) {
    return 'matching';
  }
  if (v === 'es' || v === 'essay' || v.includes('esai') || v.includes('uraian')) {
    return 'essay';
  }
  if (v === 'pg' || v === 'single_choice' || v.includes('pilihan ganda')) {
    return 'single_choice';
  }
  return 'single_choice';
}

function normalizeDifficulty(raw: string): 'mudah' | 'sedang' | 'sukar' {
  const v = raw.trim().toLowerCase();
  if (v.includes('mudah') || v === 'easy') return 'mudah';
  if (v.includes('sukar') || v.includes('sulit') || v === 'hard') return 'sukar';
  return 'sedang';
}

function extractInlineModelTag(line: string): { type?: QuestionType; cleanedLine: string } {
  const bracketTag = line.match(
    /\[(?:(?:TIPE|MODEL)\s*[:=]\s*)?(PGK|PG|BS|JD|ES|JODOH|ESAI)\]/i
  );
  if (bracketTag) {
    return {
      type: normalizeQuestionModelCode(bracketTag[1]),
      cleanedLine: line.replace(bracketTag[0], '').replace(/\s{2,}/g, ' ').trim(),
    };
  }
  return { cleanedLine: line };
}

function parseLinesIntoQuestions(lines: ParsedDocLine[]): Array<Partial<Question>> {
  const blocks: ParsedDocLine[][] = [];
  let current: ParsedDocLine[] = [];

  const isQuestionStart = (text: string): boolean => {
    return (
      /^\[SOAL\s*\d*(?:\s*[-–]\s*(?:PGK|PG|BS|JD|ES))?\]/i.test(text) ||
      /^SOAL\s*#?\d+\b/i.test(text) ||
      /^NOMOR\s*\d+\b/i.test(text)
    );
  };

  for (const line of lines) {
    if (line.text && isQuestionStart(line.text)) {
      if (current.length > 0) blocks.push(current);
      current = [line];
    } else if (current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current);

  // Fallback: numbered paragraphs like "1. Pertanyaan..." or "1. [PG] Pertanyaan..."
  if (blocks.length === 0) {
    let numbered: ParsedDocLine[] = [];
    for (const line of lines) {
      if (line.text && /^\d+[\.)]\s+\S/.test(line.text)) {
        if (numbered.length > 0) blocks.push(numbered);
        numbered = [
          {
            text: `PERTANYAAN: ${line.text.replace(/^\d+[\.)]\s+/, '')}`,
            images: line.images,
          },
        ];
      } else if (numbered.length > 0) {
        numbered.push(line);
      }
    }
    if (numbered.length > 0) blocks.push(numbered);
  }

  const results: Array<Partial<Question>> = [];

  for (const block of blocks) {
    let type: QuestionType = 'single_choice';
    let topic = 'Umum';
    let difficulty: 'mudah' | 'sedang' | 'sukar' = 'sedang';
    let points = 15;
    let imageUrl: string | null = null;
    const promptParts: string[] = [];
    const options: Array<{ id: string; label: string; text: string }> = [];
    const statements: Array<{ id: string; text: string; correct: boolean }> = [];
    const matchingPairs: Array<{ id: string; left: string; right: string }> = [];
    let rawKey = '';
    let rubric = '';

    for (const item of block) {
      if (!imageUrl && item.images.length > 0) {
        imageUrl = item.images[0];
      }

      const rawLine = item.text.trim();
      if (!rawLine) continue;

      // Support [SOAL 1 - PGK] or [SOAL 1]
      const soalHeaderMatch = rawLine.match(
        /^\[SOAL\s*\d*(?:\s*[-–]\s*(PGK|PG|BS|JD|ES))?\]\s*[:\-]?\s*(.*)$/i
      );
      if (soalHeaderMatch) {
        if (soalHeaderMatch[1]) {
          type = normalizeQuestionModelCode(soalHeaderMatch[1]);
        }
        const rest = soalHeaderMatch[2]?.trim();
        if (rest) {
          const inline = extractInlineModelTag(rest);
          if (inline.type) type = inline.type;
          if (inline.cleanedLine) promptParts.push(inline.cleanedLine);
        }
        continue;
      }

      if (/^(?:SOAL\s*#?\d+|NOMOR\s*\d+)\b/i.test(rawLine)) {
        const afterColon = rawLine
          .replace(/^(?:SOAL\s*#?\d+|NOMOR\s*\d+)\s*[:\-]?\s*/i, '')
          .trim();
        if (afterColon) {
          const inline = extractInlineModelTag(afterColon);
          if (inline.type) type = inline.type;
          if (inline.cleanedLine) promptParts.push(inline.cleanedLine);
        }
        continue;
      }

      const inlineTagCheck = extractInlineModelTag(rawLine);
      const line = inlineTagCheck.cleanedLine;
      if (inlineTagCheck.type) {
        type = inlineTagCheck.type;
      }
      if (!line) continue;

      if (/^(TIPE|MODEL)\s*:/i.test(line)) {
        type = normalizeQuestionModelCode(line.replace(/^(TIPE|MODEL)\s*:/i, ''));
        continue;
      }
      if (/^TOPIK\s*:/i.test(line)) {
        topic = line.replace(/^TOPIK\s*:/i, '').trim() || 'Umum';
        continue;
      }
      if (/^(KESUKARAN|LEVEL|TINGKAT)\s*:/i.test(line)) {
        difficulty = normalizeDifficulty(line.replace(/^(KESUKARAN|LEVEL|TINGKAT)\s*:/i, ''));
        continue;
      }
      if (/^(POIN|BOBOT|SKOR)\s*:/i.test(line)) {
        points = Math.max(1, Number(line.replace(/^(POIN|BOBOT|SKOR)\s*:/i, '').trim()) || 15);
        continue;
      }
      if (/^(GAMBAR|IMAGE|IMG)\s*:/i.test(line)) {
        const urlCandidate = line.replace(/^(GAMBAR|IMAGE|IMG)\s*:/i, '').trim();
        if (!imageUrl && (urlCandidate.startsWith('https://') || urlCandidate.startsWith('/src/assets/'))) {
          imageUrl = urlCandidate;
        }
        continue;
      }
      if (/^(PERTANYAAN|SOAL)\s*:/i.test(line)) {
        const qText = line.replace(/^(PERTANYAAN|SOAL)\s*:/i, '').trim();
        if (qText) promptParts.push(qText);
        continue;
      }
      if (/^(KUNCI|JAWABAN)\s*:/i.test(line)) {
        rawKey = line.replace(/^(KUNCI|JAWABAN)\s*:/i, '').trim();
        continue;
      }
      if (/^(RUBRIK|PEMBAHASAN)\s*:/i.test(line)) {
        rubric = line.replace(/^(RUBRIK|PEMBAHASAN)\s*:/i, '').trim();
        continue;
      }
      if (/^PERNYATAAN\s*\d*\s*:/i.test(line)) {
        const body = line.replace(/^PERNYATAAN\s*\d*\s*:/i, '').trim();
        const splitIdx = body.lastIndexOf('|');
        const text = splitIdx >= 0 ? body.slice(0, splitIdx).trim() : body;
        const flagRaw = splitIdx >= 0 ? body.slice(splitIdx + 1).trim().toLowerCase() : 'benar';
        const correct = flagRaw.startsWith('b') || flagRaw === 'true' || flagRaw === '1';
        statements.push({ id: `s${statements.length + 1}`, text, correct });
        continue;
      }
      if (/^PASANGAN\s*\d*\s*:/i.test(line)) {
        const body = line.replace(/^PASANGAN\s*\d*\s*:/i, '').trim();
        const parts = body.split(/=>|->|→|\|/);
        if (parts.length >= 2) {
          matchingPairs.push({
            id: `m${matchingPairs.length + 1}`,
            left: parts[0].trim(),
            right: parts.slice(1).join(' ').trim(),
          });
        }
        continue;
      }

      const optMatch = line.match(/^([A-E])[\.)]\s+(.+)$/);
      if (optMatch) {
        const label = optMatch[1].toUpperCase();
        options.push({ id: label, label, text: optMatch[2].trim() });
        continue;
      }

      if (options.length === 0 && statements.length === 0 && matchingPairs.length === 0) {
        promptParts.push(line);
      }
    }

    const prompt = promptParts.join(' ').trim();
    if (!prompt) continue;

    if (statements.length > 0 && type === 'single_choice') type = 'true_false';
    if (matchingPairs.length > 0 && type === 'single_choice') type = 'matching';
    if (type === 'single_choice' && rawKey.includes(',')) type = 'complex_choice';

    if (type === 'single_choice' || type === 'complex_choice') {
      const normalizedOpts =
        options.length >= 2
          ? options
          : [
              { id: 'A', label: 'A', text: 'Pilihan A' },
              { id: 'B', label: 'B', text: 'Pilihan B' },
              { id: 'C', label: 'C', text: 'Pilihan C' },
              { id: 'D', label: 'D', text: 'Pilihan D' },
            ];
      const upperKey = (rawKey || 'A').toUpperCase();
      const correctAnswer =
        type === 'complex_choice'
          ? upperKey
              .split(/[,;]+/)
              .map((k) => k.trim().slice(0, 1))
              .filter(Boolean)
          : upperKey.trim().slice(0, 1) || 'A';

      results.push({
        type,
        prompt,
        imageUrl,
        topic,
        difficulty,
        points,
        options: normalizedOpts,
        correctAnswer,
        rubric,
      });
    } else if (type === 'true_false') {
      const correctMap: Record<string, boolean> = {};
      statements.forEach((s) => {
        correctMap[s.id] = s.correct;
      });
      results.push({
        type,
        prompt,
        imageUrl,
        topic,
        difficulty,
        points,
        statements: statements.map((s) => ({ id: s.id, text: s.text })),
        correctAnswer: correctMap,
        rubric,
      });
    } else if (type === 'matching') {
      const correctMap: Record<string, string> = {};
      matchingPairs.forEach((p) => {
        correctMap[p.id] = p.right;
      });
      results.push({
        type,
        prompt,
        imageUrl,
        topic,
        difficulty,
        points,
        matchingPairs,
        correctAnswer: correctMap,
        rubric,
      });
    } else {
      results.push({
        type: 'essay',
        prompt,
        imageUrl,
        topic,
        difficulty,
        points,
        correctAnswer: '',
        rubric,
      });
    }
  }

  return results;
}

export interface WordParseResult {
  questions: Array<Partial<Question>>;
  equationCount: number;
  imageCount: number;
  warnings: string[];
}

export async function parseWordQuestionsDocx(file: File): Promise<WordParseResult> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Berkas .docx tidak memiliki word/document.xml yang valid.');
  }

  const warnings: string[] = [];
  const mediaMap = await extractMediaDataUrlsByRelId(zip, warnings);
  const xmlText = await docXmlFile.async('string');
  const lines = extractLinesFromDocxXml(xmlText, mediaMap);
  const questions = parseLinesIntoQuestions(lines);

  let equationCount = 0;
  let imageCount = 0;
  const mathRegex = /\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\\])+?(?<!\s)\$/g;

  questions.forEach((q, idx) => {
    if (q.imageUrl) imageCount++;
    const chunks: string[] = [q.prompt || '', q.rubric || ''];
    if (q.options) q.options.forEach((o) => chunks.push(o.text));
    if (q.statements) q.statements.forEach((s) => chunks.push(s.text));
    if (q.matchingPairs) q.matchingPairs.forEach((m) => chunks.push(m.left, m.right));
    for (const c of chunks) {
      const matches = c.match(mathRegex);
      if (matches) equationCount += matches.length;
    }
    if (
      (q.type === 'single_choice' || q.type === 'complex_choice') &&
      (!q.options || q.options.length < 2)
    ) {
      warnings.push(`Soal #${idx + 1} memiliki kurang dari 2 pilihan jawaban.`);
    }
  });

  return { questions, equationCount, imageCount, warnings };
}

// ==========================================
// LaTeX -> Word OMML (<m:oMath>) & Native Image Serializer
// ==========================================
function readBalancedGroup(src: string, start: number): { content: string; nextIdx: number } {
  if (src[start] !== '{') {
    return { content: src[start] || '', nextIdx: start + 1 };
  }
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), nextIdx: i + 1 };
      }
    }
    i++;
  }
  return { content: src.slice(start + 1), nextIdx: src.length };
}

function ommlRun(text: string): string {
  if (!text) return '';
  return `<m:r><m:t xml:space="preserve">${xmlEscape(text)}</m:t></m:r>`;
}

function latexToOmmlInner(latex: string): string {
  const s = latex
    .replace(/\\pm/g, '±')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\ne/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\pi/g, 'π')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\theta/g, 'θ')
    .replace(/\\cdot/g, '·')
    .replace(/\\left|\\right/g, '');

  let out = '';
  let i = 0;
  let buf = '';

  const flushBuf = () => {
    if (buf) {
      out += ommlRun(buf);
      buf = '';
    }
  };

  while (i < s.length) {
    if (s.startsWith('\\frac', i)) {
      flushBuf();
      i += 5;
      while (s[i] === ' ') i++;
      const num = readBalancedGroup(s, i);
      i = num.nextIdx;
      while (s[i] === ' ') i++;
      const den = readBalancedGroup(s, i);
      i = den.nextIdx;
      out += `<m:f><m:num>${latexToOmmlInner(num.content)}</m:num><m:den>${latexToOmmlInner(den.content)}</m:den></m:f>`;
      continue;
    }

    if (s.startsWith('\\sqrt', i)) {
      flushBuf();
      i += 5;
      let deg = '';
      if (s[i] === '[') {
        const closeBracket = s.indexOf(']', i + 1);
        if (closeBracket > i) {
          deg = s.slice(i + 1, closeBracket);
          i = closeBracket + 1;
        }
      }
      while (s[i] === ' ') i++;
      const rad = readBalancedGroup(s, i);
      i = rad.nextIdx;
      out += `<m:rad><m:radPr>${deg ? '' : '<m:degHide m:val="1"/>'}</m:radPr><m:deg>${deg ? latexToOmmlInner(deg) : ''}</m:deg><m:e>${latexToOmmlInner(rad.content)}</m:e></m:rad>`;
      continue;
    }

    if ((s[i] === '^' || s[i] === '_') && i > 0) {
      const isSup = s[i] === '^';
      let baseChar = '';
      if (buf.length > 0) {
        baseChar = buf.slice(-1);
        buf = buf.slice(0, -1);
      }
      flushBuf();
      const grp = readBalancedGroup(s, i + 1);
      i = grp.nextIdx;
      const baseXml = ommlRun(baseChar || ' ');
      if (isSup) {
        out += `<m:sSup><m:e>${baseXml}</m:e><m:sup>${latexToOmmlInner(grp.content)}</m:sup></m:sSup>`;
      } else {
        out += `<m:sSub><m:e>${baseXml}</m:e><m:sub>${latexToOmmlInner(grp.content)}</m:sub></m:sSub>`;
      }
      continue;
    }

    buf += s[i];
    i++;
  }

  flushBuf();
  return out;
}

function textToWordParagraphXml(text: string, bold = false): string {
  const pattern = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\\])+?(?<!\s)\$)/g;
  let lastIdx = 0;
  let inner = '';
  let m: RegExpExecArray | null;

  const makeRun = (chunk: string) => {
    if (!chunk) return '';
    const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
    return `<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(chunk)}</w:t></w:r>`;
  };

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > lastIdx) {
      inner += makeRun(text.slice(lastIdx, m.index));
    }
    const token = m[0];
    const latex = token.startsWith('$$') ? token.slice(2, -2).trim() : token.slice(1, -1).trim();
    inner += `<m:oMath>${latexToOmmlInner(latex)}</m:oMath>`;
    lastIdx = pattern.lastIndex;
  }

  if (lastIdx < text.length) {
    inner += makeRun(text.slice(lastIdx));
  }

  return `<w:p>${inner}</w:p>`;
}

interface EmbeddedImageAsset {
  rId: string;
  filename: string;
  ext: string;
  bytes: Uint8Array;
  widthEmu: number;
  heightEmu: number;
  docPrId: number;
}

function imageParagraphXml(asset: EmbeddedImageAsset): string {
  return `<w:p>
    <w:r>
      <w:drawing>
        <wp:inline distT="0" distB="0" distL="0" distR="0">
          <wp:extent cx="${asset.widthEmu}" cy="${asset.heightEmu}"/>
          <wp:docPr id="${asset.docPrId}" name="${xmlEscape(asset.filename)}"/>
          <wp:cNvGraphicFramePr>
            <a:graphicFrameLocks xmlns:a="${A_NS}" noChangeAspect="1"/>
          </wp:cNvGraphicFramePr>
          <a:graphic xmlns:a="${A_NS}">
            <a:graphicData uri="${PIC_NS}">
              <pic:pic xmlns:pic="${PIC_NS}">
                <pic:nvPicPr>
                  <pic:cNvPr id="${asset.docPrId}" name="${xmlEscape(asset.filename)}"/>
                  <pic:cNvPicPr/>
                </pic:nvPicPr>
                <pic:blipFill>
                  <a:blip r:embed="${asset.rId}"/>
                  <a:stretch><a:fillRect/></a:stretch>
                </pic:blipFill>
                <pic:spPr>
                  <a:xfrm>
                    <a:off x="0" y="0"/>
                    <a:ext cx="${asset.widthEmu}" cy="${asset.heightEmu}"/>
                  </a:xfrm>
                  <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                </pic:spPr>
              </pic:pic>
            </a:graphicData>
          </a:graphic>
        </wp:inline>
      </w:drawing>
    </w:r>
  </w:p>`;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function svgUrlToPngBytes(
  svgSrc: string
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const width = Math.max(480, Math.min(1200, (img.naturalWidth || 480) * 2));
          const height = Math.max(260, Math.min(900, (img.naturalHeight || 260) * 2));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const pngDataUrl = canvas.toDataURL('image/png');
          const b64 = pngDataUrl.split(',')[1] || '';
          if (!b64) {
            resolve(null);
            return;
          }
          resolve({ bytes: base64ToUint8Array(b64), ext: 'png' });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = svgSrc;
    } catch {
      resolve(null);
    }
  });
}

async function resolveImageToBytes(
  imageUrl: string
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  try {
    if (/^data:image\/svg\+xml/i.test(imageUrl)) {
      return await svgUrlToPngBytes(imageUrl);
    }

    const dataMatch = imageUrl.match(/^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,(.+)$/i);
    if (dataMatch) {
      return {
        bytes: base64ToUint8Array(dataMatch[2]),
        ext: extensionFromMime(dataMatch[1]),
      };
    }

    if (imageUrl.startsWith('/') || imageUrl.startsWith('https://')) {
      const resp = await fetch(imageUrl);
      if (!resp.ok) return null;
      const mime = resp.headers.get('content-type') || 'image/png';
      if (!mime.startsWith('image/')) return null;
      if (mime.includes('svg')) {
        const svgText = await resp.text();
        const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
        return await svgUrlToPngBytes(svgDataUrl);
      }
      const arr = new Uint8Array(await resp.arrayBuffer());
      return { bytes: arr, ext: extensionFromMime(mime) };
    }
  } catch {
    return null;
  }
  return null;
}

function createSamplePythagorasDiagramDataUrl(): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 440;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    // Draw right triangle ABC
    ctx.beginPath();
    ctx.moveTo(90, 160);
    ctx.lineTo(310, 160);
    ctx.lineTo(90, 42);
    ctx.closePath();
    ctx.fillStyle = '#EFF6FF';
    ctx.fill();
    ctx.strokeStyle = '#0F294D';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Right angle square marker
    ctx.strokeStyle = '#1D4ED8';
    ctx.lineWidth = 2;
    ctx.strokeRect(90, 144, 16, 16);

    ctx.fillStyle = '#0F294D';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('a = 3 cm', 18, 108);
    ctx.fillText('b = 4 cm', 170, 184);
    ctx.fillStyle = '#1D4ED8';
    ctx.fillText('c = ?', 218, 92);
    ctx.fillStyle = '#64748B';
    ctx.font = '12px sans-serif';
    ctx.fillText('Ilustrasi Contoh Gambar Soal (Teorema Pythagoras)', 125, 24);

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

interface DocxParagraphEntry {
  text?: string;
  bold?: boolean;
  imageUrl?: string | null;
}

async function buildAndDownloadDocx(
  entries: DocxParagraphEntry[],
  filename: string
): Promise<void> {
  const imageAssets: EmbeddedImageAsset[] = [];
  const bodyParts: string[] = [];

  for (const entry of entries) {
    if (entry.imageUrl) {
      const resolved = await resolveImageToBytes(entry.imageUrl);
      if (resolved) {
        const idx = imageAssets.length + 1;
        const asset: EmbeddedImageAsset = {
          rId: `rIdImg${idx}`,
          filename: `image${idx}.${resolved.ext}`,
          ext: resolved.ext,
          bytes: resolved.bytes,
          widthEmu: 3_600_000, // ~10 cm wide
          heightEmu: 1_900_000, // ~5.2 cm tall
          docPrId: idx,
        };
        imageAssets.push(asset);
        bodyParts.push(imageParagraphXml(asset));
      }
      continue;
    }

    bodyParts.push(textToWordParagraphXml(entry.text || '', entry.bold));
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:m="${M_NS}" xmlns:r="${R_NS}" xmlns:wp="${WP_NS}" xmlns:a="${A_NS}" xmlns:pic="${PIC_NS}">
  <w:body>
    ${bodyParts.join('\n')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="gif" ContentType="image/gif"/>
  <Default Extension="webp" ContentType="image/webp"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsItems = imageAssets
    .map(
      (img) =>
        `<Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.filename}"/>`
    )
    .join('\n  ');

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${docRelsItems}
</Relationships>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('word/document.xml', documentXml);
  zip.file('word/_rels/document.xml.rels', docRelsXml);

  for (const img of imageAssets) {
    zip.file(`word/media/${img.filename}`, img.bytes);
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportQuestionsToWord(
  exam: { title: string; subject: string; gradeLevel: string; durationMinutes?: number; kkm?: number },
  questions: Question[]
): Promise<void> {
  const entries: DocxParagraphEntry[] = [
    {
      text: `BANK SOAL NISKALA CBT SMP — ${exam.subject.toUpperCase()} (${exam.gradeLevel})`,
      bold: true,
    },
    {
      text: `Paket Soal: ${exam.title}${exam.durationMinutes ? ` | Durasi: ${exam.durationMinutes} menit` : ''}${exam.kkm ? ` | KKM: ${exam.kkm}` : ''}`,
    },
    {
      text: 'Kode Model Soal: PG (Pilihan Ganda), PGK (Pilihan Ganda Kompleks), BS (Benar/Salah), JD (Jodohkan), ES (Esai). Rumus Equation & Gambar tertanam otomatis terbaca saat diimpor ulang.',
    },
    { text: '' },
  ];

  questions.forEach((q, idx) => {
    const modelCode = QUESTION_TYPE_TO_MODEL_CODE[q.type] || 'PG';
    entries.push({ text: `[SOAL ${idx + 1} - ${modelCode}]`, bold: true });
    entries.push({ text: `TIPE: ${modelCode}` });
    entries.push({ text: `TOPIK: ${q.topic}` });
    entries.push({ text: `KESUKARAN: ${q.difficulty}` });
    entries.push({ text: `POIN: ${q.points}` });
    entries.push({ text: `PERTANYAAN: ${q.prompt}` });

    if (q.imageUrl) {
      entries.push({ imageUrl: q.imageUrl });
    }

    if (q.options && q.options.length > 0) {
      q.options.forEach((opt) => {
        entries.push({ text: `${opt.label}. ${opt.text}` });
      });
      const keyStr = Array.isArray(q.correctAnswer)
        ? q.correctAnswer.join(',')
        : String(q.correctAnswer || 'A');
      entries.push({ text: `KUNCI: ${keyStr}` });
    }

    if (q.statements && q.statements.length > 0) {
      const keyMap = (q.correctAnswer || {}) as Record<string, boolean>;
      q.statements.forEach((stmt, si) => {
        const flag = keyMap[stmt.id] ? 'BENAR' : 'SALAH';
        entries.push({ text: `PERNYATAAN ${si + 1}: ${stmt.text} | ${flag}` });
      });
    }

    if (q.matchingPairs && q.matchingPairs.length > 0) {
      q.matchingPairs.forEach((p, pi) => {
        entries.push({ text: `PASANGAN ${pi + 1}: ${p.left} => ${p.right}` });
      });
    }

    if (q.rubric) {
      entries.push({ text: `RUBRIK: ${q.rubric}` });
    }
    entries.push({ text: '' });
  });

  const safeName = exam.subject.replace(/[^a-zA-Z0-9_-]/g, '_');
  await buildAndDownloadDocx(
    entries,
    `Bank_Soal_${safeName}_${new Date().toISOString().slice(0, 10)}.docx`
  );
}

export async function downloadQuestionTemplateWord(): Promise<void> {
  const sampleDiagram = createSamplePythagorasDiagramDataUrl();

  const sampleEntries: DocxParagraphEntry[] = [
    {
      text: 'TEMPLATE IMPOR BANK SOAL WORD (.DOCX) + EQUATION + GAMBAR — NISKALA CBT SMP',
      bold: true,
    },
    {
      text: 'Kode Model Soal Resmi: PG (Pilihan Ganda), PGK (Pilihan Ganda Kompleks), BS (Benar/Salah), JD (Jodohkan), ES (Esai).',
    },
    {
      text: 'Anda dapat menempelkan gambar langsung (Insert -> Pictures) dan rumus (Insert -> Equation) di dalam blok [SOAL N].',
    },
    { text: '' },

    // 1. PG (Pilihan Ganda) + Gambar + Equation
    { text: '[SOAL 1 - PG]', bold: true },
    { text: 'TIPE: PG' },
    { text: 'TOPIK: Teorema Pythagoras' },
    { text: 'KESUKARAN: mudah' },
    { text: 'POIN: 20' },
    {
      text: 'PERTANYAAN: Perhatikan gambar segitiga siku-siku di bawah ini. Jika panjang $a = 3\\text{ cm}$ dan $b = 4\\text{ cm}$, maka panjang sisi miring $c = \\sqrt{a^{2} + b^{2}}$ adalah...',
    },
    ...(sampleDiagram ? [{ imageUrl: sampleDiagram }] : []),
    { text: 'A. $5\\text{ cm}$' },
    { text: 'B. $6\\text{ cm}$' },
    { text: 'C. $7\\text{ cm}$' },
    { text: 'D. $\\sqrt{12}\\text{ cm}$' },
    { text: 'KUNCI: A' },
    { text: '' },

    // 2. PGK (Pilihan Ganda Kompleks)
    { text: '[SOAL 2 - PGK]', bold: true },
    { text: 'TIPE: PGK' },
    { text: 'TOPIK: Energi & Gerak IPA' },
    { text: 'KESUKARAN: sedang' },
    { text: 'POIN: 20' },
    {
      text: 'PERTANYAAN: Pilih semua rumus fisika SMP yang benar di bawah ini (pisahkan kunci dengan koma):',
    },
    { text: 'A. Energi kinetik dirumuskan $E_{k} = \\frac{1}{2} m v^{2}$' },
    { text: 'B. Hukum Ohm dinyatakan sebagai $V = I \\times R$' },
    { text: 'C. Kecepatan rata-rata adalah $v = s \\times t$' },
    { text: 'D. Daya listrik dirumuskan $P = \\frac{W}{t}$' },
    { text: 'KUNCI: A,B,D' },
    { text: '' },

    // 3. BS (Benar / Salah)
    { text: '[SOAL 3 - BS]', bold: true },
    { text: 'TIPE: BS' },
    { text: 'TOPIK: Persamaan Kuadrat' },
    { text: 'KESUKARAN: sedang' },
    { text: 'POIN: 20' },
    {
      text: 'PERTANYAAN: Tentukan apakah setiap pernyataan berikut BENAR atau SALAH terkait persamaan $x^{2} - 5x + 6 = 0$:',
    },
    { text: 'PERNYATAAN 1: Nilai diskriminan $D = b^{2} - 4ac = 1$ | BENAR' },
    { text: 'PERNYATAAN 2: Akar-akar persamaannya adalah $x_{1} = 2$ dan $x_{2} = 3$ | BENAR' },
    { text: 'PERNYATAAN 3: Hasil kali akar-akarnya adalah $-6$ | SALAH' },
    { text: '' },

    // 4. JD (Jodohkan / Menjodohkan)
    { text: '[SOAL 4 - JD]', bold: true },
    { text: 'TIPE: JD' },
    { text: 'TOPIK: Besaran & Satuan SI' },
    { text: 'KESUKARAN: mudah' },
    { text: 'POIN: 20' },
    { text: 'PERTANYAAN: Jodohkan besaran fisika di sebelah kiri dengan satuan SI yang tepat:' },
    { text: 'PASANGAN 1: Gaya ($F$) => Newton (N)' },
    { text: 'PASANGAN 2: Daya Listrik ($P$) => Watt (W)' },
    { text: 'PASANGAN 3: Hambatan Listrik ($R$) => Ohm ($\\Omega$)' },
    { text: '' },

    // 5. ES (Esai / Uraian)
    { text: '[SOAL 5 - ES]', bold: true },
    { text: 'TIPE: ES' },
    { text: 'TOPIK: Usaha dan Energi' },
    { text: 'KESUKARAN: sukar' },
    { text: 'POIN: 20' },
    {
      text: 'PERTANYAAN: Sebuah benda bermassa $m = 2\\text{ kg}$ bergerak dengan kecepatan $v = 6\\text{ m/s}$. Hitunglah energi kinetiknya menggunakan rumus $E_{k} = \\frac{1}{2} m v^{2}$ beserta langkah penyelesaiannya!',
    },
    {
      text: 'RUBRIK: Skor penuh (20 poin) jika menuliskan rumus $E_{k} = \\frac{1}{2}(2)(6^{2}) = 36\\text{ Joule}$ dengan satuan benar.',
    },
  ];

  await buildAndDownloadDocx(sampleEntries, 'Template_Soal_PG_PGK_BS_JD_ES_Niskala_CBT.docx');
}
