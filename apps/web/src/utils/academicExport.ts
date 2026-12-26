import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  UTEST_ATTRIBUTION,
  buildAcademicDefaultSections,
  buildBeforeAfterComparison,
  buildExecutiveDigest,
  computeAdjustedWaldCI,
  computeDescriptiveStats,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
  computeUsabilityMetrics,
  formatMissionObjective,
  getNielsenSeverityMeta,
  getSusInterpretation,
  selectApaReferences,
  type BeforeAfterComparisonResult,
  type MergeableReportBundle,
  type MergedReportOutput,
  type SegmentCrossTabGroup,
  type TaskScenarioRow,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import type { TaskChartDatum } from '../components/ReportCharts.js';
import type { AcademicPdfSections } from './academicPdf.js';
import {
  HINT_LABEL,
  fmtDec,
  formatMissionStatusLabel,
  formatOffsetMs,
  parseAcademicAuthors,
  type AcademicReportMeta,
  type PrintAnalyticsData,
  type PrintReportData,
  type ReportFormatMode,
  type ReportMarginPreset,
  type ReportTaskVisual,
} from './academicReportMeta.js';
import {
  renderBeforeAfterChartPng,
  renderHeatmapVisualPng,
  renderLogoDataUrlToPng,
  renderSusDiagnosticsChartPng,
  renderSusRulerChartPng,
  renderTaskDurationChartPng,
  renderTaskSuccessChartPng,
  type RenderedChartPng,
} from './reportChartImages.js';

// =========================================================================
// Strict OOXML Word (.docx) + Minimal Zero-Dependency ZIP (STORE) Builder
// Valid in Microsoft Word, Google Docs, WPS Office, and LibreOffice Writer.
// =========================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function buildZipStore(files: { name: string; content: string | Uint8Array }[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encodeUtf8(file.name);
    const dataBytes =
      typeof file.content === 'string' ? encodeUtf8(file.content) : file.content;
    const sum = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory header signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Strips XML 1.0 illegal control characters & lone UTF-16 surrogates before escaping,
 * preventing Microsoft Word / LibreOffice from rejecting or truncating document.xml.
 */
function stripIllegalXmlChars(raw: string): string {
  const s = String(raw ?? '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += s[i];
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      }
    }
  }
  return out;
}

function escapeXml(raw: string): string {
  return stripIllegalXmlChars(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mdCell(raw: string): string {
  return stripIllegalXmlChars(raw)
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

type CellAlign = 'left' | 'center' | 'right';

interface DocRichSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

interface DocBlockCoverTitle {
  type: 'coverTitle';
  text: string;
}

interface DocBlockHeading {
  type: 'heading';
  level: 1 | 2 | 3 | 4;
  text: string;
  center?: boolean;
  italic?: boolean;
  indentTwips?: number;
  spaceBefore?: number;
  pageBreakBefore?: boolean;
  bookmarkName?: string;
  excludeFromToc?: boolean;
}

interface DocBlockParagraph {
  type: 'paragraph';
  text: string;
  boldPrefix?: string;
  richSegments?: DocRichSegment[];
  bold?: boolean;
  italic?: boolean;
  center?: boolean;
  justify?: boolean;
  indent?: boolean;
  leftIndentTwips?: number;
  hangingIndentTwips?: number;
  sizeHalfPt?: number;
  colorHex?: string;
  spaceBefore?: number;
  spaceAfter?: number;
  keepNext?: boolean;
  pageBreakBefore?: boolean;
  bookmarkName?: string;
}

interface DocBlockTocEntry {
  type: 'tocEntry';
  label: string;
  boldPrefix?: string;
  targetBookmark: string;
  fallbackPage: string;
  level: 0 | 1 | 2 | 3;
  bold?: boolean;
  spaceAfter?: number;
}

interface DocBlockBullet {
  type: 'bullet';
  text: string;
  marker?: string;
  boldPrefix?: string;
  leftIndentTwips?: number;
}

interface DocBlockCallout {
  type: 'callout';
  title?: string;
  text: string;
  accentHex?: string;
  fillHex?: string;
}

interface DocBlockTable {
  type: 'table';
  caption?: string;
  footnote?: string;
  bookmarkName?: string;
  headers: string[];
  rows: string[][];
  colWeights?: number[];
  colAligns?: CellAlign[];
  boldLastRow?: boolean;
  susColIndex?: number;
  fontSizeHalfPt?: number;
  borderless?: boolean;
  hideHeader?: boolean;
  widthPct?: number;
  centerTable?: boolean;
  keepTogether?: boolean;
}

interface DocBlockPageBreak {
  type: 'pageBreak';
}

interface DocBlockSectionBreak {
  type: 'sectionBreak';
  prevSection: 'cover' | 'frontMatter';
}

interface DocBlockImage {
  type: 'image';
  png: RenderedChartPng;
  caption?: string;
  bookmarkName?: string;
  alt?: string;
  maxWidthPct?: number;
  maxHeightInches?: number;
  spaceBefore?: number;
}

type DocBlock =
  | DocBlockCoverTitle
  | DocBlockHeading
  | DocBlockParagraph
  | DocBlockTocEntry
  | DocBlockBullet
  | DocBlockCallout
  | DocBlockTable
  | DocBlockImage
  | DocBlockPageBreak
  | DocBlockSectionBreak;

function susCellFillHex(cellText: string, isSummary: boolean): string | null {
  if (isSummary) return 'F4F4F5';
  const num = Number(cellText.replace(',', '.').split(' ')[0]);
  if (!Number.isFinite(num)) return null;
  if (num > 70) return 'ECFDF5';
  if (num >= 50) return 'FEF9C3';
  return 'FFE4E6';
}

function computeProportionalColWidths(
  colCount: number,
  usableTwips: number,
  colWeights?: number[],
): number[] {
  const count = Math.max(1, colCount);
  const weights =
    colWeights && colWeights.length === count
      ? colWeights.map((w) => Math.max(0.5, w))
      : Array.from({ length: count }, () => 1);
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.max(260, Math.floor((w / sum) * usableTwips)));
  const allocated = widths.reduce((a, b) => a + b, 0);
  const diff = usableTwips - allocated;
  if (diff !== 0) {
    // Distribute remainder onto the widest column so total equals usableTwips exactly
    let widestIdx = 0;
    for (let i = 1; i < widths.length; i++) {
      if (widths[i] > widths[widestIdx]) widestIdx = i;
    }
    widths[widestIdx] = Math.max(260, widths[widestIdx] + diff);
  }
  return widths;
}

function renderBlocksToMarkdown(blocks: DocBlock[]): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === 'pageBreak' || b.type === 'sectionBreak') {
      lines.push('', '---', '');
    } else if (b.type === 'coverTitle') {
      lines.push(`# ${b.text.replace(/\n/g, ' ')}`, '');
    } else if (b.type === 'heading') {
      lines.push(`${'#'.repeat(b.level)} ${b.text}`, '');
    } else if (b.type === 'tocEntry') {
      const indent = '  '.repeat(b.level);
      const label = b.boldPrefix ? `**${b.boldPrefix}** ${b.label}` : b.bold ? `**${b.label}**` : b.label;
      lines.push(`${indent}- ${label} ...... ${b.fallbackPage}`);
    } else if (b.type === 'paragraph') {
      if (b.boldPrefix) {
        lines.push(`**${b.boldPrefix}** ${b.text}`, '');
      } else {
        const text = b.bold ? `**${b.text}**` : b.italic ? `*${b.text}*` : b.text;
        lines.push(text, '');
      }
    } else if (b.type === 'bullet') {
      const prefix = b.marker ? `${b.marker} ` : '- ';
      const body = b.boldPrefix ? `**${b.boldPrefix}** ${b.text}` : b.text;
      lines.push(`${prefix}${body}`);
    } else if (b.type === 'callout') {
      if (b.title) lines.push(`> **${b.title}**`);
      for (const ln of b.text.split('\n')) {
        lines.push(`> ${ln}`);
      }
      lines.push('');
    } else if (b.type === 'image') {
      if (b.caption) lines.push(`*[${b.caption}]*`, '');
    } else if (b.type === 'table') {
      if (b.borderless && b.hideHeader) {
        for (const row of b.rows) {
          lines.push(row.filter(Boolean).join(' '));
        }
        lines.push('');
        continue;
      }
      if (b.caption) lines.push(`**${b.caption}**`, '');
      lines.push(`| ${b.headers.map(mdCell).join(' | ')} |`);
      lines.push(`| ${b.headers.map(() => '---').join(' | ')} |`);
      b.rows.forEach((row, idx) => {
        const isLastBold = Boolean(b.boldLastRow && idx === b.rows.length - 1);
        const normalized = Array.from({ length: b.headers.length }, (_, cIdx) => row[cIdx] ?? '');
        const formatted = normalized.map((cell) => {
          const clean = mdCell(cell);
          return isLastBold && clean ? `**${clean}**` : clean;
        });
        lines.push(`| ${formatted.join(' | ')} |`);
      });
      if (b.footnote) lines.push('', `*${b.footnote}*`);
      lines.push('');
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

interface DocxRenderOptions {
  marginPreset?: ReportMarginPreset;
  fontFamily?: string;
  hasCoverPage?: boolean;
  footerLeftText?: string;
  documentTitle?: string;
}

function toRomanLower(num: number): string {
  const n = Math.max(1, Math.floor(num));
  const vals: [number, string][] = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ];
  let rem = n;
  let out = '';
  for (const [v, sym] of vals) {
    while (rem >= v) {
      out += sym;
      rem -= v;
    }
  }
  return out;
}

function formatViewportLabel(bucket: string): string {
  const clean = (bucket || '').trim().toLowerCase();
  if (clean === 'desktop') return 'Desktop';
  if (clean === 'mobile') return 'Mobile';
  if (clean === 'tablet') return 'Tablet';
  return bucket ? bucket.charAt(0).toUpperCase() + bucket.slice(1) : '-';
}

function parseApaCitationSegments(citation: string): DocRichSegment[] {
  // Exact italic targets per APA 7th Edition while preserving every character verbatim.
  const italicTargets = [
    'UTest: Platform unmoderated web dan prototype usability testing',
    'UTest: Platform Unmoderated Web & Prototype Usability Testing',
    'International Journal of Human-Computer Interaction, 24',
    'Journal of Usability Studies, 4',
    'Usability evaluation in industry',
    'Psychometrika, 16',
    'Ergonomics of human-system interaction — Part 11: Usability: Definitions and concepts',
    'Software engineering — Software product Quality Requirements and Evaluation (SQuaRE) — Common Industry Format (CIF) for usability test reports',
    'Human Centered Design',
    'Severity ratings for usability problems',
    'Quantifying the user experience: Practical statistics for user research',
  ];

  const lower = citation.toLowerCase();
  for (const target of italicTargets) {
    const idx = lower.indexOf(target.toLowerCase());
    if (idx >= 0) {
      const segs: DocRichSegment[] = [];
      if (idx > 0) segs.push({ text: citation.slice(0, idx) });
      segs.push({ text: citation.slice(idx, idx + target.length), italic: true });
      const rest = citation.slice(idx + target.length);
      if (rest) segs.push({ text: rest });
      return segs;
    }
  }
  return [{ text: citation }];
}

function renderBlocksToDocxBytes(
  blocks: DocBlock[],
  marginOrOpts: ReportMarginPreset | DocxRenderOptions = 'standard',
): Uint8Array {
  const opts: DocxRenderOptions =
    typeof marginOrOpts === 'string' ? { marginPreset: marginOrOpts } : marginOrOpts;
  const marginPreset = opts.marginPreset ?? 'standard';
  const fontFamily = opts.fontFamily ?? 'Times New Roman';
  const hasCoverPage = opts.hasCoverPage === true;
  const footerLeftText = opts.footerLeftText ?? '';
  const documentTitle = opts.documentTitle ?? 'Laporan Evaluasi Usability UTest';

  const bodyXml: string[] = [];
  const mediaFiles: { name: string; content: Uint8Array; rId: string }[] = [];
  let nextDrawingId = 1;
  let nextBookmarkId = 1;
  let hasSectionBreak = false;

  const isKampus = marginPreset === 'kampus_4433';
  const pgMar = isKampus
    ? { top: 2268, right: 1701, bottom: 1701, left: 2268 } // 4-4-3-3 cm
    : { top: 1134, right: 1134, bottom: 1134, left: 1134 }; // 2 cm standard
  const usableTwips = 11906 - pgMar.left - pgMar.right;
  const maxImgWidthEmu = Math.round((usableTwips / 1440) * 914400);
  const langXml = '<w:lang w:val="id-ID" w:eastAsia="id-ID" w:bidi="ar-SA"/>';
  const pgSzMarXml = `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${pgMar.top}" w:right="${pgMar.right}" w:bottom="${pgMar.bottom}" w:left="${pgMar.left}" w:header="708" w:footer="708"/>`;

  const buildRPr = (runOpts?: {
    bold?: boolean;
    italic?: boolean;
    sizeHalfPt?: number;
    colorHex?: string;
    noUnderline?: boolean;
  }) => {
    // Strict ECMA-376 CT_RPr element order: rFonts, b, i, color, sz, szCs, u, lang
    const parts = [
      `<w:rFonts w:ascii="${fontFamily}" w:hAnsi="${fontFamily}" w:cs="${fontFamily}"/>`,
      runOpts?.bold ? '<w:b/><w:bCs/>' : '',
      runOpts?.italic ? '<w:i/><w:iCs/>' : '',
      `<w:color w:val="${runOpts?.colorHex ?? '111827'}"/>`,
      runOpts?.sizeHalfPt
        ? `<w:sz w:val="${runOpts.sizeHalfPt}"/><w:szCs w:val="${runOpts.sizeHalfPt}"/>`
        : '',
      runOpts?.noUnderline ? '<w:u w:val="none"/>' : '',
      langXml,
    ];
    return `<w:rPr>${parts.filter(Boolean).join('')}</w:rPr>`;
  };

  const xmlTextRuns = (
    text: string,
    runOpts?: {
      bold?: boolean;
      italic?: boolean;
      sizeHalfPt?: number;
      colorHex?: string;
      noUnderline?: boolean;
    },
  ) => {
    const rPr = buildRPr(runOpts);
    const lines = String(text ?? '').split(/\r?\n/);
    return lines
      .map(
        (ln, i) =>
          `<w:r>${rPr}${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(ln)}</w:t></w:r>`,
      )
      .join('');
  };

  // Strict ECMA-376 CT_PPr order: pStyle, keepNext, keepLines, pageBreakBefore, tabs, spacing, ind, jc, sectPr
  const buildPPr = (p: {
    styleId?: string;
    keepNext?: boolean;
    keepLines?: boolean;
    pageBreakBefore?: boolean;
    tabsXml?: string;
    spacingXml?: string;
    indXml?: string;
    jc?: 'left' | 'center' | 'right' | 'both';
    sectPrXml?: string;
  }) => {
    const parts = [
      p.styleId ? `<w:pStyle w:val="${p.styleId}"/>` : '',
      p.keepNext ? '<w:keepNext/>' : '',
      p.keepLines ? '<w:keepLines/>' : '',
      p.pageBreakBefore ? '<w:pageBreakBefore/>' : '',
      p.tabsXml ?? '',
      p.spacingXml ?? '',
      p.indXml ?? '',
      p.jc ? `<w:jc w:val="${p.jc}"/>` : '',
      p.sectPrXml ?? '',
    ];
    return `<w:pPr>${parts.filter(Boolean).join('')}</w:pPr>`;
  };

  const wrapBookmark = (bmName: string | undefined, innerXml: string): string => {
    if (!bmName) return innerXml;
    const id = nextBookmarkId++;
    const safeName = bmName.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
    return `<w:bookmarkStart w:id="${id}" w:name="${safeName}"/>${innerXml}<w:bookmarkEnd w:id="${id}"/>`;
  };

  const attachSectionBreak = (sectPrXml: string) => {
    hasSectionBreak = true;
    const lastIdx = bodyXml.length - 1;
    if (lastIdx >= 0) {
      const last = bodyXml[lastIdx];
      if (last.startsWith('<w:p>') && last.endsWith('</w:p>') && !last.includes('<w:sectPr>')) {
        if (last.includes('</w:pPr>')) {
          bodyXml[lastIdx] = last.replace('</w:pPr>', `${sectPrXml}</w:pPr>`);
          return;
        }
        bodyXml[lastIdx] = last.replace('<w:p>', `<w:p><w:pPr>${sectPrXml}</w:pPr>`);
        return;
      }
    }
    bodyXml.push(
      `<w:p>${buildPPr({
        spacingXml: '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>',
        sectPrXml,
      })}</w:p>`,
    );
  };

  const makePagerefFieldXml = (
    targetBookmark: string,
    fallbackPage: string,
    bold: boolean,
    sizeHalfPt: number,
  ): string => {
    const safeTarget = targetBookmark.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
    const rPr = buildRPr({ bold, sizeHalfPt, colorHex: '111827', noUnderline: true });
    return (
      `<w:r>${rPr}<w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>` +
      `<w:r>${rPr}<w:instrText xml:space="preserve"> PAGEREF ${safeTarget} \\* MERGEFORMAT </w:instrText></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>` +
      `<w:r>${rPr}<w:t>${escapeXml(fallbackPage)}</w:t></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`
    );
  };

  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      bodyXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    } else if (b.type === 'sectionBreak') {
      if (b.prevSection === 'cover') {
        // Section 1 (Cover): empty footer, no page number
        attachSectionBreak(
          `<w:sectPr><w:footerReference w:type="default" r:id="rIdFtrFirst"/>${pgSzMarXml}</w:sectPr>`,
        );
      } else {
        // Section 2 (Front Matter): starts on nextPage after Cover, lowerRoman i, ii, iii...
        attachSectionBreak(
          `<w:sectPr><w:footerReference w:type="default" r:id="rIdFtrDefault"/><w:type w:val="nextPage"/>${pgSzMarXml}<w:pgNumType w:fmt="lowerRoman" w:start="1"/></w:sectPr>`,
        );
      }
    } else if (b.type === 'coverTitle') {
      const pPr = buildPPr({
        styleId: 'CoverTitle',
        spacingXml: '<w:spacing w:before="360" w:after="140" w:line="300" w:lineRule="auto"/>',
        jc: 'center',
      });
      bodyXml.push(`<w:p>${pPr}${xmlTextRuns(b.text, { bold: true, sizeHalfPt: 28 })}</w:p>`);
    } else if (b.type === 'tocEntry') {
      const indentTwips = b.level * 280;
      const sz = 21;
      const pPr = buildPPr({
        styleId: 'TOCEntry',
        tabsXml: `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${usableTwips}"/></w:tabs>`,
        spacingXml: `<w:spacing w:before="0" w:after="${b.spaceAfter ?? 55}" w:line="264" w:lineRule="auto"/>`,
        indXml: `<w:ind w:left="${indentTwips}" w:right="420"/>`,
        jc: 'left',
      });
      const safeAnchor = b.targetBookmark.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
      const labelRuns = b.boldPrefix
        ? xmlTextRuns(`${b.boldPrefix} `, { bold: true, sizeHalfPt: sz, noUnderline: true }) +
          xmlTextRuns(b.label, { bold: false, sizeHalfPt: sz, noUnderline: true })
        : xmlTextRuns(b.label, { bold: b.bold, sizeHalfPt: sz, noUnderline: true });
      const tabRun = `<w:r>${buildRPr({ sizeHalfPt: sz, colorHex: '52525B', noUnderline: true })}<w:tab/></w:r>`;
      const pageRefXml = makePagerefFieldXml(safeAnchor, b.fallbackPage, Boolean(b.bold), sz);
      bodyXml.push(
        `<w:p>${pPr}<w:hyperlink w:anchor="${safeAnchor}" w:history="1">${labelRuns}${tabRun}${pageRefXml}</w:hyperlink></w:p>`,
      );
    } else if (b.type === 'image') {
      if (!b.png || !b.png.bytes || b.png.bytes.length === 0) {
        if (b.caption) {
          const capPPr = buildPPr({
            styleId: 'Caption',
            spacingXml: '<w:spacing w:before="60" w:after="160"/>',
            jc: 'center',
          });
          bodyXml.push(
            `<w:p>${capPPr}${wrapBookmark(b.bookmarkName, xmlTextRuns(b.caption, { bold: true, sizeHalfPt: 19 }))}</w:p>`,
          );
        }
        continue;
      }
      const imgNum = mediaFiles.length + 1;
      const rId = `rIdImg${imgNum}`;
      const docPrId = nextDrawingId++;
      const cNvPrId = nextDrawingId++;
      mediaFiles.push({
        name: `word/media/image${imgNum}.png`,
        content: b.png.bytes,
        rId,
      });
      const aspect = Math.max(0.05, b.png.height / Math.max(1, b.png.width));
      const targetMaxW = Math.round(maxImgWidthEmu * Math.max(0.15, Math.min(1, b.maxWidthPct ?? 1)));
      const maxH = Math.round((b.maxHeightInches ?? 4.6) * 914400);
      let cx = targetMaxW;
      let cy = Math.round(cx * aspect);
      if (cy > maxH) {
        cy = maxH;
        cx = Math.round(cy / aspect);
      }
      const descr = escapeXml(b.alt || b.caption || `Gambar ${imgNum}`);
      const imgPPr = buildPPr({
        keepNext: Boolean(b.caption),
        spacingXml: `<w:spacing w:before="${b.spaceBefore ?? 140}" w:after="70"/>`,
        jc: 'center',
      });
      const drawingXml =
        `<w:r><w:drawing>` +
        `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/>` +
        `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
        `<wp:docPr id="${docPrId}" name="Picture ${imgNum}" descr="${descr}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
        `<a:graphic>` +
        `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic>` +
        `<pic:nvPicPr><pic:cNvPr id="${cNvPrId}" name="image${imgNum}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
      bodyXml.push(`<w:p>${imgPPr}${wrapBookmark(b.bookmarkName, drawingXml)}</w:p>`);
      if (b.caption) {
        const capPPr = buildPPr({
          styleId: 'Caption',
          spacingXml: '<w:spacing w:before="30" w:after="200"/>',
          jc: 'center',
        });
        bodyXml.push(
          `<w:p>${capPPr}${xmlTextRuns(b.caption, { bold: true, sizeHalfPt: 19 })}</w:p>`,
        );
      }
    } else if (b.type === 'heading') {
      const styleId =
        b.level === 1
          ? 'Heading1'
          : b.level === 2
            ? 'Heading2'
            : b.level === 3
              ? 'Heading3'
              : 'Heading4';
      const sz = b.level === 1 ? 26 : b.level === 2 ? 24 : b.level === 3 ? 22 : 21;
      const before =
        b.spaceBefore ?? (b.pageBreakBefore ? 0 : b.level === 1 ? 260 : b.level === 2 ? 220 : 160);
      const after = b.level === 1 ? 140 : 100;
      const pPr = buildPPr({
        styleId,
        keepNext: true,
        keepLines: true,
        pageBreakBefore: b.pageBreakBefore,
        spacingXml: `<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/>`,
        indXml: b.indentTwips ? `<w:ind w:left="${b.indentTwips}"/>` : undefined,
        jc: b.center ? 'center' : 'left',
      });
      bodyXml.push(
        `<w:p>${pPr}${wrapBookmark(
          b.bookmarkName,
          xmlTextRuns(b.text, { bold: true, italic: b.italic, sizeHalfPt: sz }),
        )}</w:p>`,
      );
    } else if (b.type === 'paragraph') {
      const jc: 'left' | 'center' | 'both' = b.center
        ? 'center'
        : b.justify === false
          ? 'left'
          : 'both';
      const indAttrs: string[] = [];
      if (b.leftIndentTwips) indAttrs.push(`w:left="${b.leftIndentTwips}"`);
      if (b.hangingIndentTwips) indAttrs.push(`w:hanging="${b.hangingIndentTwips}"`);
      else if (b.indent) indAttrs.push('w:firstLine="560"');
      const indXml = indAttrs.length > 0 ? `<w:ind ${indAttrs.join(' ')}/>` : undefined;
      const spBefore = b.spaceBefore ? ` w:before="${b.spaceBefore}"` : '';
      const spAfter = b.spaceAfter ?? 110;
      const sz = b.sizeHalfPt ?? 22;

      if (b.richSegments && b.richSegments.length > 0) {
        const pPr = buildPPr({
          keepNext: b.keepNext,
          pageBreakBefore: b.pageBreakBefore,
          spacingXml: `<w:spacing${spBefore} w:after="${spAfter}" w:line="276" w:lineRule="auto"/>`,
          indXml,
          jc,
        });
        const segRuns = b.richSegments
          .map((seg) =>
            xmlTextRuns(seg.text, {
              bold: seg.bold ?? b.bold,
              italic: seg.italic ?? b.italic,
              sizeHalfPt: sz,
              colorHex: b.colorHex,
            }),
          )
          .join('');
        bodyXml.push(`<w:p>${pPr}${wrapBookmark(b.bookmarkName, segRuns)}</w:p>`);
      } else {
        const chunks = b.text.split(/\n\s*\n/);
        chunks.forEach((para, pIdx) => {
          const trimmed = para.trim();
          if (!trimmed) return;
          const pPr = buildPPr({
            keepNext: Boolean(b.keepNext && pIdx === chunks.length - 1),
            pageBreakBefore: Boolean(b.pageBreakBefore && pIdx === 0),
            spacingXml: `<w:spacing${pIdx === 0 ? spBefore : ''} w:after="${spAfter}" w:line="276" w:lineRule="auto"/>`,
            indXml,
            jc,
          });
          const runs =
            pIdx === 0 && b.boldPrefix
              ? xmlTextRuns(`${b.boldPrefix} `, { bold: true, sizeHalfPt: sz, colorHex: b.colorHex }) +
                xmlTextRuns(trimmed, {
                  bold: b.bold,
                  italic: b.italic,
                  sizeHalfPt: sz,
                  colorHex: b.colorHex,
                })
              : xmlTextRuns(trimmed, {
                  bold: b.bold,
                  italic: b.italic,
                  sizeHalfPt: sz,
                  colorHex: b.colorHex,
                });
          bodyXml.push(`<w:p>${pPr}${pIdx === 0 ? wrapBookmark(b.bookmarkName, runs) : runs}</w:p>`);
        });
      }
    } else if (b.type === 'bullet') {
      const left = b.leftIndentTwips ?? 540;
      const marker = b.marker ?? '•';
      const runs = b.boldPrefix
        ? xmlTextRuns(`${marker}  ${b.boldPrefix} `, { bold: true, sizeHalfPt: 21 }) +
          xmlTextRuns(b.text, { sizeHalfPt: 21 })
        : xmlTextRuns(`${marker}  ${b.text}`, { sizeHalfPt: 21 });
      const pPr = buildPPr({
        spacingXml: '<w:spacing w:before="0" w:after="65" w:line="264" w:lineRule="auto"/>',
        indXml: `<w:ind w:left="${left}" w:hanging="260"/>`,
        jc: 'left',
      });
      bodyXml.push(`<w:p>${pPr}${runs}</w:p>`);
    } else if (b.type === 'callout') {
      const accent = b.accentHex ?? '18181B';
      const fill = b.fillHex ?? 'F8FAFC';
      const borders =
        '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
        `<w:left w:val="single" w:sz="18" w:space="0" w:color="${accent}"/>` +
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="D4D4D8"/>' +
        '<w:insideH w:val="none"/><w:insideV w:val="none"/>' +
        '</w:tblBorders>';
      const innerParas: string[] = [];
      if (b.title) {
        innerParas.push(
          `<w:p>${buildPPr({ spacingXml: '<w:spacing w:after="60"/>' })}${xmlTextRuns(b.title, { bold: true, sizeHalfPt: 21, colorHex: '111827' })}</w:p>`,
        );
      }
      innerParas.push(
        `<w:p>${buildPPr({ spacingXml: '<w:spacing w:after="0" w:line="264" w:lineRule="auto"/>' })}${xmlTextRuns(b.text, { sizeHalfPt: 19, colorHex: '27272A' })}</w:p>`,
      );
      bodyXml.push(
        `<w:tbl><w:tblPr><w:tblW w:w="${usableTwips}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/>` +
          `<w:tblCellMar><w:top w:w="110" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="110" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar>` +
          `</w:tblPr><w:tblGrid><w:gridCol w:w="${usableTwips}"/></w:tblGrid>` +
          `<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${usableTwips}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr>` +
          `${innerParas.join('')}</w:tc></w:tr></w:tbl>` +
          `<w:p>${buildPPr({ spacingXml: '<w:spacing w:before="0" w:after="100" w:line="100" w:lineRule="exact"/>' })}</w:p>`,
      );
    } else if (b.type === 'table') {
      const colCount = Math.max(1, b.headers.length);
      const tblTwips = b.widthPct
        ? Math.max(2400, Math.round(usableTwips * Math.max(0.3, Math.min(1, b.widthPct))))
        : usableTwips;
      const colWidths = computeProportionalColWidths(colCount, tblTwips, b.colWeights);
      const cellFontSz = b.fontSizeHalfPt ?? (colCount >= 14 ? 14 : colCount >= 9 ? 16 : 18);
      const cellPadLR = b.borderless ? 45 : colCount >= 14 ? 28 : colCount >= 9 ? 48 : 80;
      const cellPadTB = b.borderless ? 45 : 65;

      // Render table caption ABOVE the table (standard Indonesian/APA academic convention)
      // glued to the table header with keepNext + bookmark!
      if (b.caption) {
        const capPPr = buildPPr({
          styleId: 'Caption',
          keepNext: true,
          keepLines: true,
          spacingXml: '<w:spacing w:before="180" w:after="70" w:line="252" w:lineRule="auto"/>',
          jc: 'center',
        });
        bodyXml.push(
          `<w:p>${capPPr}${wrapBookmark(b.bookmarkName, xmlTextRuns(b.caption, { bold: true, sizeHalfPt: 19 }))}</w:p>`,
        );
      }

      // Crisp 1pt outer frame + 0.5pt inner grid prevents vanishing top borders in Word
      const borders = b.borderless
        ? '<w:tblBorders>' +
          '<w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/>' +
          '<w:insideH w:val="none"/><w:insideV w:val="none"/>' +
          '</w:tblBorders>'
        : '<w:tblBorders>' +
          '<w:top w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '<w:left w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '<w:bottom w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '<w:right w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="52525B"/>' +
          '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="52525B"/>' +
          '</w:tblBorders>';

      const tblJc = b.centerTable ? '<w:jc w:val="center"/>' : '';
      // Strict CT_TblPr order: tblW, jc, tblBorders, tblLayout, tblCellMar
      const tblPr =
        `<w:tblPr><w:tblW w:w="${tblTwips}" w:type="dxa"/>${tblJc}${borders}<w:tblLayout w:type="fixed"/>` +
        `<w:tblCellMar><w:top w:w="${cellPadTB}" w:type="dxa"/><w:left w:w="${cellPadLR}" w:type="dxa"/><w:bottom w:w="${cellPadTB}" w:type="dxa"/><w:right w:w="${cellPadLR}" w:type="dxa"/></w:tblCellMar>` +
        '</w:tblPr>';
      const tblGrid = `<w:tblGrid>${colWidths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;

      const headerTcBorders = b.borderless
        ? ''
        : '<w:tcBorders>' +
          '<w:top w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '<w:bottom w:val="single" w:sz="8" w:space="0" w:color="18181B"/>' +
          '</w:tcBorders>';

      let headerRow = '';
      if (!b.hideHeader) {
        const headerCells = b.headers
          .map(
            (h, cIdx) =>
              `<w:tc><w:tcPr><w:tcW w:w="${colWidths[cIdx]}" w:type="dxa"/>${headerTcBorders}<w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/><w:vAlign w:val="center"/></w:tcPr>` +
              `<w:p>${buildPPr({
                keepNext: true,
                spacingXml: '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>',
                jc: 'center',
              })}${xmlTextRuns(h, { bold: true, sizeHalfPt: cellFontSz })}</w:p></w:tc>`,
          )
          .join('');
        headerRow = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${headerCells}</w:tr>`;
      }

      const safeRows =
        b.rows.length > 0
          ? b.rows
          : [Array.from({ length: colCount }, (_, i) => (i === 0 ? '-' : ''))];

      const keepEntireTable =
        !b.borderless && (b.keepTogether !== undefined ? b.keepTogether : safeRows.length <= 8);

      const dataRows = safeRows
        .map((row, rIdx) => {
          const isLastRow = rIdx === safeRows.length - 1;
          const isLastBold = Boolean(b.boldLastRow && isLastRow);
          // Prevent 1-row orphan starts/tails & keep compact tables + footnotes together
          const keepNextRow =
            (isLastRow && Boolean(b.footnote)) ||
            (!isLastRow &&
              (keepEntireTable ||
                rIdx === 0 ||
                (safeRows.length >= 3 && rIdx === safeRows.length - 2)));

          const cells = Array.from({ length: colCount }, (_, cIdx) => {
            const cell = row[cIdx] ?? '';
            const tint =
              !b.borderless && b.susColIndex === cIdx
                ? susCellFillHex(cell, isLastBold)
                : !b.borderless && isLastBold
                  ? 'F4F4F5'
                  : null;
            const shd = tint ? `<w:shd w:val="clear" w:color="auto" w:fill="${tint}"/>` : '';
            // Explicit >=0.75pt (sz=6) cell borders on shaded body cells prevent Word's fill overdraw from hiding gridlines
            const cellTcBorders =
              !b.borderless && tint
                ? '<w:tcBorders>' +
                  `<w:top w:val="single" w:sz="6" w:space="0" w:color="${isLastBold ? '27272A' : '52525B'}"/>` +
                  `<w:left w:val="single" w:sz="${cIdx === 0 ? 8 : 6}" w:space="0" w:color="${cIdx === 0 ? '18181B' : '52525B'}"/>` +
                  `<w:bottom w:val="single" w:sz="${isLastRow ? 8 : 6}" w:space="0" w:color="${isLastRow ? '18181B' : '52525B'}"/>` +
                  `<w:right w:val="single" w:sz="${cIdx === colCount - 1 ? 8 : 6}" w:space="0" w:color="${cIdx === colCount - 1 ? '18181B' : '52525B'}"/>` +
                  '</w:tcBorders>'
                : '';
            const trimmedCell = cell.trim();
            const align: CellAlign =
              trimmedCell === '-' || trimmedCell === '—'
                ? 'center'
                : (b.colAligns?.[cIdx] ?? 'left');
            const boldCell = isLastBold || (b.borderless && b.hideHeader);
            return (
              `<w:tc><w:tcPr><w:tcW w:w="${colWidths[cIdx]}" w:type="dxa"/>${cellTcBorders}${shd}<w:vAlign w:val="top"/></w:tcPr>` +
              `<w:p>${buildPPr({
                keepNext: keepNextRow,
                spacingXml: '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>',
                jc: align,
              })}${xmlTextRuns(cell, { bold: boldCell, sizeHalfPt: cellFontSz })}</w:p></w:tc>`
            );
          }).join('');
          return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
        })
        .join('');

      bodyXml.push(`<w:tbl>${tblPr}${tblGrid}${headerRow}${dataRows}</w:tbl>`);
      if (b.footnote) {
        bodyXml.push(
          `<w:p>${buildPPr({
            spacingXml: '<w:spacing w:before="50" w:after="160"/>',
            jc: 'left',
          })}${xmlTextRuns(b.footnote, { italic: true, sizeHalfPt: 17, colorHex: '52525B' })}</w:p>`,
        );
      } else if (!b.borderless) {
        bodyXml.push(
          `<w:p>${buildPPr({
            spacingXml: '<w:spacing w:before="0" w:after="120" w:line="100" w:lineRule="exact"/>',
          })}</w:p>`,
        );
      }
    }
  }

  const pageFieldRuns =
    `<w:r>${buildRPr({ sizeHalfPt: 18, colorHex: '52525B' })}<w:fldChar w:fldCharType="begin"/></w:r>` +
    `<w:r>${buildRPr({ sizeHalfPt: 18, colorHex: '52525B' })}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
    `<w:r>${buildRPr({ sizeHalfPt: 18, colorHex: '52525B' })}<w:fldChar w:fldCharType="separate"/></w:r>` +
    `<w:r>${buildRPr({ sizeHalfPt: 18, colorHex: '52525B' })}<w:t>1</w:t></w:r>` +
    `<w:r>${buildRPr({ sizeHalfPt: 18, colorHex: '52525B' })}<w:fldChar w:fldCharType="end"/></w:r>`;

  const footerXml = footerLeftText
    ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:p>${buildPPr({
        tabsXml: `<w:tabs><w:tab w:val="right" w:pos="${usableTwips}"/></w:tabs>`,
        spacingXml: '<w:spacing w:before="0" w:after="0"/>',
      })}` +
      `${xmlTextRuns(footerLeftText, { sizeHalfPt: 16, colorHex: '71717A' })}` +
      '<w:r><w:tab/></w:r>' +
      `${xmlTextRuns('Hal. ', { sizeHalfPt: 16, colorHex: '52525B' })}${pageFieldRuns}</w:p></w:ftr>`
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:p>${buildPPr({ spacingXml: '<w:spacing w:before="0" w:after="0"/>', jc: 'center' })}${pageFieldRuns}</w:p></w:ftr>`;

  const emptyFooterXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p></w:ftr>';

  // Final body section: when academic 3-section mode is active, starts on nextPage with Arabic 1, 2, 3...
  const finalSectPrXml = hasSectionBreak
    ? `<w:sectPr><w:footerReference w:type="default" r:id="rIdFtrDefault"/><w:type w:val="nextPage"/>${pgSzMarXml}<w:pgNumType w:fmt="decimal" w:start="1"/></w:sectPr>`
    : hasCoverPage
      ? `<w:sectPr><w:footerReference w:type="default" r:id="rIdFtrDefault"/><w:footerReference w:type="first" r:id="rIdFtrFirst"/>${pgSzMarXml}<w:titlePg/></w:sectPr>`
      : `<w:sectPr><w:footerReference w:type="default" r:id="rIdFtrDefault"/>${pgSzMarXml}</w:sectPr>`;

  const needsEmptyFooter = hasCoverPage || hasSectionBreak;

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<w:body>' +
    bodyXml.join('') +
    finalSectPrXml +
    '</w:body></w:document>';

  const settingsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:zoom w:percent="100"/>' +
    '<w:defaultTabStop w:val="720"/>' +
    '<w:characterSpacingControl w:val="doNotCompress"/>' +
    '<w:updateFields w:val="true"/>' +
    '<w:compat>' +
    '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>' +
    '<w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>' +
    '<w:compatSetting w:name="enableOpenTypeKerning" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>' +
    '<w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>' +
    '</w:compat>' +
    '<w:themeFontLang w:val="id-ID" w:eastAsia="id-ID" w:bidi="ar-SA"/>' +
    '</w:settings>';

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const corePropsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(documentTitle)}</dc:title>` +
    `<dc:creator>${escapeXml(UTEST_ATTRIBUTION.platformName)}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>` +
    '</cp:coreProperties>';

  const appPropsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
    `<Application>${escapeXml(UTEST_ATTRIBUTION.platformName)}</Application>` +
    '</Properties>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    (needsEmptyFooter
      ? '<Override PartName="/word/footer2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
      : '') +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
    '</Relationships>';

  const mediaRels = mediaFiles
    .map(
      (m) =>
        `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.name.replace(/^word\//, '')}"/>`,
    )
    .join('');

  const docRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
    '<Relationship Id="rIdFtrDefault" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    (needsEmptyFooter
      ? '<Relationship Id="rIdFtrFirst" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer2.xml"/>'
      : '') +
    mediaRels +
    '</Relationships>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults>' +
    '<w:rPrDefault><w:rPr>' +
    `<w:rFonts w:ascii="${fontFamily}" w:hAnsi="${fontFamily}" w:cs="${fontFamily}"/>` +
    '<w:color w:val="111827"/><w:sz w:val="22"/><w:szCs w:val="22"/>' +
    `${langXml}</w:rPr></w:rPrDefault>` +
    '<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>' +
    `<w:rPr><w:rFonts w:ascii="${fontFamily}" w:hAnsi="${fontFamily}" w:cs="${fontFamily}"/><w:color w:val="111827"/><w:sz w:val="22"/><w:szCs w:val="22"/>${langXml}</w:rPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="CoverTitle"><w:name w:val="Cover Title"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="111827"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="TOCEntry"><w:name w:val="TOC Entry"/><w:basedOn w:val="Normal"/>' +
    '<w:rPr><w:color w:val="111827"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:u w:val="none"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="111827"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="111827"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="111827"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="111827"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:bCs/><w:i/><w:iCs/><w:color w:val="111827"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>' +
    '</w:styles>';

  const zipFiles: { name: string; content: string | Uint8Array }[] = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'docProps/core.xml', content: corePropsXml },
    { name: 'docProps/app.xml', content: appPropsXml },
    { name: 'word/_rels/document.xml.rels', content: docRelsXml },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'word/settings.xml', content: settingsXml },
    { name: 'word/footer1.xml', content: footerXml },
    ...(needsEmptyFooter ? [{ name: 'word/footer2.xml', content: emptyFooterXml }] : []),
    { name: 'word/document.xml', content: documentXml },
    ...mediaFiles.map((m) => ({ name: m.name, content: m.content })),
  ];

  return buildZipStore(zipFiles);
}

// =========================================================================
// Shared Academic Block Helpers (Cover, Front Matter, Metrics, SUS, Stats)
// =========================================================================

function splitCaptionPrefix(caption: string): { boldPrefix?: string; label: string } {
  const m = caption.match(/^((?:Tabel|Gambar)\s+\d+\.)\s+(.+)$/);
  if (m) return { boldPrefix: m[1], label: m[2] };
  return { label: caption };
}

function estimateBodyPageNumbers(
  bodyBlocks: DocBlock[],
  marginPreset: ReportMarginPreset = 'standard',
): Map<string, number> {
  const isKampus = marginPreset === 'kampus_4433';
  const usableH = isKampus ? 842 - 113.4 - 85 - 24 : 842 - 56.7 - 56.7 - 24;
  const charsPerLine = isKampus ? 74 : 90;
  let page = 1;
  let y = 0;
  const pageMap = new Map<string, number>();

  const ensureSpace = (needed: number) => {
    if (y > 0 && y + needed > usableH) {
      page += 1;
      y = 0;
    }
  };

  for (const b of bodyBlocks) {
    if (b.type === 'pageBreak') {
      page += 1;
      y = 0;
      continue;
    }
    if (b.type === 'heading') {
      if (b.pageBreakBefore && y > 0) {
        page += 1;
        y = 0;
      } else {
        ensureSpace(46);
      }
      if (b.bookmarkName) pageMap.set(b.bookmarkName, page);
      y += b.level === 1 ? 30 : 24;
    } else if (b.type === 'paragraph') {
      if (b.pageBreakBefore && y > 0) {
        page += 1;
        y = 0;
      }
      if (b.bookmarkName) pageMap.set(b.bookmarkName, page);
      const chunks = b.text.split(/\n\s*\n/).filter((c) => c.trim().length > 0);
      for (const ch of chunks) {
        const lines = Math.max(1, Math.ceil(ch.length / charsPerLine));
        const h = lines * 14.5 + 7;
        ensureSpace(Math.min(h, 40));
        y += h;
        while (y > usableH) {
          y -= usableH;
          page += 1;
        }
      }
    } else if (b.type === 'bullet') {
      const lines = Math.max(1, Math.ceil((b.text.length + (b.boldPrefix?.length ?? 0)) / (charsPerLine - 6)));
      const h = lines * 13.8 + 4;
      ensureSpace(h);
      y += h;
    } else if (b.type === 'callout') {
      const lines = Math.max(2, Math.ceil(b.text.length / (charsPerLine - 6)) + (b.title ? 1 : 0));
      const h = lines * 14 + 22;
      ensureSpace(h);
      y += h;
    } else if (b.type === 'image') {
      const aspect = Math.max(0.15, b.png.height / Math.max(1, b.png.width));
      const wPt = (isKampus ? 397 : 482) * Math.max(0.2, Math.min(1, b.maxWidthPct ?? 1));
      const hPt = Math.min((b.maxHeightInches ?? 4.6) * 72, wPt * aspect) + (b.caption ? 26 : 12);
      ensureSpace(hPt);
      if (b.bookmarkName) pageMap.set(b.bookmarkName, page);
      y += hPt;
    } else if (b.type === 'table') {
      const rowCount = Math.max(1, b.rows.length);
      const avgRowH = b.headers.length >= 12 ? 15.5 : b.headers.length <= 4 ? 26 : 19;
      const totalH = 24 + rowCount * avgRowH + (b.caption ? 22 : 0) + (b.footnote ? 16 : 8);
      const keepAll = !b.borderless && (b.keepTogether !== undefined ? b.keepTogether : rowCount <= 8);
      if (keepAll && totalH <= usableH * 0.85) {
        ensureSpace(totalH);
      } else {
        ensureSpace(24 + 2 * avgRowH + (b.caption ? 22 : 0));
      }
      if (b.bookmarkName) pageMap.set(b.bookmarkName, page);
      y += totalH;
      while (y > usableH) {
        y -= usableH;
        page += 1;
      }
    }
  }
  return pageMap;
}

function buildFrontMatterBlocks(
  bodyBlocks: DocBlock[],
  marginPreset: ReportMarginPreset = 'standard',
): DocBlock[] {
  // 1. Assign globally unique bookmarks to every TOC heading, captioned table, and captioned figure
  let hIdx = 0;
  let tIdx = 0;
  let fIdx = 0;
  const tocHeadings: DocBlockHeading[] = [];
  const captionedTables: DocBlockTable[] = [];
  const captionedFigures: DocBlockImage[] = [];

  for (const b of bodyBlocks) {
    if (b.type === 'heading' && !b.excludeFromToc) {
      b.bookmarkName = b.bookmarkName || `ut_h_${++hIdx}`;
      tocHeadings.push(b);
    } else if (b.type === 'table' && b.caption) {
      b.bookmarkName = b.bookmarkName || `ut_t_${++tIdx}`;
      captionedTables.push(b);
    } else if (b.type === 'image' && b.caption) {
      b.bookmarkName = b.bookmarkName || `ut_f_${++fIdx}`;
      captionedFigures.push(b);
    }
  }

  // 2. Estimate front-matter Roman page numbers & body Arabic fallback page numbers
  const entriesPerPage = marginPreset === 'kampus_4433' ? 30 : 35;
  const tocTotalEntries = 2 + (captionedFigures.length > 0 ? 1 : 0) + tocHeadings.length;
  const tocPages = Math.max(1, Math.ceil(tocTotalEntries / entriesPerPage));
  const lotStartRoman = 1 + tocPages;
  const lotPages = Math.max(1, Math.ceil(Math.max(1, captionedTables.length) / entriesPerPage));
  const lofStartRoman = lotStartRoman + lotPages;
  const bodyPageMap = estimateBodyPageNumbers(bodyBlocks, marginPreset);

  const fm: DocBlock[] = [];

  // DAFTAR ISI (starts Section 2 on Roman page i)
  fm.push({
    type: 'heading',
    level: 1,
    text: 'DAFTAR ISI',
    center: true,
    excludeFromToc: true,
    bookmarkName: 'ut_fm_toc',
    spaceBefore: 0,
  });
  fm.push({
    type: 'tocEntry',
    label: 'DAFTAR ISI',
    targetBookmark: 'ut_fm_toc',
    fallbackPage: toRomanLower(1),
    level: 0,
    bold: true,
    spaceAfter: 50,
  });
  fm.push({
    type: 'tocEntry',
    label: 'DAFTAR TABEL',
    targetBookmark: 'ut_fm_lot',
    fallbackPage: toRomanLower(lotStartRoman),
    level: 0,
    bold: true,
    spaceAfter: 50,
  });
  if (captionedFigures.length > 0) {
    fm.push({
      type: 'tocEntry',
      label: 'DAFTAR GAMBAR',
      targetBookmark: 'ut_fm_lof',
      fallbackPage: toRomanLower(lofStartRoman),
      level: 0,
      bold: true,
      spaceAfter: 50,
    });
  }
  for (const h of tocHeadings) {
    const targetBm = h.bookmarkName!;
    const estPage = bodyPageMap.get(targetBm) ?? 1;
    fm.push({
      type: 'tocEntry',
      label: h.text,
      targetBookmark: targetBm,
      fallbackPage: String(estPage),
      level: Math.min(3, Math.max(0, h.level - 1)) as 0 | 1 | 2 | 3,
      bold: h.level === 1,
      spaceAfter: 48,
    });
  }

  // DAFTAR TABEL (pageBreakBefore prevents blank page if DAFTAR ISI ends at bottom)
  fm.push({
    type: 'heading',
    level: 1,
    text: 'DAFTAR TABEL',
    center: true,
    excludeFromToc: true,
    pageBreakBefore: true,
    bookmarkName: 'ut_fm_lot',
  });
  if (captionedTables.length === 0) {
    fm.push({
      type: 'paragraph',
      text: 'Tidak ada tabel pada laporan ini.',
      italic: true,
      center: true,
    });
  } else {
    for (const tbl of captionedTables) {
      const targetBm = tbl.bookmarkName!;
      const estPage = bodyPageMap.get(targetBm) ?? 1;
      const parts = splitCaptionPrefix(tbl.caption!);
      fm.push({
        type: 'tocEntry',
        boldPrefix: parts.boldPrefix,
        label: parts.label,
        targetBookmark: targetBm,
        fallbackPage: String(estPage),
        level: 0,
        bold: false,
        spaceAfter: 52,
      });
    }
  }

  // DAFTAR GAMBAR (only when figures exist; pageBreakBefore prevents blank pages!)
  if (captionedFigures.length > 0) {
    fm.push({
      type: 'heading',
      level: 1,
      text: 'DAFTAR GAMBAR',
      center: true,
      excludeFromToc: true,
      pageBreakBefore: true,
      bookmarkName: 'ut_fm_lof',
    });
    for (const fig of captionedFigures) {
      const targetBm = fig.bookmarkName!;
      const estPage = bodyPageMap.get(targetBm) ?? 1;
      const parts = splitCaptionPrefix(fig.caption!);
      fm.push({
        type: 'tocEntry',
        boldPrefix: parts.boldPrefix,
        label: parts.label,
        targetBookmark: targetBm,
        fallbackPage: String(estPage),
        level: 0,
        bold: false,
        spaceAfter: 55,
      });
    }
  }

  // End Section 2 (Front Matter, Roman i, ii, iii) cleanly onto Section 3 (Body, Arabic 1, 2, 3...)
  fm.push({ type: 'sectionBreak', prevSection: 'frontMatter' });

  return fm;
}

function appendAcademicCoverBlocks(
  blocks: DocBlock[],
  input: {
    titleRaw: string;
    subtitle?: string;
    aliasSummary?: string;
    meta: AcademicReportMeta;
    logoPng?: RenderedChartPng | null;
    fallbackFooterLines: string[];
  },
): void {
  const { titleRaw, subtitle, aliasSummary, meta, logoPng, fallbackFooterLines } = input;
  const titleLines = titleRaw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Dedicated CoverTitle (not Heading1) so Cover never pollutes Word Navigation Pane or TOC
  blocks.push({
    type: 'coverTitle',
    text: titleLines.join('\n'),
  });
  if (subtitle) {
    blocks.push({
      type: 'paragraph',
      text: subtitle,
      italic: true,
      center: true,
      sizeHalfPt: 22,
      colorHex: '3F3F46',
      spaceBefore: 80,
      spaceAfter: 60,
    });
  }
  if (aliasSummary) {
    blocks.push({
      type: 'paragraph',
      text: aliasSummary,
      center: true,
      sizeHalfPt: 19,
      colorHex: '52525B',
      spaceBefore: 40,
      spaceAfter: 200,
    });
  }

  const authors = parseAcademicAuthors(meta.authorsText);
  const hasAnyAuthorId = authors.some((a) => Boolean(a.id));
  const hasMiddleContent = Boolean(
    logoPng || meta.groupName.trim() || authors.length > 0 || meta.supervisorName.trim(),
  );

  if (logoPng) {
    blocks.push({
      type: 'image',
      png: logoPng,
      alt: 'Logo Sampul',
      maxWidthPct: 0.3,
      maxHeightInches: 1.85,
      spaceBefore: 760,
    });
  }

  if (meta.groupName.trim() || authors.length > 0) {
    blocks.push({
      type: 'paragraph',
      text: 'Disusun oleh:',
      center: true,
      sizeHalfPt: 22,
      spaceBefore: logoPng ? 720 : 1800,
      spaceAfter: 60,
    });
    if (meta.groupName.trim()) {
      blocks.push({
        type: 'paragraph',
        text: meta.groupName.trim(),
        bold: true,
        center: true,
        sizeHalfPt: 23,
        spaceAfter: 160,
      });
    }
    if (authors.length > 0) {
      if (hasAnyAuthorId) {
        blocks.push({
          type: 'table',
          headers: ['Nama', 'NIM'],
          rows: authors.map((a) => [a.name, a.id ? `(${a.id})` : '']),
          colWeights: [62, 38],
          colAligns: ['left', 'right'],
          borderless: true,
          hideHeader: true,
          fontSizeHalfPt: 22,
          widthPct: 0.64,
          centerTable: true,
        });
      } else {
        for (const a of authors) {
          blocks.push({
            type: 'paragraph',
            text: a.name,
            bold: true,
            center: true,
            sizeHalfPt: 22,
            spaceAfter: 60,
          });
        }
      }
    }
  }

  if (meta.supervisorName.trim()) {
    blocks.push({
      type: 'paragraph',
      text: meta.supervisorLabel.trim() || 'Dosen Pengampu:',
      center: true,
      sizeHalfPt: 21,
      spaceBefore: 560,
      spaceAfter: 50,
    });
    blocks.push({
      type: 'paragraph',
      text: meta.supervisorName.trim(),
      bold: true,
      center: true,
      sizeHalfPt: 22,
      spaceAfter: 120,
    });
  }

  // Calibrate bottom institution block vertical rhythm so cover fills ~84–90% of A4 gracefully without spilling
  const authorRowPenalty = Math.min(6, authors.length) * 180;
  const instSpaceBefore = Math.max(
    520,
    (logoPng ? 2100 : hasMiddleContent ? 2700 : 4200) -
      authorRowPenalty -
      (meta.supervisorName.trim() ? 320 : 0) -
      (meta.marginPreset === 'kampus_4433' ? 760 : 0),
  );

  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (instLines.length > 0) {
    blocks.push({
      type: 'paragraph',
      text: instLines.map((l) => l.toUpperCase()).join('\n'),
      bold: true,
      center: true,
      sizeHalfPt: 23,
      spaceBefore: instSpaceBefore,
      spaceAfter: 90,
    });
  } else {
    for (const ln of fallbackFooterLines) {
      blocks.push({
        type: 'paragraph',
        text: ln,
        bold: ln === fallbackFooterLines[0],
        center: true,
        sizeHalfPt: ln === fallbackFooterLines[0] ? 23 : 20,
        spaceBefore: ln === fallbackFooterLines[0] ? instSpaceBefore : 0,
        spaceAfter: 50,
      });
    }
  }
  if (instLines.length > 0 && meta.reportDate.trim()) {
    blocks.push({
      type: 'paragraph',
      text: meta.reportDate.trim(),
      center: true,
      sizeHalfPt: 21,
      spaceAfter: 0,
    });
  }

  // Clean Section Break (attaches directly to last Cover paragraph -> NO blank page!)
  blocks.push({ type: 'sectionBreak', prevSection: 'cover' });
}

function buildSmartProfileColConfig(
  baseWeights: number[],
  baseAligns: CellAlign[],
  dynLabels: string[],
  rows: string[][],
  dynOffset: number,
  dynBudget: number,
): { colWeights: number[]; colAligns: CellAlign[] } {
  if (dynLabels.length === 0) {
    return { colWeights: baseWeights, colAligns: baseAligns };
  }
  const dynMetrics = dynLabels.map((lbl, idx) => {
    const colIdx = dynOffset + idx;
    const vals = rows.map((r) => (r[colIdx] ?? '').trim()).filter((v) => v && v !== '-');
    const allShortNumeric = vals.length > 0 && vals.every((v) => /^\d+(?:[.,]\d+)?$/.test(v) && v.length <= 6);
    const maxLen = Math.max(lbl.length, ...vals.map((v) => v.length), 4);
    return {
      isNumeric: allShortNumeric,
      rawWeight: allShortNumeric ? Math.max(6, Math.min(12, maxLen + 2)) : Math.max(12, Math.min(34, maxLen + 4)),
    };
  });
  const totalRaw = dynMetrics.reduce((s, m) => s + m.rawWeight, 0) || 1;
  return {
    colWeights: [...baseWeights, ...dynMetrics.map((m) => (m.rawWeight / totalRaw) * dynBudget)],
    colAligns: [...baseAligns, ...dynMetrics.map((m) => (m.isNumeric ? ('center' as const) : ('left' as const)))],
  };
}

function appendMetricsStepBreakdownBlocks(
  blocks: DocBlock[],
  metrics: UsabilityMetricsSummary,
  taskNoun = 'task',
): void {
  // a. Learnability
  blocks.push({ type: 'heading', level: 4, text: 'a. Learnability', italic: true, indentTwips: 360 });
  blocks.push({
    type: 'paragraph',
    text: 'Tujuan pengukuran learnability adalah menilai seberapa mudah pengguna mempelajari dan menyelesaikan tugas melalui indikator tingkat keberhasilan penyelesaian tugas (task success rate).',
    indent: true,
    leftIndentTwips: 360,
    spaceAfter: 70,
  });
  blocks.push({
    type: 'paragraph',
    text: `Langkah 1: Jumlah total peluang keberhasilan = ${metrics.totalOpportunities} percobaan (${metrics.taskCount} ${taskNoun}).`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 50,
  });
  blocks.push({
    type: 'paragraph',
    text: 'Langkah 2: Jumlah task yang berhasil:',
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 40,
    keepNext: true,
  });
  for (const tm of metrics.perTask) {
    blocks.push({
      type: 'bullet',
      leftIndentTwips: 720,
      text: `Task ${tm.orderIndex} (${tm.title}) berhasil diselesaikan ${tm.successCount} dari ${tm.totalAttempts} percobaan (${fmtDec(tm.successRatePct, 1)}%).`,
    });
  }
  blocks.push({
    type: 'paragraph',
    text: `Langkah 3: Success Rate (Learnability Score) = ${metrics.totalSuccesses} : ${metrics.totalOpportunities} × 100% = ${fmtDec(metrics.learnabilityPct, 2)}% (murni tanpa petunjuk: ${fmtDec(metrics.unassistedLearnabilityPct, 2)}%).`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 120,
  });

  // b. Efficiency
  blocks.push({ type: 'heading', level: 4, text: 'b. Efficiency', italic: true, indentTwips: 360 });
  blocks.push({
    type: 'paragraph',
    text: 'Efficiency mengukur seberapa cepat pengguna menyelesaikan task berdasarkan rata-rata waktu penyelesaian per tugas.',
    indent: true,
    leftIndentTwips: 360,
    spaceAfter: 70,
  });
  blocks.push({
    type: 'paragraph',
    text: `Langkah 1: Total percobaan task = ${metrics.totalOpportunities} percobaan.`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 50,
  });
  blocks.push({
    type: 'paragraph',
    text: 'Langkah 2: Rata-rata waktu per task:',
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 40,
    keepNext: true,
  });
  for (const tm of metrics.perTask) {
    blocks.push({
      type: 'bullet',
      leftIndentTwips: 720,
      text: `Rata-rata Task ${tm.orderIndex} (${tm.title}) = ${fmtDec(tm.avgDurationSec, 2)} detik.`,
    });
  }
  blocks.push({
    type: 'paragraph',
    text: `Langkah 3: Efficiency (Time) = ${fmtDec(metrics.efficiencySumOfTaskAvgsSec, 2)} : ${Math.max(1, metrics.attemptedTaskCount)} = ${fmtDec(metrics.efficiencyAvgSec, 2)} detik.`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 120,
  });

  // c. Error
  blocks.push({ type: 'heading', level: 4, text: 'c. Error', italic: true, indentTwips: 360 });
  blocks.push({
    type: 'paragraph',
    text: 'Metrik error mengukur persentase percobaan yang mengalami kegagalan (give up / drop-off) atau friksi interaksi (salah klik > 0, nyasar URL > 0, rage click > 0, atau dead click ≥ 2).',
    indent: true,
    leftIndentTwips: 360,
    spaceAfter: 70,
  });
  blocks.push({
    type: 'paragraph',
    text: `Langkah 1: Total peluang task = ${metrics.totalOpportunities} percobaan.`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 50,
  });
  blocks.push({
    type: 'paragraph',
    text: 'Langkah 2: Jumlah percobaan dengan error per task:',
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 40,
    keepNext: true,
  });
  for (const tm of metrics.perTask) {
    blocks.push({
      type: 'bullet',
      leftIndentTwips: 720,
      text: `Task ${tm.orderIndex} (${tm.title}): ${tm.errorAttemptCount} percobaan (gagal:\u00A0${tm.failureCount}, salah klik:\u00A0${tm.wrongClickTotal}, nyasar:\u00A0${tm.offPathTotal}, rage:\u00A0${tm.rageClickTotal}, dead:\u00A0${tm.deadClickTotal}).`,
    });
  }
  blocks.push({
    type: 'paragraph',
    text: `Langkah 3: Error Rate = ${metrics.totalErrorAttempts} : ${metrics.totalOpportunities} × 100% = ${fmtDec(metrics.errorRatePct, 2)}%.`,
    bold: true,
    justify: false,
    leftIndentTwips: 360,
    spaceAfter: 140,
  });
}

function appendSusCommonIntroBlocks(
  blocks: DocBlock[],
  nextTbl: (label: string) => string,
): void {
  blocks.push({
    type: 'paragraph',
    text: 'Kuesioner System Usability Scale (SUS) terdiri dari 10 pernyataan baku dengan skala Likert 5 tingkatan (1 = Sangat Tidak Setuju, 2 = Tidak Setuju, 3 = Netral, 4 = Setuju, dan 5 = Sangat Setuju) untuk mengevaluasi kepuasan dan kemudahan penggunaan sistem secara menyeluruh.',
    indent: true,
  });
  blocks.push({
    type: 'table',
    caption: nextTbl('Skala Likert'),
    headers: ['No', 'Skala', 'Skor'],
    rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label, String(l.score)]),
    colWeights: [14, 66, 20],
    colAligns: ['center', 'left', 'center'],
  });
  blocks.push({
    type: 'table',
    caption: nextTbl('Daftar Pertanyaan Kuesioner SUS'),
    footnote: 'R: Pertanyaan negatif',
    headers: ['No', 'Pertanyaan (Question)'],
    rows: SUS_QUESTIONS_ID.map((q) => [
      q.code,
      q.polarity === 'negative' ? `${q.text} (R)` : q.text,
    ]),
    colWeights: [11, 89],
    colAligns: ['center', 'left'],
  });
  blocks.push({
    type: 'paragraph',
    text: 'Untuk melakukan perhitungan skor SUS, langkah-langkah yang dilakukan adalah:',
    justify: false,
    spaceAfter: 50,
    keepNext: true,
  });
  blocks.push({
    type: 'bullet',
    marker: '1.',
    boldPrefix: 'Mengonversi skor:',
    text: 'pernyataan positif (Q1, Q3, Q5, Q7, Q9) dikurangkan 1 (x − 1); pernyataan negatif (Q2, Q4, Q6, Q8, Q10) dihitung 5 − x.',
  });
  blocks.push({
    type: 'bullet',
    marker: '2.',
    boldPrefix: 'Menghitung total skor setiap responden:',
    text: 'jumlahkan skor konversi C1 s.d. C10 (rentang 0–40).',
  });
  blocks.push({
    type: 'bullet',
    marker: '3.',
    boldPrefix: 'Mengonversi ke skala SUS:',
    text: 'kalikan total skor dengan 2,5 untuk mendapatkan skor SUS (rentang 0–100).',
  });
}

function buildCrossTabBlocks(
  crossTabs: SegmentCrossTabGroup[],
  headingText: string,
  nextTbl: (label: string) => string,
  blocks: DocBlock[],
): void {
  if (crossTabs.length === 0) return;
  blocks.push({ type: 'heading', level: 2, text: headingText });
  for (const grp of crossTabs) {
    blocks.push({
      type: 'table',
      caption: nextTbl(`Perbandingan Metrik per Segmen (${grp.dimensionLabel})`),
      headers: [
        grp.dimensionLabel,
        'Resp.',
        'Learnability',
        'Efficiency',
        'Error Rate',
        'SUS',
        'Grade',
        'Kategori',
      ],
      rows: grp.rows.map((r) => [
        r.segmentLabel,
        String(r.respondentCount),
        `${fmtDec(r.learnabilityPct, 2)}%`,
        `${fmtDec(r.efficiencyAvgSec, 2)} dtk`,
        `${fmtDec(r.errorRatePct, 2)}%`,
        r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-',
        r.susGrade,
        r.susAcceptability,
      ]),
      colWeights: [20, 8, 13, 13, 12, 9, 8, 17],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
      boldLastRow: true,
      susColIndex: 5,
    });
  }
}

export interface PreRenderedReportCharts {
  logo?: RenderedChartPng | null;
  taskSuccess?: RenderedChartPng | null;
  taskDuration?: RenderedChartPng | null;
  susRuler?: RenderedChartPng | null;
  susRulersByKey?: Record<string, RenderedChartPng | null>;
  susDiagnostics?: RenderedChartPng | null;
  beforeAfter?: RenderedChartPng | null;
  heatmaps?: { visual: ReportTaskVisual; png: RenderedChartPng }[];
}

function deriveMetricsForExport(
  data: PrintReportData,
  analytics?: PrintAnalyticsData['analytics'],
): UsabilityMetricsSummary {
  return (
    data.usabilityMetrics ??
    analytics?.usabilityMetrics ??
    computeUsabilityMetrics(
      data.tasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.quantitative.length,
        unassistedSuccessCount: t.issueSummary.unassistedSuccessCount,
        assistedSuccessCount: t.quantitative.filter((q) => q.status === 'success' && q.usedHint)
          .length,
        giveUpCount: t.quantitative.filter((q) => q.status === 'give_up').length,
        dropOffCount: t.quantitative.filter((q) => q.status === 'drop_off').length,
        avgDurationSec: t.summary.avgDurationSec,
        errorAttemptCount: t.quantitative.filter(
          (q) =>
            q.status === 'give_up' ||
            q.status === 'drop_off' ||
            q.wrongClickCount > 0 ||
            q.offPathCount > 0 ||
            q.rageClickCount > 0 ||
            q.deadClickCount >= 2,
        ).length,
        wrongClickTotal: t.summary.wrongClickTotal,
        offPathTotal: t.summary.offPathTotal,
        rageClickTotal: t.summary.rageClickTotal,
        deadClickTotal: t.summary.deadClickTotal,
      })),
    )
  );
}

function buildTaskChartDataForExport(
  data: PrintReportData,
  digest: ReturnType<typeof buildExecutiveDigest>,
): TaskChartDatum[] {
  return data.tasks.map((t, idx) => {
    const stat = digest.taskStats[idx];
    const unassisted = t.quantitative.filter((q) => q.status === 'success' && !q.usedHint).length;
    const assisted = t.quantitative.filter((q) => q.status === 'success' && q.usedHint).length;
    const failed = Math.max(0, t.quantitative.length - unassisted - assisted);
    return {
      orderIndex: t.orderIndex,
      title: t.title,
      totalAttempts: t.quantitative.length,
      unassistedSuccess: unassisted,
      assistedSuccess: assisted,
      failedCount: failed,
      avgDurationSec: t.summary.avgDurationSec,
      medianDurationSec: stat?.durationStats.median,
      geometricMeanSec: stat?.durationStats.geometricMean ?? null,
      avgSeqScore: stat?.avgSeq ?? null,
    };
  });
}

function buildCombinedTaskChartData(merged: MergedReportOutput): TaskChartDatum[] {
  return merged.tasksMerged.map((tg, idx) => {
    const durations = tg.quantitative.map((q) => q.durationSec).filter((v) => Number.isFinite(v));
    const durStats = computeDescriptiveStats(durations, 2);
    const seqs = tg.qualitative
      .map((q) => q.seqScore)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgSeq = seqs.length > 0 ? seqs.reduce((a, b) => a + b, 0) / seqs.length : null;
    const unassisted = tg.summary.unassistedSuccessCount;
    const assisted = tg.summary.assistedSuccessCount;
    const failed = Math.max(0, tg.quantitative.length - unassisted - assisted);
    return {
      orderIndex: idx + 1,
      title: tg.displayLabel,
      totalAttempts: tg.quantitative.length,
      unassistedSuccess: unassisted,
      assistedSuccess: assisted,
      failedCount: failed,
      avgDurationSec: tg.summary.avgDurationSec,
      medianDurationSec: durStats.median,
      geometricMeanSec: durStats.geometricMean,
      avgSeqScore: avgSeq,
    };
  });
}

function makeSectionLetterer(): () => string {
  let code = 65; // 'A'
  return () => {
    const letter = String.fromCharCode(code);
    code += 1;
    return letter;
  };
}

// =========================================================================
// 1. Single-Study Academic Block Builder (100% Parity with Preview & PDF)
// =========================================================================

function buildSingleStudyBlocks(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { data, analytics, meta, sections, activeSegmentLabel, charts } = input;
  const coverBlocks: DocBlock[] = [];
  const bodyBlocks: DocBlock[] = [];
  let tblNum = 0;
  let figNum = 0;
  const nextTbl = (label: string) => `Tabel ${++tblNum}. ${label}`;
  const nextFig = (label: string) => `Gambar ${++figNum}. ${label}`;
  const nextLetter = makeSectionLetterer();

  const metrics = deriveMetricsForExport(data, analytics);
  const scenarios: TaskScenarioRow[] = (
    data.taskScenarios && data.taskScenarios.length > 0
      ? data.taskScenarios
      : data.tasks.map((t) => ({
          missionId: t.missionId,
          orderIndex: t.orderIndex,
          title: t.title,
          contextText: '',
          instruction: '-',
          hintText: '',
          startUrl: '/',
          successType: 'manual' as const,
          successValue: '',
          checkpointCount: 0,
          objectiveText: formatMissionObjective({
            startUrl: '/',
            successType: 'manual',
            successValue: '',
          }),
        }))
  ).map((sc) => ({
    ...sc,
    objectiveText: meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
  }));

  const issues = data.issues ?? [];
  const defaults = buildAcademicDefaultSections({
    studyTitle: data.study.title,
    studyDescription: data.study.description,
    targetType: data.study.targetType,
    taskCount: data.tasks.length,
    participantCount: data.profiles.length,
    metrics,
    avgSusScore: data.sus.avgSusScore,
    issueCount: issues.length,
    topIssueTitle: issues[0]?.title,
  });

  // Page 1: Cover
  appendAcademicCoverBlocks(coverBlocks, {
    titleRaw:
      meta.reportTitle ||
      `Evaluasi UI/UX ${data.study.title}\ndengan Usability Testing dan System Usability Scale (SUS)`,
    subtitle: activeSegmentLabel ? `Filter Segmen Aktif: ${activeSegmentLabel}` : undefined,
    meta,
    logoPng: charts?.logo,
    fallbackFooterLines: [
      data.study.title.toUpperCase(),
      ...(data.study.targetType !== 'prototype' && data.study.baseUrl ? [data.study.baseUrl] : []),
      meta.reportDate,
    ],
  });

  // Body: Latar Belakang & Pendahuluan
  if (sections.narrative) {
    bodyBlocks.push({ type: 'heading', level: 1, text: 'LATAR BELAKANG', center: true, spaceBefore: 0 });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.backgroundText.trim() || defaults.background,
      indent: true,
    });
    bodyBlocks.push({ type: 'heading', level: 1, text: 'PENDAHULUAN', center: true, spaceBefore: 320 });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.introductionText.trim() || defaults.introduction,
      indent: true,
    });
  }

  bodyBlocks.push({
    type: 'heading',
    level: 1,
    text: 'PEMBAHASAN',
    center: true,
    pageBreakBefore: sections.narrative,
  });

  // A. Task Scenario
  if (sections.scenarios && scenarios.length > 0) {
    bodyBlocks.push({ type: 'heading', level: 2, text: `${nextLetter()}. Task Scenario` });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Task Scenario berfungsi sebagai panduan dan kerangka kerja inti pelaksanaan Usability Testing. Skenario berikut merangkum konteks, instruksi, dan tujuan pengujian tiap tugas yang dikerjakan responden.',
      indent: true,
    });
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Task Scenario'),
      headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
      rows: scenarios.map((sc) => [
        `Task ${sc.orderIndex}`,
        sc.title,
        [
          sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
          sc.instruction?.trim() || '-',
        ]
          .filter(Boolean)
          .join('\n'),
        sc.objectiveText,
      ]),
      colWeights: [11, 21, 38, 30],
      colAligns: ['left', 'left', 'left', 'left'],
    });
  }

  // B. Usability Testing
  if (sections.quantitative || sections.qualitative || sections.issues) {
    bodyBlocks.push({ type: 'heading', level: 2, text: `${nextLetter()}. Usability Testing` });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Usability Testing digunakan untuk menilai kemudahan dan efektivitas pengguna dalam berinteraksi dengan sistem melalui serangkaian tugas terukur.',
      indent: true,
    });
  }

  if (sections.quantitative) {
    bodyBlocks.push({ type: 'heading', level: 3, text: '1. Data Kuantitatif', indentTwips: 180 });
    for (const t of data.tasks) {
      const rows = t.quantitative.map((q) => [
        q.participantCode,
        fmtDec(q.durationSec, 2),
        String(q.clickCount),
        String(q.wrongClickCount),
        String(q.offPathCount),
        `${q.rageClickCount}/${q.deadClickCount}`,
        HINT_LABEL[q.hintSource] ?? q.hintSource,
        formatMissionStatusLabel(q.status),
        `${q.successRatePct}%`,
      ]);
      if (rows.length > 0) {
        rows.push([
          'Rata-rata / Total',
          fmtDec(t.summary.avgDurationSec, 2),
          fmtDec(t.summary.avgClicks, 1),
          String(t.summary.wrongClickTotal),
          String(t.summary.offPathTotal),
          `${t.summary.rageClickTotal}/${t.summary.deadClickTotal}`,
          '-',
          '-',
          `${t.summary.successRatePct}%`,
        ]);
      } else {
        rows.push(['-', '0,00', '0', '0', '0', '0/0', '-', 'Belum ada data', '0%']);
      }
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl(`Data Kuantitatif Task ${t.orderIndex}`),
        headers: [
          'Responden',
          'Waktu (s)',
          'Klik',
          'Salah',
          'Nyasar',
          'Rage/Dead',
          'Petunjuk',
          'Status',
          'Success Rate',
        ],
        rows,
        colWeights: [13, 10, 7, 7.5, 8.5, 11, 14, 17, 12],
        colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
        boldLastRow: t.quantitative.length > 0,
        fontSizeHalfPt: 16,
      });
    }
    appendMetricsStepBreakdownBlocks(bodyBlocks, metrics, 'task');
  }

  if (sections.qualitative) {
    bodyBlocks.push({ type: 'heading', level: 3, text: '2. Data Kualitatif', indentTwips: 180 });
    for (const t of data.tasks) {
      const rows =
        t.qualitative.length > 0
          ? t.qualitative.map((q) => [
              q.participantCode,
              formatMissionStatusLabel(q.status),
              HINT_LABEL[q.hintSource] ?? q.hintSource,
              q.seqScore !== null ? `${q.seqScore}/7` : '-',
              [
                q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '',
                q.feedbackText || '',
              ]
                .filter(Boolean)
                .join('\n') || '-',
              [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n') || '-',
              q.researcherNote || '-',
            ])
          : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl(`Data Kualitatif Task ${t.orderIndex}`),
        headers: [
          'Resp.',
          'Status',
          'Petunjuk',
          'SEQ',
          'Feedback Responden',
          'Task Issue',
          'Catatan Peneliti',
        ],
        rows,
        colWeights: [8, 11, 12, 7, 23, 21, 18],
        colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
        fontSizeHalfPt: 16,
      });
    }
  }

  if (sections.issues) {
    bodyBlocks.push({
      type: 'heading',
      level: 4,
      text: 'a. Temuan Masalah',
      italic: true,
      indentTwips: 360,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Berdasarkan hasil usability testing yang telah dilaksanakan, berikut rangkuman kendala utama yang dialami responden beserta tingkat keparahan (skala Nielsen S0–S4) dan sumber bukti sesi.',
      indent: true,
      leftIndentTwips: 360,
      spaceAfter: 90,
    });
    const rows =
      issues.length > 0
        ? issues.map((iss, idx) => {
            const sev = getNielsenSeverityMeta(iss.severity);
            const ev =
              iss.evidence.length > 0
                ? iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`).join(', ')
                : `Task ${iss.missionOrderIndex ?? '-'}`;
            return [
              String(idx + 1),
              iss.title,
              `${sev.code} (${sev.shortLabel})`,
              iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
              ev,
            ];
          })
        : [['-', 'Belum ada isu terstruktur yang dicatat pada Sintesis Isu.', '-', '-', '-']];
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Temuan Masalah'),
      headers: ['No', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
      rows,
      colWeights: [6, 39, 16, 11, 28],
      colAligns: ['center', 'left', 'center', 'center', 'left'],
    });
    issues.forEach((iss, idx) => {
      if (!iss.description.trim()) return;
      bodyBlocks.push({
        type: 'paragraph',
        boldPrefix: `Masalah ${idx + 1} (${iss.title}):`,
        text: iss.description.trim(),
        indent: true,
        spaceAfter: 80,
      });
    });
  }

  // C. System Usability Scale (SUS)
  if (sections.sus) {
    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. System Usability Scale (SUS)`,
    });
    appendSusCommonIntroBlocks(bodyBlocks, nextTbl);

    const rawRows = data.sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]);
    if (rawRows.length > 0) {
      rawRows.push([
        'Rata-rata',
        ...Array.from({ length: 10 }, (_, idx) =>
          fmtDec(
            data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0) /
              data.sus.rawTable.length,
            1,
          ),
        ),
      ]);
    } else {
      rawRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
    }
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Hasil Skor Responden'),
      headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
      rows: rawRows,
      colWeights: [18, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2],
      colAligns: [
        'left',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
      ],
      boldLastRow: data.sus.rawTable.length > 0,
      fontSizeHalfPt: 17,
    });

    const calcRows = data.sus.calculationTable.map((c) => [
      c.participantCode,
      ...c.convertedScores.map(String),
      String(c.rawSum),
      fmtDec(c.totalScore, 1),
      c.grade,
      c.acceptability,
    ]);
    if (calcRows.length > 0 && data.sus.avgSusScore !== null) {
      calcRows.push([
        'Rata-rata',
        '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
        fmtDec(data.sus.avgSusScore / 2.5, 1),
        fmtDec(data.sus.avgSusScore, 1),
        data.sus.interpretation?.grade ?? '-',
        data.sus.interpretation?.acceptability ?? '-',
      ]);
    } else {
      calcRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
    }
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Hasil Perhitungan SUS'),
      headers: [
        'Resp.',
        'C1',
        'C2',
        'C3',
        'C4',
        'C5',
        'C6',
        'C7',
        'C8',
        'C9',
        'C10',
        'Jml',
        'Skor',
        'Gr.',
        'Kategori',
      ],
      rows: calcRows,
      colWeights: [9, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 6.5, 7.5, 5.5, 19.5],
      colAligns: [
        'left',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'center',
        'left',
      ],
      boldLastRow: data.sus.calculationTable.length > 0,
      susColIndex: 12,
      fontSizeHalfPt: 15,
    });

    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('SUS Score Grade Scale (Bangor et al.)'),
      headers: ['No', 'Grade', 'Keterangan'],
      rows: SUS_GRADE_RANGES.map((g, idx) => [
        String(idx + 1),
        g.grade,
        g.rangeLabel.replace(/>=/g, '≥').replace(/<=/g, '≤'),
      ]),
      colWeights: [14, 24, 62],
      colAligns: ['center', 'center', 'center'],
    });

    const susRulerCap = nextFig('Rating scale SUS scores');
    if (charts?.susRuler) {
      bodyBlocks.push({
        type: 'image',
        png: charts.susRuler,
        caption: susRulerCap,
      });
    }

    if (data.sus.avgSusScore !== null) {
      const interp = getSusInterpretation(data.sus.avgSusScore);
      bodyBlocks.push({
        type: 'paragraph',
        text: `Pada skor ${fmtDec(data.sus.avgSusScore, 1)}, metrik satisfaction menunjukkan bahwa tingkat kepuasan pengguna berada pada kategori "${interp.acceptability}", Grade ${interp.grade} ("${interp.adjective}"). Acuan kategori mengikuti standar Bangor et al. (Not Acceptable < 50, Marginal 50–70, Acceptable > 70).`,
        indent: true,
      });
    }

    if (sections.susDiagnostics && data.sus.calculationTable.length > 0) {
      const diag = computeSusItemDiagnostics(
        data.sus.calculationTable.map((c) => c.convertedScores),
      );
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl('Diagnostik per Butir SUS (Q1–Q10)'),
        headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
        rows: diag.map((d) => [
          d.code,
          d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
          d.text,
          fmtDec(d.avgConverted, 2),
          d.isWeakest ? 'Prioritas' : '-',
        ]),
        colWeights: [9, 13, 50, 14, 14],
        colAligns: ['center', 'center', 'left', 'center', 'center'],
      });
    }
  }

  // Optional Custom Survey
  if (sections.customSurvey && data.customSurvey && data.customSurvey.length > 0) {
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Ringkasan Pertanyaan Tambahan'),
      headers: ['No', 'Pertanyaan Tambahan', 'Tipe', 'Ringkasan Jawaban'],
      rows: data.customSurvey.map((q, idx) => {
        const val =
          q.questionType === 'open_text'
            ? q.responses.map((r) => `${r.participantCode}: ${r.answerValue}`).join('\n') || '-'
            : q.distribution.map((d) => `${d.label}: ${d.count} (${d.pct}%)`).join(', ') +
              (q.questionType === 'scale_5' && q.avgScale !== null
                ? `\nRata-rata: ${fmtDec(q.avgScale, 1)}/5`
                : '');
        return [String(idx + 1), q.prompt, q.questionType, val];
      }),
      colWeights: [7, 36, 15, 42],
      colAligns: ['center', 'left', 'center', 'left'],
    });
  }

  // Optional Profiles
  if (sections.profiles && data.profiles.length > 0) {
    const pFields = data.study.profileFields;
    const profileRows = data.profiles.map((p) => [
      p.participantCode,
      p.participantName,
      formatViewportLabel(p.viewportBucket),
      ...pFields.map((f) => p.profile[f.id] ?? '-'),
    ]);
    const profCol = buildSmartProfileColConfig(
      pFields.length > 0 ? [12, 22, 13] : [18, 52, 30],
      ['left', 'left', 'center'],
      pFields.map((f) => f.label),
      profileRows,
      3,
      53,
    );
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Profil Responden'),
      headers: ['Responden', 'Nama', 'Perangkat', ...pFields.map((f) => f.label)],
      rows: profileRows,
      colWeights: profCol.colWeights,
      colAligns: profCol.colAligns,
      fontSizeHalfPt: 16,
    });
  }

  // Optional Segment Cross-Tabs (dynamic letter!)
  if (sections.crossTabs !== false && data.crossTabs && data.crossTabs.length > 0) {
    buildCrossTabBlocks(
      data.crossTabs,
      `${nextLetter()}. Perbandingan Segmen (Cross-Tab)`,
      nextTbl,
      bodyBlocks,
    );
  }

  // Advanced Statistics & Reliability (ISO 25062 + Sauro-Lewis + Cronbach Alpha)
  if (meta.includeStatistics !== false) {
    const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
    const susAdv = computeSusAdvancedStats(
      susConverted,
      data.sus.calculationTable.map((c) => c.totalScore),
    );
    const compCI = computeAdjustedWaldCI(metrics.totalSuccesses, metrics.totalOpportunities);
    const digest = buildExecutiveDigest({
      studyTitle: data.study.title,
      participantCount: data.profiles.length,
      metrics,
      tasks: data.tasks,
      susConvertedRows: susConverted,
      avgSusScore: data.sus.avgSusScore,
      issues,
    });

    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. Analisis Statistik Lanjutan & Uji Reliabilitas (ISO/IEC 25062 & Sauro–Lewis)`,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Bagian ini menyajikan visualisasi komparatif, interval kepercayaan 95% (Adjusted-Wald dan Student\u2011t), pemeringkatan kurva Sauro–Lewis (CGS), dekomposisi sub-skala SUS, serta uji konsistensi internal Cronbach’s α.',
      indent: true,
    });
    if (charts?.taskSuccess) {
      bodyBlocks.push({
        type: 'image',
        png: charts.taskSuccess,
        caption: nextFig('Grafik Perbandingan Tingkat Keberhasilan per Task'),
      });
    }
    if (charts?.taskDuration) {
      bodyBlocks.push({
        type: 'image',
        png: charts.taskDuration,
        caption: nextFig('Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task'),
      });
    }
    if (charts?.susDiagnostics && sections.sus && sections.susDiagnostics && susConverted.length > 0) {
      bodyBlocks.push({
        type: 'image',
        png: charts.susDiagnostics,
        caption: nextFig('Profil Kontribusi Rata-rata per Butir SUS (Q1–Q10)'),
      });
    }
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Uji Reliabilitas'),
      headers: ['Indikator Statistik', 'Nilai', 'Standar / Interpretasi'],
      rows: [
        [
          'Completion Rate (Adjusted-Wald 95% CI)',
          `${fmtDec(compCI.ratePct, 1)}%`,
          `95% CI: ${fmtDec(compCI.lowPct, 1)}% – ${fmtDec(compCI.highPct, 1)}% (${compCI.successes}/${compCI.trials})`,
        ],
        [
          'SUS Mean ± SD (Student\u2011t 95% CI)',
          susAdv.descriptive.n > 0
            ? `${fmtDec(susAdv.descriptive.mean, 1)} ± ${fmtDec(susAdv.descriptive.sd, 1)}`
            : '-',
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `Median ${fmtDec(susAdv.descriptive.median, 1)} · 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : 'Minimal 2 responden untuk SD & CI',
        ],
        [
          'Sauro–Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade}\n(~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin terhadap rata-rata global 68`
            : '-',
        ],
        [
          'Sub-Skala SUS (Usability vs Learnability)',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `Usability ${fmtDec(susAdv.usabilitySubscale, 1)}\nLearnability ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          'Lewis & Sauro (2009): 8 butir Usability vs Q4 & Q10 Learnability',
        ],
        [
          'Uji Reliabilitas SUS (Cronbach’s α)',
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation} — ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWeights: [30, 22, 48],
      colAligns: ['left', 'center', 'left'],
    });
    if (digest.taskStats.length > 0) {
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl('Statistik Sebaran Waktu & Interval Kepercayaan 95% per Task'),
        headers: ['Task', 'Success (95% CI)', 'Mean (dtk)', 'Median (dtk)', 'Geo. Mean', 'SD', 'SEQ'],
        rows: digest.taskStats.map((ts) => [
          `Task ${ts.orderIndex}: ${ts.title}`,
          `${fmtDec(ts.successCI.ratePct, 1)}% (${fmtDec(ts.successCI.lowPct, 0)}–${fmtDec(ts.successCI.highPct, 0)}%)`,
          ts.durationStats.n > 0 ? fmtDec(ts.durationStats.mean, 1) : '-',
          ts.durationStats.n > 0 ? fmtDec(ts.durationStats.median, 1) : '-',
          ts.durationStats.geometricMean !== null ? fmtDec(ts.durationStats.geometricMean, 1) : '-',
          ts.durationStats.n >= 2 ? fmtDec(ts.durationStats.sd, 1) : '-',
          ts.avgSeq !== null ? `${fmtDec(ts.avgSeq, 1)}/7` : '-',
        ]),
        colWeights: [28, 19, 11, 11, 12, 9, 10],
        colAligns: ['left', 'center', 'right', 'right', 'right', 'right', 'center'],
        fontSizeHalfPt: 16,
      });
    }
  }

  // Optional Heatmap Visuals
  if (charts?.heatmaps && charts.heatmaps.length > 0 && meta.includeHeatmapThumbnails !== false) {
    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. Bukti Visual Heatmap & Pola Klik Layar`,
    });
    for (const hm of charts.heatmaps) {
      bodyBlocks.push({
        type: 'image',
        png: hm.png,
        caption: nextFig(
          `Heatmap Task ${hm.visual.orderIndex} — ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
        ),
      });
    }
  }

  // Final 4-Metric Summary Table
  bodyBlocks.push({
    type: 'table',
    caption: nextTbl('Hasil Perhitungan Metrik'),
    headers: ['Metrik Usability', 'Hasil Data'],
    rows: [
      ['Learnability', `${fmtDec(metrics.learnabilityPct, 2)}%`],
      ['Efficiency', `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`],
      ['Error Rate', `${fmtDec(metrics.errorRatePct, 2)}%`],
      ['Satisfaction (SUS)', data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-'],
    ],
    colWeights: [50, 50],
    colAligns: ['center', 'center'],
  });

  if (sections.narrative) {
    bodyBlocks.push({
      type: 'heading',
      level: 1,
      text: 'PENUTUP',
      center: true,
      pageBreakBefore: true,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.conclusionText.trim() || defaults.conclusion,
      indent: true,
    });
  }

  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    bodyBlocks.push({
      type: 'heading',
      level: 1,
      text: 'DAFTAR PUSTAKA',
      center: true,
      pageBreakBefore: true,
    });
    for (const ref of refs) {
      bodyBlocks.push({
        type: 'paragraph',
        text: ref.citation,
        richSegments: parseApaCitationSegments(ref.citation),
        justify: false,
        leftIndentTwips: 540,
        hangingIndentTwips: 540,
        sizeHalfPt: 20,
        spaceAfter: 90,
      });
    }
  }

  const frontMatter = buildFrontMatterBlocks(bodyBlocks, meta.marginPreset);
  return [...coverBlocks, ...frontMatter, ...bodyBlocks];
}

// =========================================================================
// 2. Single-Study Executive Block Builder (100% Parity with ExecutivePreview)
// =========================================================================

function buildExecutiveBlocks(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { data, analytics, meta, sections, activeSegmentLabel, charts } = input;
  const metrics = deriveMetricsForExport(data, analytics);
  const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
  const susAdv = computeSusAdvancedStats(
    susConverted,
    data.sus.calculationTable.map((c) => c.totalScore),
  );
  const digest = buildExecutiveDigest({
    studyTitle: data.study.title,
    participantCount: data.profiles.length,
    metrics,
    tasks: data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: data.sus.avgSusScore,
    issues: data.issues ?? [],
  });
  const geos = digest.taskStats
    .map((ts) => ts.durationStats.geometricMean)
    .filter((v): v is number => v !== null);
  const avgGeoSec = geos.length > 0 ? geos.reduce((a, b) => a + b, 0) / geos.length : null;

  const blocks: DocBlock[] = [];
  blocks.push({
    type: 'heading',
    level: 1,
    text: `Laporan Eksekutif Usability: ${data.study.title}`,
  });
  blocks.push({
    type: 'paragraph',
    text: `${data.study.targetType === 'prototype' ? 'Prototype Interaktif' : 'Website Live'} · Tanggal: ${meta.reportDate} · ${data.profiles.length} Responden · ${metrics.taskCount} Task${
      activeSegmentLabel ? ` · Segmen: ${activeSegmentLabel}` : ''
    }`,
    italic: true,
    justify: false,
    colorHex: '52525B',
  });
  if (data.study.description?.trim()) {
    blocks.push({ type: 'paragraph', text: data.study.description.trim(), justify: false });
  }

  const verdictAccent =
    digest.verdict.status === 'healthy'
      ? '059669'
      : digest.verdict.status === 'warning'
        ? 'D97706'
        : 'E11D48';
  const verdictFill =
    digest.verdict.status === 'healthy'
      ? 'ECFDF5'
      : digest.verdict.status === 'warning'
        ? 'FFFBEB'
        : 'FFF1F2';

  blocks.push({
    type: 'callout',
    title: `Kesimpulan Utama (${digest.verdict.badge}) — ${digest.verdict.headline}`,
    text: digest.verdict.summary,
    accentHex: verdictAccent,
    fillHex: verdictFill,
  });

  blocks.push({
    type: 'table',
    headers: ['Metrik Inti', 'Hasil', 'Keterangan / 95% CI'],
    rows: [
      [
        'Learnability (Keberhasilan)',
        `${fmtDec(metrics.learnabilityPct, 1)}%`,
        `95% CI: ${fmtDec(digest.completionCI.lowPct, 1)}% – ${fmtDec(digest.completionCI.highPct, 1)}% (${digest.completionCI.successes}/${digest.completionCI.trials})`,
      ],
      [
        'Efficiency (Rata-rata Waktu)',
        `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`,
        avgGeoSec !== null
          ? `Geo. Mean ~${fmtDec(avgGeoSec, 1)} dtk · ${metrics.attemptedTaskCount} task diuji`
          : `${metrics.attemptedTaskCount} task diuji`,
      ],
      [
        'Error Rate',
        `${fmtDec(metrics.errorRatePct, 1)}%`,
        `${metrics.totalWrongClicks} salah klik · ${metrics.totalRageClicks} rage click · ${metrics.totalOffPath} nyasar`,
      ],
      [
        'Satisfaction (SUS)',
        data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-',
        susAdv.cgs
          ? `CGS ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)${
              susAdv.cronbachAlpha.alpha !== null
                ? ` · Cronbach α=${fmtDec(susAdv.cronbachAlpha.alpha, 2)}`
                : ''
            }`
          : '-',
      ],
    ],
    colWeights: [28, 20, 52],
    colAligns: ['left', 'center', 'left'],
  });

  if (digest.topFindings.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Temuan Utama (60-Second Brief)' });
    for (const f of digest.topFindings) blocks.push({ type: 'bullet', text: f });
  }

  if (charts?.taskSuccess) {
    blocks.push({
      type: 'image',
      png: charts.taskSuccess,
      caption: 'Grafik Keberhasilan per Task',
    });
  }
  if (charts?.taskDuration) {
    blocks.push({
      type: 'image',
      png: charts.taskDuration,
      caption: 'Grafik Waktu Penyelesaian & Kemudahan (SEQ) per Task',
    });
  }

  if (digest.actionMatrix.length > 0) {
    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Matriks Prioritas Perbaikan & Rekomendasi Aksi',
    });
    blocks.push({
      type: 'table',
      headers: ['Prioritas', 'Temuan & Aksi yang Disarankan', 'Task', 'Area / PIC'],
      rows: digest.actionMatrix.map((a) => [
        a.severityLabel,
        `${a.title}\n${a.detail}`,
        a.taskRef,
        a.suggestedOwner,
      ]),
      colWeights: [16, 50, 14, 20],
      colAligns: ['center', 'left', 'center', 'center'],
    });
  }

  if (charts?.heatmaps && charts.heatmaps.length > 0 && meta.includeHeatmapThumbnails !== false) {
    blocks.push({ type: 'heading', level: 2, text: 'Bukti Visual Heatmap & Pola Klik Layar' });
    for (const hm of charts.heatmaps) {
      blocks.push({
        type: 'image',
        png: hm.png,
        caption: `Task ${hm.visual.orderIndex}: ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
      });
    }
  }

  if (sections.sus && data.sus.avgSusScore !== null) {
    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Kepuasan Pengguna (SUS), Sub-Skala & Diagnostik',
    });
    if (charts?.susRuler) {
      blocks.push({
        type: 'image',
        png: charts.susRuler,
        caption: 'Skala Interpretasi Skor SUS (Bangor et al.)',
      });
    }
    blocks.push({
      type: 'table',
      headers: ['Indikator SUS', 'Hasil', 'Benchmark / Interpretasi'],
      rows: [
        [
          'Skor SUS & 95% CI',
          `${fmtDec(data.sus.avgSusScore, 1)} (${data.sus.interpretation?.grade ?? '-'})`,
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `${data.sus.interpretation?.acceptability ?? '-'} · 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : (data.sus.interpretation?.acceptability ?? '-'),
        ],
        [
          'Sauro–Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin vs rata-rata global 68`
            : '-',
        ],
        [
          'Sub-Skala Usability vs Learnability',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `${fmtDec(susAdv.usabilitySubscale, 1)} / ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          'Lewis & Sauro (2009): 8 butir Usability vs Q4 & Q10 Learnability',
        ],
        [
          "Reliabilitas Internal (Cronbach's α)",
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation} — ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWeights: [30, 22, 48],
      colAligns: ['left', 'center', 'left'],
    });
    if (sections.susDiagnostics && charts?.susDiagnostics) {
      blocks.push({
        type: 'image',
        png: charts.susDiagnostics,
        caption: 'Profil Kontribusi per Butir SUS (Q1–Q10)',
      });
    }
  }

  if (digest.quotes.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Kutipan Responden Terpilih' });
    for (const q of digest.quotes) {
      blocks.push({
        type: 'bullet',
        text: `"${q.text}" — ${q.participantCode} (${q.taskLabel}${q.seqScore !== null ? `, SEQ ${q.seqScore}/7` : ''})`,
      });
    }
  }

  blocks.push({
    type: 'paragraph',
    text: UTEST_ATTRIBUTION.footerText,
    italic: true,
    justify: false,
    sizeHalfPt: 18,
    colorHex: '71717A',
  });

  return blocks;
}

// =========================================================================
// 3. Single-Study Summary Block Builder (100% Parity with Summary Preview!)
// =========================================================================

function buildSummaryBlocks(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { funnel?: boolean; crossTabs?: boolean };
  activeSegmentLabel?: string;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { data, analytics, meta, sections, activeSegmentLabel, charts } = input;
  const metrics = deriveMetricsForExport(data, analytics);
  const scenarios: TaskScenarioRow[] = (
    data.taskScenarios && data.taskScenarios.length > 0
      ? data.taskScenarios
      : data.tasks.map((t) => ({
          missionId: t.missionId,
          orderIndex: t.orderIndex,
          title: t.title,
          contextText: '',
          instruction: '-',
          hintText: '',
          startUrl: '/',
          successType: 'manual' as const,
          successValue: '',
          checkpointCount: 0,
          objectiveText: formatMissionObjective({
            startUrl: '/',
            successType: 'manual',
            successValue: '',
          }),
        }))
  ).map((sc) => ({
    ...sc,
    objectiveText: meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
  }));

  const blocks: DocBlock[] = [];
  blocks.push({
    type: 'heading',
    level: 1,
    text: `Laporan Evaluasi Usability (Ringkas): ${data.study.title}`,
  });
  blocks.push({
    type: 'paragraph',
    text: `${data.study.targetType === 'prototype' ? 'Prototype Figma' : `Website Live (${data.study.baseUrl})`} · Tanggal: ${meta.reportDate} · ${data.profiles.length} Responden · ${metrics.taskCount} Task${
      activeSegmentLabel ? ` · Segmen: ${activeSegmentLabel}` : ''
    }`,
    italic: true,
    justify: false,
    colorHex: '52525B',
  });

  // 4 Core KPI summary table
  blocks.push({
    type: 'table',
    headers: ['Learnability', 'Efficiency', 'Error Rate', 'Satisfaction (SUS)'],
    rows: [
      [
        `${fmtDec(metrics.learnabilityPct, 1)}%`,
        `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`,
        `${fmtDec(metrics.errorRatePct, 1)}%`,
        data.sus.avgSusScore !== null
          ? `${fmtDec(data.sus.avgSusScore, 1)}${data.sus.interpretation ? ` (${data.sus.interpretation.grade})` : ''}`
          : '-',
      ],
    ],
    colWeights: [25, 25, 25, 25],
    colAligns: ['center', 'center', 'center', 'center'],
    susColIndex: 3,
  });

  if (sections.narrative && data.narrativeSummary) {
    blocks.push({ type: 'heading', level: 2, text: 'Ringkasan Narasi' });
    blocks.push({ type: 'paragraph', text: data.narrativeSummary });
  }

  if (sections.scenarios && scenarios.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Skenario Task' });
    blocks.push({
      type: 'table',
      headers: ['Task', 'Konteks & Instruksi', 'Tujuan Pengujian'],
      rows: scenarios.map((sc) => [
        `Task ${sc.orderIndex}: ${sc.title}`,
        [
          sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
          sc.instruction?.trim() || '-',
        ]
          .filter(Boolean)
          .join('\n'),
        sc.objectiveText,
      ]),
      colWeights: [26, 42, 32],
      colAligns: ['left', 'left', 'left'],
    });
  }

  if (sections.funnel !== false && analytics && analytics.funnel.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Funnel Keberhasilan per Task' });
    if (charts?.taskSuccess) {
      blocks.push({
        type: 'image',
        png: charts.taskSuccess,
        caption: 'Grafik Funnel Keberhasilan per Task',
      });
    }
    blocks.push({
      type: 'table',
      headers: ['Task', 'Sukses Murni', 'Sukses + Petunjuk', 'Gagal / Drop-off', 'Total Berhasil'],
      rows: analytics.funnel.map((f) => {
        const tot = Math.max(1, f.totalAttempts);
        const uPct = f.totalAttempts > 0 ? Math.round((f.unassistedSuccess / tot) * 100) : 0;
        const aPct = f.totalAttempts > 0 ? Math.round((f.assistedSuccess / tot) * 100) : 0;
        const failCount = f.giveUp + f.dropOff;
        const failPct = f.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;
        return [
          `Task ${f.orderIndex}: ${f.title}`,
          `${f.unassistedSuccess} (${uPct}%)`,
          `${f.assistedSuccess} (${aPct}%)`,
          `${failCount} (${failPct}%)`,
          `${f.unassistedSuccess + f.assistedSuccess}/${f.totalAttempts}`,
        ];
      }),
      colWeights: [36, 16, 18, 16, 14],
      colAligns: ['left', 'center', 'center', 'center', 'center'],
    });
  }

  if (sections.quantitative) {
    blocks.push({ type: 'heading', level: 2, text: 'Hasil Kuantitatif per Task' });
    for (const t of data.tasks) {
      blocks.push({ type: 'heading', level: 3, text: `Task ${t.orderIndex}: ${t.title}` });
      const rows = t.quantitative.map((q) => [
        q.participantCode,
        fmtDec(q.durationSec, 2),
        String(q.clickCount),
        String(q.wrongClickCount),
        String(q.offPathCount),
        `${q.rageClickCount} / ${q.deadClickCount}`,
        HINT_LABEL[q.hintSource] ?? q.hintSource,
        formatMissionStatusLabel(q.status),
        `${q.successRatePct}%`,
      ]);
      if (rows.length > 0) {
        rows.push([
          'Rata-rata / Total',
          fmtDec(t.summary.avgDurationSec, 2),
          fmtDec(t.summary.avgClicks, 1),
          String(t.summary.wrongClickTotal),
          String(t.summary.offPathTotal),
          `${t.summary.rageClickTotal} / ${t.summary.deadClickTotal}`,
          '-',
          '-',
          `${t.summary.successRatePct}%`,
        ]);
      } else {
        rows.push(['-', '0,00', '0', '0', '0', '0 / 0', '-', 'Belum ada data', '0%']);
      }
      blocks.push({
        type: 'table',
        headers: [
          'Responden',
          'Waktu (dtk)',
          'Klik',
          'Salah Klik',
          'Nyasar',
          'Rage/Dead',
          'Petunjuk',
          'Status',
          'Success Rate',
        ],
        rows,
        colWeights: [13, 10, 7, 8, 8, 11, 15, 16, 12],
        colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'right'],
        boldLastRow: t.quantitative.length > 0,
        fontSizeHalfPt: 16,
      });
    }
  }

  if (sections.qualitative) {
    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Temuan Kualitatif, Task Issue & Catatan Peneliti',
    });
    for (const t of data.tasks) {
      blocks.push({ type: 'heading', level: 3, text: `Task ${t.orderIndex}: ${t.title}` });
      const rows =
        t.qualitative.length > 0
          ? t.qualitative.map((q) => [
              q.participantCode,
              formatMissionStatusLabel(q.status),
              HINT_LABEL[q.hintSource] ?? q.hintSource,
              q.seqScore !== null ? `${q.seqScore}/7` : '-',
              [
                q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '',
                q.feedbackText || '',
              ]
                .filter(Boolean)
                .join('\n') || '-',
              [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n') || '-',
              q.researcherNote || '-',
            ])
          : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
      blocks.push({
        type: 'table',
        headers: [
          'Resp',
          'Status',
          'Petunjuk',
          'SEQ',
          'Feedback Responden',
          'Task Issue',
          'Catatan Peneliti',
        ],
        rows,
        colWeights: [8, 11, 12, 7, 23, 21, 18],
        colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
        fontSizeHalfPt: 16,
      });
    }
  }

  if (sections.issues && (data.issues?.length ?? 0) > 0) {
    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Sintesis Isu UX (Skala Severity Nielsen 0–4)',
    });
    blocks.push({
      type: 'table',
      headers: ['Severity', 'Judul Isu & Deskripsi', 'Task / Tag', 'Bukti Timestamp Replay'],
      rows: data.issues!.map((iss) => {
        const metaSev = getNielsenSeverityMeta(iss.severity);
        const titleDesc = [iss.title, iss.description?.trim() || ''].filter(Boolean).join('\n');
        const taskTag = [
          iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
          iss.tag || '',
        ]
          .filter(Boolean)
          .join('\n');
        const ev =
          iss.evidence.length > 0
            ? iss.evidence
                .map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)}): ${e.note}`)
                .join('\n')
            : '-';
        return [`${metaSev.code} · ${metaSev.shortLabel}`, titleDesc, taskTag, ev];
      }),
      colWeights: [16, 36, 14, 34],
      colAligns: ['left', 'left', 'left', 'left'],
    });
  }

  if (sections.sus) {
    blocks.push({ type: 'heading', level: 2, text: 'System Usability Scale (SUS)' });
    blocks.push({
      type: 'paragraph',
      text: `Rata-rata Skor SUS: ${data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-'}${
        data.sus.interpretation
          ? ` (${data.sus.interpretation.acceptability}, Grade ${data.sus.interpretation.grade}: ${data.sus.interpretation.adjective})`
          : ''
      }`,
      bold: true,
      justify: false,
    });
    if (charts?.susRuler) {
      blocks.push({
        type: 'image',
        png: charts.susRuler,
        caption: 'Skala Interpretasi Skor SUS (Bangor et al.)',
      });
    }
    blocks.push({
      type: 'table',
      caption: 'Skala Likert',
      headers: ['Skor', 'Keterangan'],
      rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label]),
      colWeights: [20, 80],
      colAligns: ['center', 'left'],
    });
    blocks.push({
      type: 'table',
      caption: 'Rentang Grade SUS (Bangor et al.)',
      headers: ['Grade', 'Keterangan'],
      rows: SUS_GRADE_RANGES.map((g) => [g.grade, g.rangeLabel.replace(/>=/g, '≥').replace(/<=/g, '≤')]),
      colWeights: [24, 76],
      colAligns: ['center', 'left'],
    });
    blocks.push({
      type: 'table',
      caption: 'Daftar 10 Pernyataan SUS (Ganjil: x - 1, Genap: 5 - x, Total × 2,5)',
      headers: ['Kode', 'Pernyataan'],
      rows: SUS_QUESTIONS_ID.map((q) => [
        q.code,
        q.polarity === 'negative' ? `${q.text} (R)` : q.text,
      ]),
      colWeights: [12, 88],
      colAligns: ['center', 'left'],
    });

    const rawRows = data.sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]);
    if (rawRows.length > 0) {
      rawRows.push([
        'Rata-rata',
        ...Array.from({ length: 10 }, (_, idx) =>
          fmtDec(
            data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0) /
              data.sus.rawTable.length,
            1,
          ),
        ),
      ]);
    }
    if (rawRows.length > 0) {
      blocks.push({
        type: 'table',
        caption: 'Tabel Skor Mentah SUS (Q1–Q10)',
        headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
        rows: rawRows,
        colWeights: [18, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2],
        colAligns: [
          'left',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
        ],
        boldLastRow: true,
        fontSizeHalfPt: 17,
      });
    }

    const calcRows = data.sus.calculationTable.map((c) => [
      c.participantCode,
      ...c.convertedScores.map(String),
      String(c.rawSum),
      fmtDec(c.totalScore, 1),
      c.grade,
      c.acceptability,
    ]);
    if (calcRows.length > 0 && data.sus.avgSusScore !== null) {
      calcRows.push([
        'Rata-rata',
        '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
        fmtDec(data.sus.avgSusScore / 2.5, 1),
        fmtDec(data.sus.avgSusScore, 1),
        data.sus.interpretation?.grade ?? '-',
        data.sus.interpretation?.acceptability ?? '-',
      ]);
    }
    if (calcRows.length > 0) {
      blocks.push({
        type: 'table',
        caption: 'Tabel Perhitungan SUS',
        headers: [
          'Resp.',
          'C1',
          'C2',
          'C3',
          'C4',
          'C5',
          'C6',
          'C7',
          'C8',
          'C9',
          'C10',
          'Jml',
          'Skor ×2,5',
          'Gr.',
          'Kategori',
        ],
        rows: calcRows,
        colWeights: [9, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 5.2, 6.5, 7.5, 5.5, 19.5],
        colAligns: [
          'left',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'left',
        ],
        boldLastRow: true,
        susColIndex: 12,
        fontSizeHalfPt: 15,
      });
    }

    if (sections.susDiagnostics && data.sus.calculationTable.length > 0) {
      const diag = computeSusItemDiagnostics(
        data.sus.calculationTable.map((c) => c.convertedScores),
      );
      if (charts?.susDiagnostics) {
        blocks.push({
          type: 'image',
          png: charts.susDiagnostics,
          caption: 'Diagnostik per Butir SUS (Q1–Q10)',
        });
      }
      blocks.push({
        type: 'table',
        caption: 'Diagnostik per Butir (Q1–Q10)',
        headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
        rows: diag.map((d) => [
          d.code,
          d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
          d.text,
          fmtDec(d.avgConverted, 2),
          d.isWeakest ? 'Prioritas' : '-',
        ]),
        colWeights: [9, 13, 50, 14, 14],
        colAligns: ['center', 'center', 'left', 'center', 'center'],
      });
    }
  }

  if (sections.customSurvey && data.customSurvey && data.customSurvey.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Ringkasan Pertanyaan Tambahan' });
    blocks.push({
      type: 'table',
      headers: ['No', 'Pertanyaan Tambahan', 'Tipe', 'Ringkasan Jawaban'],
      rows: data.customSurvey.map((q, idx) => {
        const val =
          q.questionType === 'open_text'
            ? q.responses.map((r) => `${r.participantCode}: ${r.answerValue}`).join('\n') || '-'
            : q.distribution.map((d) => `${d.label}: ${d.count} (${d.pct}%)`).join(', ') +
              (q.questionType === 'scale_5' && q.avgScale !== null
                ? `\nRata-rata: ${fmtDec(q.avgScale, 1)}/5`
                : '');
        return [String(idx + 1), q.prompt, q.questionType, val];
      }),
      colWeights: [7, 36, 15, 42],
      colAligns: ['center', 'left', 'center', 'left'],
    });
  }

  if (sections.profiles && data.profiles.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Profil Responden' });
    const pFields = data.study.profileFields;
    const profileRows = data.profiles.map((p) => [
      p.participantCode,
      p.participantName,
      formatViewportLabel(p.viewportBucket),
      ...pFields.map((f) => p.profile[f.id] ?? '-'),
    ]);
    const profCol = buildSmartProfileColConfig(
      pFields.length > 0 ? [12, 22, 13] : [18, 52, 30],
      ['left', 'left', 'center'],
      pFields.map((f) => f.label),
      profileRows,
      3,
      53,
    );
    blocks.push({
      type: 'table',
      headers: ['Responden', 'Nama', 'Perangkat', ...pFields.map((f) => f.label)],
      rows: profileRows,
      colWeights: profCol.colWeights,
      colAligns: profCol.colAligns,
      fontSizeHalfPt: 16,
    });
  }

  if (sections.crossTabs !== false && data.crossTabs && data.crossTabs.length > 0) {
    let ctIdx = 0;
    buildCrossTabBlocks(
      data.crossTabs,
      'Perbandingan Segmen (Cross-Tab)',
      (lbl) => `Tabel Cross-Tab ${++ctIdx}. ${lbl}`,
      blocks,
    );
  }

  if (charts?.heatmaps && charts.heatmaps.length > 0 && meta.includeHeatmapThumbnails !== false) {
    blocks.push({ type: 'heading', level: 2, text: 'Bukti Visual Heatmap & Pola Klik' });
    for (const hm of charts.heatmaps) {
      blocks.push({
        type: 'image',
        png: hm.png,
        caption: `Task ${hm.visual.orderIndex}: ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
      });
    }
  }

  blocks.push({
    type: 'paragraph',
    text: UTEST_ATTRIBUTION.footerText,
    italic: true,
    justify: false,
    sizeHalfPt: 18,
    colorHex: '71717A',
  });

  return blocks;
}

// =========================================================================
// 4. Combined Multi-Study Academic Block Builder (100% Parity w/ Preview & PDF!)
// =========================================================================

function buildCombinedStudyBlocks(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { merged, meta, sections, charts } = input;
  const opts = merged.options;
  const coverBlocks: DocBlock[] = [];
  const bodyBlocks: DocBlock[] = [];
  let tblNum = 0;
  let figNum = 0;
  const nextTbl = (label: string) => `Tabel ${++tblNum}. ${label}`;
  const nextFig = (label: string) => `Gambar ${++figNum}. ${label}`;
  const nextLetter = makeSectionLetterer();

  const presetLabel =
    opts.preset === 'merged_all'
      ? 'Preset: Gabung Semua'
      : opts.preset === 'separated_by_study'
        ? 'Preset: Pisah per Studi'
        : 'Preset: Kustom';

  // Page 1: Cover
  appendAcademicCoverBlocks(coverBlocks, {
    titleRaw:
      meta.reportTitle ||
      `Evaluasi UI/UX Gabungan (${merged.sources.length} Studi)\ndengan Usability Testing dan System Usability Scale (SUS)`,
    subtitle: `Laporan Gabungan Multi-Studi (${presetLabel})`,
    aliasSummary: merged.sources.map((s) => `${s.alias}: ${s.title}`).join(' · '),
    meta,
    logoPng: charts?.logo,
    fallbackFooterLines: [`LAPORAN GABUNGAN (${merged.sources.length} STUDI)`, meta.reportDate],
  });

  // Latar Belakang & Pendahuluan
  if (sections.narrative) {
    bodyBlocks.push({ type: 'heading', level: 1, text: 'LATAR BELAKANG', center: true, spaceBefore: 0 });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.backgroundText.trim() || merged.defaults.background,
      indent: true,
    });
    bodyBlocks.push({ type: 'heading', level: 1, text: 'PENDAHULUAN', center: true, spaceBefore: 320 });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.introductionText.trim() || merged.defaults.introduction,
      indent: true,
    });
  }

  bodyBlocks.push({
    type: 'heading',
    level: 1,
    text: 'PEMBAHASAN',
    center: true,
    pageBreakBefore: sections.narrative,
  });
  bodyBlocks.push({
    type: 'paragraph',
    text: `Bagian pembahasan ini merangkum hasil evaluasi dari ${merged.sources.length} studi yang digabungkan dengan total ${merged.totalParticipants} responden. Tabel berikut menyajikan daftar referensi studi beserta kode alias yang digunakan pada seluruh tabel data.`,
    indent: true,
  });

  // Legend Table + Warnings
  bodyBlocks.push({
    type: 'table',
    caption: nextTbl('Daftar Studi yang Digabungkan'),
    headers: ['Alias', 'Judul Studi', 'Tipe Target', 'Responden', 'Task', 'Rata-rata SUS'],
    rows: merged.sources.map((s) => [
      s.alias,
      s.title,
      s.targetType === 'prototype' ? 'Prototipe' : 'Web',
      s.participantRangeLabel,
      String(s.taskCount),
      s.avgSusScore !== null ? fmtDec(s.avgSusScore, 1) : '-',
    ]),
    colWeights: [9, 39, 13, 15, 10, 14],
    colAligns: ['center', 'left', 'center', 'center', 'center', 'center'],
  });

  if (merged.warnings.length > 0) {
    bodyBlocks.push({
      type: 'callout',
      title: 'Catatan Penggabungan Data',
      text: merged.warnings.join('\n'),
      accentHex: 'D97706',
      fillHex: 'FFFBEB',
    });
  }

  // A. Task Scenario
  if (sections.scenarios && merged.scenariosMerged.length > 0) {
    bodyBlocks.push({ type: 'heading', level: 2, text: `${nextLetter()}. Task Scenario` });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Task Scenario berfungsi sebagai panduan dan kerangka kerja inti pelaksanaan Usability Testing pada seluruh studi yang digabungkan. Tabel berikut merangkum konteks, instruksi, dan tujuan pengujian tiap tugas.',
      indent: true,
    });
    if (opts.scenarios === 'merged') {
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl(
          opts.taskAlignment === 'parallel'
            ? 'Task Scenario (Gabungan Paralel)'
            : 'Task Scenario (Gabungan Berurutan)',
        ),
        headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
        rows: merged.scenariosMerged.map((sc) => [
          sc.displayNo,
          sc.note ? `${sc.title}\n${sc.note}` : sc.title,
          [
            sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
            sc.instruction?.trim() || '-',
          ]
            .filter(Boolean)
            .join('\n'),
          meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
        ]),
        colWeights: [14, 22, 36, 28],
        colAligns: ['left', 'left', 'left', 'left'],
      });
    } else {
      for (const slice of merged.perStudy) {
        if (slice.scenarios.length === 0) continue;
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(`Task Scenario - ${slice.descriptor.alias} (${slice.descriptor.title})`),
          headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
          rows: slice.scenarios.map((sc) => [
            `Task ${sc.orderIndex}`,
            sc.title,
            [
              sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
              sc.instruction?.trim() || '-',
            ]
              .filter(Boolean)
              .join('\n'),
            meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
          ]),
          colWeights: [11, 21, 38, 30],
          colAligns: ['left', 'left', 'left', 'left'],
        });
      }
    }
  }

  // B. Usability Testing
  if (sections.quantitative || sections.qualitative || sections.issues) {
    bodyBlocks.push({ type: 'heading', level: 2, text: `${nextLetter()}. Usability Testing` });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Usability Testing digunakan untuk menilai kemudahan, kecepatan, dan tingkat kendala pengguna saat menyelesaikan serangkaian skenario tugas terukur pada studi-studi yang dievaluasi.',
      indent: true,
    });
  }

  // B.1 Data Kuantitatif
  if (sections.quantitative) {
    bodyBlocks.push({ type: 'heading', level: 3, text: '1. Data Kuantitatif', indentTwips: 180 });
    if (opts.quantitative === 'merged') {
      for (const tg of merged.tasksMerged) {
        const rows = tg.quantitative.map((q) => [
          q.sourceStudyAlias,
          q.participantCode,
          fmtDec(q.durationSec, 2),
          String(q.clickCount),
          String(q.wrongClickCount),
          String(q.offPathCount),
          `${q.rageClickCount}/${q.deadClickCount}`,
          HINT_LABEL[q.hintSource] ?? q.hintSource,
          formatMissionStatusLabel(q.status),
          `${q.successRatePct}%`,
        ]);
        if (rows.length > 0) {
          rows.push([
            'All',
            'Rata/Tot',
            fmtDec(tg.summary.avgDurationSec, 2),
            fmtDec(tg.summary.avgClicks, 1),
            String(tg.summary.wrongClickTotal),
            String(tg.summary.offPathTotal),
            `${tg.summary.rageClickTotal}/${tg.summary.deadClickTotal}`,
            '-',
            '-',
            `${fmtDec(tg.summary.successRatePct, 1)}%`,
          ]);
        } else {
          rows.push(['-', '-', '0,00', '0', '0', '0', '0/0', '-', 'Belum ada data', '0%']);
        }
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(`Data Kuantitatif ${tg.displayLabel}`),
          headers: [
            'Studi',
            'Resp.',
            'Waktu (s)',
            'Klik',
            'Salah',
            'Nyasar',
            'Rage/Dead',
            'Petunjuk',
            'Status',
            'Success',
          ],
          rows,
          colWeights: [7, 10, 9.5, 7, 7.5, 8.5, 10.5, 13.5, 15.5, 11],
          colAligns: [
            'center',
            'left',
            'right',
            'right',
            'right',
            'right',
            'center',
            'left',
            'left',
            'center',
          ],
          boldLastRow: tg.quantitative.length > 0,
          fontSizeHalfPt: 15,
        });
      }
      appendMetricsStepBreakdownBlocks(bodyBlocks, merged.combinedMetrics, 'kelompok task');
    } else {
      merged.perStudy.forEach((slice, si) => {
        bodyBlocks.push({
          type: 'heading',
          level: 4,
          text: `Studi ${si + 1} (${slice.descriptor.alias}): ${slice.descriptor.title}`,
          italic: true,
          indentTwips: 260,
        });
        for (const tg of slice.tasks) {
          const rows = tg.quantitative.map((q) => [
            q.participantCode,
            fmtDec(q.durationSec, 2),
            String(q.clickCount),
            String(q.wrongClickCount),
            String(q.offPathCount),
            `${q.rageClickCount}/${q.deadClickCount}`,
            HINT_LABEL[q.hintSource] ?? q.hintSource,
            formatMissionStatusLabel(q.status),
            `${q.successRatePct}%`,
          ]);
          if (rows.length > 0) {
            rows.push([
              'Rata-rata / Total',
              fmtDec(tg.summary.avgDurationSec, 2),
              fmtDec(tg.summary.avgClicks, 1),
              String(tg.summary.wrongClickTotal),
              String(tg.summary.offPathTotal),
              `${tg.summary.rageClickTotal}/${tg.summary.deadClickTotal}`,
              '-',
              '-',
              `${fmtDec(tg.summary.successRatePct, 1)}%`,
            ]);
          } else {
            rows.push(['-', '0,00', '0', '0', '0', '0/0', '-', 'Belum ada data', '0%']);
          }
          bodyBlocks.push({
            type: 'table',
            caption: nextTbl(`Data Kuantitatif Task ${tg.orderIndex} - ${slice.descriptor.alias}`),
            headers: [
              'Responden',
              'Waktu (s)',
              'Klik',
              'Salah',
              'Nyasar',
              'Rage/Dead',
              'Petunjuk',
              'Status',
              'Success Rate',
            ],
            rows,
            colWeights: [13, 10, 7, 7.5, 8.5, 11, 14, 17, 12],
            colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
            boldLastRow: tg.quantitative.length > 0,
            fontSizeHalfPt: 16,
          });
        }
        bodyBlocks.push({
          type: 'paragraph',
          text: `Ringkasan ${slice.descriptor.alias}: Learnability ${fmtDec(slice.metrics.learnabilityPct, 2)}% · Efficiency ${fmtDec(slice.metrics.efficiencyAvgSec, 2)} detik · Error Rate ${fmtDec(slice.metrics.errorRatePct, 2)}%.`,
          bold: true,
          justify: false,
          leftIndentTwips: 260,
          spaceAfter: 120,
        });
      });
    }
  }

  // B.2 Data Kualitatif (Previously COMPLETELY MISSING from Combined Word!)
  if (sections.qualitative) {
    bodyBlocks.push({ type: 'heading', level: 3, text: '2. Data Kualitatif', indentTwips: 180 });
    if (opts.qualitative === 'merged') {
      for (const tg of merged.tasksMerged) {
        const rows =
          tg.qualitative.length > 0
            ? tg.qualitative.map((q) => [
                q.sourceStudyAlias,
                q.participantCode,
                formatMissionStatusLabel(q.status),
                HINT_LABEL[q.hintSource] ?? q.hintSource,
                q.seqScore !== null ? `${q.seqScore}/7` : '-',
                [
                  q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '',
                  q.feedbackText || '',
                ]
                  .filter(Boolean)
                  .join('\n') || '-',
                [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n') || '-',
                q.researcherNote || '-',
              ])
            : [['-', '-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(`Data Kualitatif ${tg.displayLabel}`),
          headers: [
            'Studi',
            'Resp.',
            'Status',
            'Petunjuk',
            'SEQ',
            'Feedback Responden',
            'Task Issue',
            'Catatan Peneliti',
          ],
          rows,
          colWeights: [6.5, 8.5, 10.5, 11.5, 6, 21, 19, 17],
          colAligns: ['center', 'left', 'left', 'left', 'center', 'left', 'left', 'left'],
          fontSizeHalfPt: 15,
        });
      }
    } else {
      merged.perStudy.forEach((slice, si) => {
        bodyBlocks.push({
          type: 'heading',
          level: 4,
          text: `Studi ${si + 1} (${slice.descriptor.alias}): ${slice.descriptor.title}`,
          italic: true,
          indentTwips: 260,
        });
        for (const tg of slice.tasks) {
          const rows =
            tg.qualitative.length > 0
              ? tg.qualitative.map((q) => [
                  q.participantCode,
                  formatMissionStatusLabel(q.status),
                  HINT_LABEL[q.hintSource] ?? q.hintSource,
                  q.seqScore !== null ? `${q.seqScore}/7` : '-',
                  [
                    q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '',
                    q.feedbackText || '',
                  ]
                    .filter(Boolean)
                    .join('\n') || '-',
                  [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n') || '-',
                  q.researcherNote || '-',
                ])
              : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
          bodyBlocks.push({
            type: 'table',
            caption: nextTbl(`Data Kualitatif Task ${tg.orderIndex} - ${slice.descriptor.alias}`),
            headers: [
              'Resp.',
              'Status',
              'Petunjuk',
              'SEQ',
              'Feedback Responden',
              'Task Issue',
              'Catatan Peneliti',
            ],
            rows,
            colWeights: [8, 11, 12, 7, 23, 21, 18],
            colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
            fontSizeHalfPt: 16,
          });
        }
      });
    }
  }

  // B.2.a Temuan Masalah
  if (sections.issues) {
    bodyBlocks.push({
      type: 'heading',
      level: 4,
      text: 'a. Temuan Masalah',
      italic: true,
      indentTwips: 360,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Berdasarkan hasil usability testing yang telah dilaksanakan, berikut rangkuman kendala utama beserta tingkat keparahan (skala Nielsen S0–S4) dan sumber bukti sesi.',
      indent: true,
      leftIndentTwips: 360,
      spaceAfter: 90,
    });
    if (opts.issues === 'merged') {
      const issueRows =
        merged.issuesMerged.length > 0
          ? merged.issuesMerged.map((iss, idx) => {
              const m = getNielsenSeverityMeta(iss.severity);
              const ev =
                iss.evidence.length > 0
                  ? iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`).join(', ')
                  : `Task ${iss.missionOrderIndex ?? '-'}`;
              return [
                String(idx + 1),
                iss.sourceStudyAlias,
                iss.title,
                `${m.code} (${m.shortLabel})`,
                iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
                ev,
              ];
            })
          : [['-', '-', 'Belum ada isu terstruktur yang dicatat.', '-', '-', '-']];
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl('Temuan Masalah (Gabungan)'),
        headers: ['No', 'Studi', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
        rows: issueRows,
        colWeights: [5.5, 7.5, 36, 15, 10, 26],
        colAligns: ['center', 'center', 'left', 'center', 'center', 'left'],
      });
      merged.issuesMerged.forEach((iss, idx) => {
        if (!iss.description.trim()) return;
        bodyBlocks.push({
          type: 'paragraph',
          boldPrefix: `Masalah ${idx + 1} [${iss.sourceStudyAlias}] (${iss.title}):`,
          text: iss.description.trim(),
          indent: true,
          spaceAfter: 80,
        });
      });
    } else {
      for (const slice of merged.perStudy) {
        const rows =
          slice.issues.length > 0
            ? slice.issues.map((iss, idx) => {
                const m = getNielsenSeverityMeta(iss.severity);
                const ev =
                  iss.evidence.length > 0
                    ? iss.evidence
                        .map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`)
                        .join(', ')
                    : `Task ${iss.missionOrderIndex ?? '-'}`;
                return [
                  String(idx + 1),
                  iss.title,
                  `${m.code} (${m.shortLabel})`,
                  iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
                  ev,
                ];
              })
            : [['-', 'Belum ada isu terstruktur yang dicatat.', '-', '-', '-']];
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(`Temuan Masalah - ${slice.descriptor.alias}`),
          headers: ['No', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
          rows,
          colWeights: [6, 39, 16, 11, 28],
          colAligns: ['center', 'left', 'center', 'center', 'left'],
        });
        slice.issues.forEach((iss, idx) => {
          if (!iss.description.trim()) return;
          bodyBlocks.push({
            type: 'paragraph',
            boldPrefix: `Masalah ${idx + 1} (${iss.title}):`,
            text: iss.description.trim(),
            indent: true,
            spaceAfter: 80,
          });
        });
      }
    }
  }

  // C. System Usability Scale (SUS)
  if (sections.sus) {
    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. System Usability Scale (SUS)`,
    });
    appendSusCommonIntroBlocks(bodyBlocks, nextTbl);

    const susBuckets =
      opts.sus === 'merged'
        ? [
            {
              key: 'merged',
              heading: '',
              label: 'Gabungan',
              sus: merged.susMerged,
              showStudy: true,
              figLabel: 'Rating scale SUS scores (Gabungan)',
            },
          ]
        : merged.perStudy.map((sl, si) => ({
            key: sl.descriptor.studyId,
            heading: `${si + 1}. SUS Studi ${si + 1} (${sl.descriptor.alias}): ${sl.descriptor.title}`,
            label: sl.descriptor.alias,
            sus: sl.sus,
            showStudy: false,
            figLabel: `Rating scale SUS scores (${sl.descriptor.alias}: ${sl.descriptor.title})`,
          }));

    for (const sb of susBuckets) {
      if (sb.heading) {
        bodyBlocks.push({ type: 'heading', level: 3, text: sb.heading, indentTwips: 180 });
      }

      // Raw SUS Table (Q1-Q10)
      const rawRows = sb.sus.rawTable.map((r) => [
        ...(sb.showStudy ? [r.sourceStudyAlias] : []),
        r.participantCode,
        ...r.answers.map(String),
      ]);
      if (rawRows.length > 0) {
        rawRows.push([
          ...(sb.showStudy ? ['All'] : []),
          'Rata-rata',
          ...sb.sus.rawAvgPerQ.map((v) => fmtDec(v, 1)),
        ]);
      } else {
        rawRows.push(Array.from({ length: sb.showStudy ? 12 : 11 }, () => '-'));
      }
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl(
          sb.showStudy
            ? 'Hasil Skor Responden SUS (Gabungan)'
            : `Hasil Skor Responden SUS - ${sb.label}`,
        ),
        headers: [
          ...(sb.showStudy ? ['Studi'] : []),
          'Resp.',
          'Q1',
          'Q2',
          'Q3',
          'Q4',
          'Q5',
          'Q6',
          'Q7',
          'Q8',
          'Q9',
          'Q10',
        ],
        rows: rawRows,
        colWeights: sb.showStudy
          ? [8, 12, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8]
          : [18, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2, 8.2],
        colAligns: [
          ...(sb.showStudy ? (['center'] as const) : []),
          'left',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
        ],
        boldLastRow: sb.sus.rawTable.length > 0,
        fontSizeHalfPt: 16,
      });

      // Calculation SUS Table (C1-C10)
      const calcRows = sb.sus.calculationTable.map((c) => [
        ...(sb.showStudy ? [c.sourceStudyAlias] : []),
        c.participantCode,
        ...c.convertedScores.map(String),
        String(c.rawSum),
        fmtDec(c.totalScore, 1),
        c.grade,
        c.acceptability,
      ]);
      if (calcRows.length > 0 && sb.sus.avgSusScore !== null) {
        calcRows.push([
          ...(sb.showStudy ? ['All'] : []),
          'Rata-rata',
          '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
          fmtDec(sb.sus.avgSusScore / 2.5, 1),
          fmtDec(sb.sus.avgSusScore, 1),
          sb.sus.interpretation?.grade ?? '-',
          sb.sus.interpretation?.acceptability ?? '-',
        ]);
      } else {
        calcRows.push(Array.from({ length: sb.showStudy ? 16 : 15 }, () => '-'));
      }
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl(
          sb.showStudy
            ? 'Hasil Perhitungan SUS (Gabungan)'
            : `Hasil Perhitungan SUS - ${sb.label}`,
        ),
        headers: [
          ...(sb.showStudy ? ['Studi'] : []),
          'Resp.',
          'C1',
          'C2',
          'C3',
          'C4',
          'C5',
          'C6',
          'C7',
          'C8',
          'C9',
          'C10',
          'Jml',
          'Skor',
          'Gr.',
          'Kategori',
        ],
        rows: calcRows,
        colWeights: sb.showStudy
          ? [6, 10.5, 4.7, 4.7, 4.7, 4.7, 4.7, 4.7, 4.7, 4.7, 4.7, 4.7, 6.2, 7.2, 5.1, 18]
          : [10, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 6.5, 7.5, 5.5, 20.5],
        colAligns: [
          ...(sb.showStudy ? (['center'] as const) : []),
          'left',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'center',
          'left',
        ],
        boldLastRow: sb.sus.calculationTable.length > 0,
        susColIndex: sb.showStudy ? 13 : 12,
        fontSizeHalfPt: 14,
      });

      const rulerImg = charts?.susRulersByKey?.[sb.key] ?? (sb.key === 'merged' ? charts?.susRuler : null);
      const figCap = nextFig(sb.figLabel);
      if (rulerImg) {
        bodyBlocks.push({ type: 'image', png: rulerImg, caption: figCap });
      }

      if (sb.sus.avgSusScore !== null && sb.sus.interpretation) {
        bodyBlocks.push({
          type: 'paragraph',
          text: sb.showStudy
            ? `Pada skor gabungan ${fmtDec(sb.sus.avgSusScore, 1)} (n = ${sb.sus.calculationTable.length}), metrik satisfaction menunjukkan tingkat kepuasan pengguna berada pada kategori "${sb.sus.interpretation.acceptability}", Grade ${sb.sus.interpretation.grade} ("${sb.sus.interpretation.adjective}"). Acuan kategori mengikuti standar Bangor et al. (Not Acceptable < 50, Marginal 50–70, Acceptable > 70).`
            : `Pada ${sb.label}, rata-rata skor SUS adalah ${fmtDec(sb.sus.avgSusScore, 1)} (n = ${sb.sus.calculationTable.length}), berada pada kategori "${sb.sus.interpretation.acceptability}", Grade ${sb.sus.interpretation.grade} ("${sb.sus.interpretation.adjective}").`,
          indent: true,
        });
      }

      if (sections.susDiagnostics && sb.sus.calculationTable.length > 0) {
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(
            sb.showStudy
              ? 'Diagnostik per Butir SUS (Q1–Q10 Gabungan)'
              : `Diagnostik per Butir SUS - ${sb.label}`,
          ),
          headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
          rows: sb.sus.diagnostics.map((d) => [
            d.code,
            d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
            d.text,
            fmtDec(d.avgConverted, 2),
            d.isWeakest ? 'Prioritas' : '-',
          ]),
          colWeights: [9, 13, 50, 14, 14],
          colAligns: ['center', 'center', 'left', 'center', 'center'],
        });
      }
    }

    // Grade Scale Reference Table
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('SUS Score Grade Scale (Bangor et al.)'),
      headers: ['No', 'Grade', 'Keterangan'],
      rows: SUS_GRADE_RANGES.map((g, idx) => [
        String(idx + 1),
        g.grade,
        g.rangeLabel.replace(/>=/g, '≥').replace(/<=/g, '≤'),
      ]),
      colWeights: [14, 24, 62],
      colAligns: ['center', 'center', 'center'],
    });
  }

  // Optional Profil Responden (Previously COMPLETELY MISSING from Combined Word!)
  if (sections.profiles && merged.totalParticipants > 0) {
    bodyBlocks.push({ type: 'heading', level: 2, text: `${nextLetter()}. Profil Responden` });
    bodyBlocks.push({
      type: 'paragraph',
      text: `Tabel berikut merangkum profil demografis dan kategori perangkat dari seluruh ${merged.totalParticipants} responden yang berpartisipasi dalam pengujian.`,
      indent: true,
    });
    if (opts.profiles === 'merged') {
      const labels = merged.unionProfileLabels;
      const profileRows = merged.profilesMerged.map((p) => [
        p.sourceStudyAlias,
        p.participantCode,
        p.participantName,
        formatViewportLabel(p.viewportBucket),
        ...labels.map((lbl) => p.valuesByLabel[lbl] || '-'),
      ]);
      const profCol = buildSmartProfileColConfig(
        labels.length > 0 ? [8, 11, 21, 12] : [12, 16, 46, 26],
        ['center', 'left', 'left', 'center'],
        labels,
        profileRows,
        4,
        48,
      );
      bodyBlocks.push({
        type: 'table',
        caption: nextTbl('Profil Responden (Gabungan Union)'),
        headers: ['Studi', 'Resp.', 'Nama', 'Perangkat', ...labels],
        rows: profileRows,
        colWeights: profCol.colWeights,
        colAligns: profCol.colAligns,
        fontSizeHalfPt: 16,
      });
    } else {
      for (const slice of merged.perStudy) {
        if (slice.profiles.length === 0) continue;
        const labels = slice.profileLabels;
        const profileRows = slice.profiles.map((p) => [
          p.participantCode,
          p.participantName,
          formatViewportLabel(p.viewportBucket),
          ...labels.map((lbl) => p.valuesByLabel[lbl] || '-'),
        ]);
        const profCol = buildSmartProfileColConfig(
          labels.length > 0 ? [12, 22, 13] : [18, 52, 30],
          ['left', 'left', 'center'],
          labels,
          profileRows,
          3,
          53,
        );
        bodyBlocks.push({
          type: 'table',
          caption: nextTbl(`Profil Responden - ${slice.descriptor.alias}`),
          headers: ['Resp.', 'Nama', 'Perangkat', ...labels],
          rows: profileRows,
          colWeights: profCol.colWeights,
          colAligns: profCol.colAligns,
          fontSizeHalfPt: 16,
        });
      }
    }
  }

  // Optional Advanced Statistics & Reliability (ISO 25062 + Sauro-Lewis)
  if (meta.includeStatistics !== false) {
    const susConverted = merged.susMerged.calculationTable.map((c) => c.convertedScores);
    const susAdv = computeSusAdvancedStats(
      susConverted,
      merged.susMerged.calculationTable.map((c) => c.totalScore),
    );
    const compCI = computeAdjustedWaldCI(
      merged.combinedMetrics.totalSuccesses,
      merged.combinedMetrics.totalOpportunities,
    );

    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. Analisis Statistik Lanjutan & Reliabilitas (ISO/IEC 25062 & Sauro–Lewis)`,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: 'Bagian ini menyajikan grafik perbandingan keberhasilan, waktu penyelesaian, profil kontribusi butir SUS, serta ringkasan interval kepercayaan 95% (Adjusted-Wald dan Student\u2011t), Sauro–Lewis CGS, dan uji reliabilitas Cronbach’s α.',
      indent: true,
    });
    if (charts?.taskSuccess) {
      bodyBlocks.push({
        type: 'image',
        png: charts.taskSuccess,
        caption: nextFig('Grafik Perbandingan Tingkat Keberhasilan per Task (Gabungan)'),
      });
    }
    if (charts?.taskDuration) {
      bodyBlocks.push({
        type: 'image',
        png: charts.taskDuration,
        caption: nextFig('Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task (Gabungan)'),
      });
    }
    if (charts?.susDiagnostics && sections.sus && sections.susDiagnostics && susConverted.length > 0) {
      bodyBlocks.push({
        type: 'image',
        png: charts.susDiagnostics,
        caption: nextFig('Profil Kontribusi Rata-rata per Butir SUS Gabungan (Q1–Q10)'),
      });
    }
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Reliabilitas (Gabungan)'),
      headers: ['Indikator Statistik', 'Nilai', 'Standar / Interpretasi'],
      rows: [
        [
          'Completion Rate Gabungan (Adjusted-Wald 95% CI)',
          `${fmtDec(compCI.ratePct, 1)}%`,
          `95% CI: ${fmtDec(compCI.lowPct, 1)}% – ${fmtDec(compCI.highPct, 1)}% (${compCI.successes}/${compCI.trials})`,
        ],
        [
          'SUS Mean ± SD Gabungan (Student\u2011t 95% CI)',
          susAdv.descriptive.n > 0
            ? `${fmtDec(susAdv.descriptive.mean, 1)} ± ${fmtDec(susAdv.descriptive.sd, 1)}`
            : '-',
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `Median ${fmtDec(susAdv.descriptive.median, 1)} · 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : 'Minimal 2 responden untuk SD & CI',
        ],
        [
          'Sauro–Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade}\n(~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin terhadap rata-rata global 68`
            : '-',
        ],
        [
          'Sub-Skala SUS (Usability vs Learnability)',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `Usability ${fmtDec(susAdv.usabilitySubscale, 1)}\nLearnability ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          'Lewis & Sauro (2009): 8 butir Usability vs Q4 & Q10 Learnability',
        ],
        [
          'Uji Reliabilitas SUS (Cronbach’s α)',
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation} — ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWeights: [30, 22, 48],
      colAligns: ['left', 'center', 'left'],
    });
  }

  // Perbandingan Antar Studi / Hasil Perhitungan Metrik (honors opts.metrics!)
  if (opts.metrics === 'separated' && merged.perStudy.length >= 2) {
    bodyBlocks.push({
      type: 'heading',
      level: 2,
      text: `${nextLetter()}. Perbandingan Antar Studi`,
    });
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Hasil Perhitungan Metrik (Per Studi dan Gabungan)'),
      headers: ['Studi', 'Resp.', 'Learnability', 'Efficiency', 'Error Rate', 'SUS', 'Grade', 'Kategori'],
      rows: merged.comparisonRows.map((r) => [
        r.isCombined ? 'Gabungan' : r.alias,
        String(r.participantCount),
        `${fmtDec(r.learnabilityPct, 2)}%`,
        `${fmtDec(r.efficiencyAvgSec, 2)} dtk`,
        `${fmtDec(r.errorRatePct, 2)}%`,
        r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-',
        r.susGrade,
        r.susAcceptability,
      ]),
      colWeights: [16, 8, 13, 13, 12, 10, 9, 19],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
      boldLastRow: true,
      susColIndex: 5,
    });
  } else {
    const susDisplay =
      merged.susMerged.avgSusScore !== null
        ? `${fmtDec(merged.susMerged.avgSusScore, 1)} (Grade ${merged.susMerged.interpretation?.grade ?? '-'}, ${merged.susMerged.interpretation?.acceptability ?? '-'})`
        : '-';
    bodyBlocks.push({
      type: 'table',
      caption: nextTbl('Hasil Perhitungan Metrik (Gabungan)'),
      headers: ['Metrik Usability', `Hasil Data Gabungan (n = ${merged.totalParticipants})`],
      rows: [
        ['Learnability', `${fmtDec(merged.combinedMetrics.learnabilityPct, 2)}%`],
        ['Efficiency', `${fmtDec(merged.combinedMetrics.efficiencyAvgSec, 2)} detik`],
        ['Error Rate', `${fmtDec(merged.combinedMetrics.errorRatePct, 2)}%`],
        ['Satisfaction (SUS)', susDisplay],
      ],
      colWeights: [44, 56],
      colAligns: ['center', 'center'],
    });
  }

  if (sections.narrative) {
    bodyBlocks.push({
      type: 'heading',
      level: 1,
      text: 'PENUTUP',
      center: true,
      pageBreakBefore: true,
    });
    bodyBlocks.push({
      type: 'paragraph',
      text: meta.conclusionText.trim() || merged.defaults.conclusion,
      indent: true,
    });
  }

  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    bodyBlocks.push({
      type: 'heading',
      level: 1,
      text: 'DAFTAR PUSTAKA',
      center: true,
      pageBreakBefore: true,
    });
    for (const ref of refs) {
      bodyBlocks.push({
        type: 'paragraph',
        text: ref.citation,
        richSegments: parseApaCitationSegments(ref.citation),
        justify: false,
        leftIndentTwips: 540,
        hangingIndentTwips: 540,
        sizeHalfPt: 20,
        spaceAfter: 90,
      });
    }
  }

  const frontMatter = buildFrontMatterBlocks(bodyBlocks, meta.marginPreset);
  return [...coverBlocks, ...frontMatter, ...bodyBlocks];
}

// =========================================================================
// 5. Before vs After Comparison Block Builder
// =========================================================================

function formatSignedDelta(delta: number | null, suffix = '', digits = 1): string {
  if (delta === null) return '-';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${fmtDec(delta, digits)}${suffix}`;
}

function directionLabel(dir: 'improved' | 'regressed' | 'unchanged'): string {
  if (dir === 'improved') return 'Membaik';
  if (dir === 'regressed') return 'Menurun';
  return 'Stabil';
}

function buildBeforeAfterBlocks(input: {
  baseline: MergeableReportBundle;
  followup: MergeableReportBundle;
  reportDate: string;
  chart?: RenderedChartPng | null;
}): DocBlock[] {
  const { baseline, followup, reportDate, chart } = input;
  const cmp: BeforeAfterComparisonResult = buildBeforeAfterComparison(baseline, followup);
  const blocks: DocBlock[] = [];

  blocks.push({
    type: 'heading',
    level: 1,
    text: `Komparasi Iterasi (Before vs After): ${baseline.study.title} → ${followup.study.title}`,
  });
  blocks.push({
    type: 'paragraph',
    text: `Tanggal: ${reportDate} · Before: ${baseline.study.title} (n=${cmp.baselineRespondents}) · After: ${followup.study.title} (n=${cmp.followupRespondents})`,
    italic: true,
    justify: false,
    colorHex: '52525B',
  });
  blocks.push({
    type: 'callout',
    title: 'Ringkasan Perubahan Antar Iterasi',
    text: cmp.summaryText,
    accentHex: '0068FF',
    fillHex: 'F0F7FF',
  });

  blocks.push({ type: 'heading', level: 2, text: 'Perbandingan 4 Metrik Utama' });
  blocks.push({
    type: 'table',
    headers: ['Metrik Usability', 'Before', 'After', 'Delta (Δ)', 'Arah Perubahan'],
    rows: [
      [
        'Learnability (Success)',
        cmp.learnability.before !== null ? `${fmtDec(cmp.learnability.before, 1)}%` : '-',
        cmp.learnability.after !== null ? `${fmtDec(cmp.learnability.after, 1)}%` : '-',
        formatSignedDelta(cmp.learnability.delta, '%'),
        directionLabel(cmp.learnability.direction),
      ],
      [
        'Efficiency (Waktu)',
        cmp.efficiencySec.before !== null ? `${fmtDec(cmp.efficiencySec.before, 1)} dtk` : '-',
        cmp.efficiencySec.after !== null ? `${fmtDec(cmp.efficiencySec.after, 1)} dtk` : '-',
        formatSignedDelta(cmp.efficiencySec.delta, ' dtk'),
        directionLabel(cmp.efficiencySec.direction),
      ],
      [
        'Error Rate',
        cmp.errorRate.before !== null ? `${fmtDec(cmp.errorRate.before, 1)}%` : '-',
        cmp.errorRate.after !== null ? `${fmtDec(cmp.errorRate.after, 1)}%` : '-',
        formatSignedDelta(cmp.errorRate.delta, '%'),
        directionLabel(cmp.errorRate.direction),
      ],
      [
        'Satisfaction (SUS)',
        cmp.susScore.before !== null ? fmtDec(cmp.susScore.before, 1) : '-',
        cmp.susScore.after !== null ? fmtDec(cmp.susScore.after, 1) : '-',
        formatSignedDelta(cmp.susScore.delta, ''),
        directionLabel(cmp.susScore.direction),
      ],
    ],
    colWeights: [28, 18, 18, 18, 18],
    colAligns: ['left', 'center', 'center', 'center', 'center'],
  });

  if (chart) {
    blocks.push({
      type: 'image',
      png: chart,
      caption: 'Grafik Perbandingan Keberhasilan per Task (Before vs After)',
    });
  }

  if (cmp.tasks.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Tabel Rincian Delta per Task' });
    blocks.push({
      type: 'table',
      headers: [
        'Task',
        'Success (Before → After)',
        'Δ Success',
        'Waktu (Before → After)',
        'Δ Waktu',
        'Δ Error Rate',
      ],
      rows: cmp.tasks.map((t) => [
        `Task ${t.orderIndex}: ${t.displayTitle}`,
        `${t.successRate.before !== null ? `${fmtDec(t.successRate.before, 1)}%` : '-'} → ${t.successRate.after !== null ? `${fmtDec(t.successRate.after, 1)}%` : '-'}`,
        formatSignedDelta(t.successRate.delta, '%'),
        `${t.avgDurationSec.before !== null ? `${fmtDec(t.avgDurationSec.before, 1)} dtk` : '-'} → ${t.avgDurationSec.after !== null ? `${fmtDec(t.avgDurationSec.after, 1)} dtk` : '-'}`,
        formatSignedDelta(t.avgDurationSec.delta, ' dtk'),
        formatSignedDelta(t.errorRate.delta, '%'),
      ]),
      colWeights: [28, 18, 13, 18, 12, 11],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center'],
      fontSizeHalfPt: 16,
    });
  }

  blocks.push({
    type: 'paragraph',
    text: UTEST_ATTRIBUTION.footerText,
    italic: true,
    justify: false,
    sizeHalfPt: 18,
    colorHex: '71717A',
  });

  return blocks;
}

// =========================================================================
// Public Export API
// =========================================================================

export function buildSingleAcademicMarkdown(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { funnel?: boolean; crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
}): string {
  const mode = input.format ?? 'academic';
  const blocks =
    mode === 'academic'
      ? buildSingleStudyBlocks(input)
      : mode === 'summary'
        ? buildSummaryBlocks(input)
        : buildExecutiveBlocks(input);
  return renderBlocksToMarkdown(blocks);
}

export function buildSingleAcademicDocxBytes(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { funnel?: boolean; crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
  charts?: PreRenderedReportCharts;
}): Uint8Array {
  const mode = input.format ?? 'academic';
  const blocks =
    mode === 'academic'
      ? buildSingleStudyBlocks(input)
      : mode === 'summary'
        ? buildSummaryBlocks(input)
        : buildExecutiveBlocks(input);
  return renderBlocksToDocxBytes(blocks, {
    marginPreset: mode === 'academic' ? input.meta.marginPreset : 'standard',
    fontFamily: mode === 'academic' ? 'Times New Roman' : 'Calibri',
    hasCoverPage: mode === 'academic',
    footerLeftText: mode === 'academic' ? undefined : UTEST_ATTRIBUTION.footerText,
    documentTitle:
      mode === 'academic'
        ? (input.meta.reportTitle || input.data.study.title).replace(/\n/g, ' ')
        : `Laporan Usability - ${input.data.study.title}`,
  });
}

export function buildSingleAcademicDocx(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { funnel?: boolean; crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
}): Blob {
  const bytes = buildSingleAcademicDocxBytes(input);
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  );
}

export async function buildSingleReportDocxWithCharts(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { funnel?: boolean; crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  const mode = input.format ?? 'academic';
  const chartVariant = mode === 'academic' ? 'academic' : 'semantic';
  const metrics = deriveMetricsForExport(input.data, input.analytics);
  const susConverted = input.data.sus.calculationTable.map((c) => c.convertedScores);
  const digest = buildExecutiveDigest({
    studyTitle: input.data.study.title,
    participantCount: input.data.profiles.length,
    metrics,
    tasks: input.data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: input.data.sus.avgSusScore,
    issues: input.data.issues ?? [],
  });
  const taskChartData = buildTaskChartDataForExport(input.data, digest);
  const susDiag = computeSusItemDiagnostics(susConverted);

  const [logoPng, heatmaps] = await Promise.all([
    mode === 'academic' && input.meta.logoDataUrl
      ? renderLogoDataUrlToPng(input.meta.logoDataUrl)
      : Promise.resolve(null),
    (async () => {
      const list: { visual: ReportTaskVisual; png: RenderedChartPng }[] = [];
      if (input.meta.includeHeatmapThumbnails !== false && input.visuals && input.visuals.length > 0) {
        for (const v of input.visuals.slice(0, 6)) {
          const png = await renderHeatmapVisualPng(v);
          if (png) list.push({ visual: v, png });
        }
      }
      return list;
    })(),
  ]);

  const charts: PreRenderedReportCharts = {
    logo: logoPng,
    taskSuccess: renderTaskSuccessChartPng(taskChartData, chartVariant),
    taskDuration: renderTaskDurationChartPng(taskChartData, chartVariant),
    susRuler:
      input.sections.sus && input.data.sus.avgSusScore !== null
        ? renderSusRulerChartPng(input.data.sus.avgSusScore, chartVariant)
        : null,
    susDiagnostics:
      input.sections.sus && input.sections.susDiagnostics && susConverted.length > 0
        ? renderSusDiagnosticsChartPng(susDiag, chartVariant)
        : null,
    heatmaps,
  };

  const bytes = buildSingleAcademicDocxBytes({ ...input, charts });
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  );
}

export function buildCombinedAcademicMarkdown(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}): string {
  return renderBlocksToMarkdown(buildCombinedStudyBlocks(input));
}

export function buildCombinedAcademicDocxBytes(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  charts?: PreRenderedReportCharts;
}): Uint8Array {
  return renderBlocksToDocxBytes(buildCombinedStudyBlocks(input), {
    marginPreset: input.meta.marginPreset ?? 'standard',
    fontFamily: 'Times New Roman',
    hasCoverPage: true,
    documentTitle: (
      input.meta.reportTitle || `Evaluasi UI/UX Gabungan (${input.merged.sources.length} Studi)`
    ).replace(/\n/g, ' '),
  });
}

export function buildCombinedAcademicDocx(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  charts?: PreRenderedReportCharts;
}): Blob {
  const bytes = buildCombinedAcademicDocxBytes(input);
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  );
}

export async function buildCombinedReportDocxWithCharts(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}): Promise<Blob> {
  const { merged, meta, sections } = input;
  const logoPng = meta.logoDataUrl ? await renderLogoDataUrlToPng(meta.logoDataUrl) : null;
  const taskChartData = buildCombinedTaskChartData(merged);

  const susRulersByKey: Record<string, RenderedChartPng | null> = {};
  if (sections.sus) {
    if (merged.options.sus === 'merged') {
      susRulersByKey.merged =
        merged.susMerged.avgSusScore !== null
          ? renderSusRulerChartPng(merged.susMerged.avgSusScore, 'academic')
          : null;
    } else {
      for (const sl of merged.perStudy) {
        susRulersByKey[sl.descriptor.studyId] =
          sl.sus.avgSusScore !== null
            ? renderSusRulerChartPng(sl.sus.avgSusScore, 'academic')
            : null;
      }
    }
  }

  const charts: PreRenderedReportCharts = {
    logo: logoPng,
    taskSuccess:
      meta.includeStatistics !== false ? renderTaskSuccessChartPng(taskChartData, 'academic') : null,
    taskDuration:
      meta.includeStatistics !== false ? renderTaskDurationChartPng(taskChartData, 'academic') : null,
    susRuler: susRulersByKey.merged ?? null,
    susRulersByKey,
    susDiagnostics:
      meta.includeStatistics !== false &&
      sections.sus &&
      sections.susDiagnostics &&
      merged.susMerged.calculationTable.length > 0
        ? renderSusDiagnosticsChartPng(merged.susMerged.diagnostics, 'academic')
        : null,
  };

  return buildCombinedAcademicDocx({ ...input, charts });
}

export function buildBeforeAfterMarkdown(input: {
  baseline: MergeableReportBundle;
  followup: MergeableReportBundle;
  reportDate: string;
}): string {
  return renderBlocksToMarkdown(buildBeforeAfterBlocks(input));
}

export function buildBeforeAfterDocxBytes(input: {
  baseline: MergeableReportBundle;
  followup: MergeableReportBundle;
  reportDate: string;
  chart?: RenderedChartPng | null;
}): Uint8Array {
  return renderBlocksToDocxBytes(buildBeforeAfterBlocks(input), {
    marginPreset: 'standard',
    fontFamily: 'Calibri',
    hasCoverPage: false,
    footerLeftText: UTEST_ATTRIBUTION.footerText,
    documentTitle: `Komparasi Before vs After: ${input.baseline.study.title} -> ${input.followup.study.title}`,
  });
}

export function buildBeforeAfterDocxWithCharts(input: {
  baseline: MergeableReportBundle;
  followup: MergeableReportBundle;
  reportDate: string;
}): Blob {
  const cmp = buildBeforeAfterComparison(input.baseline, input.followup);
  const chart = renderBeforeAfterChartPng(cmp);
  const bytes = buildBeforeAfterDocxBytes({ ...input, chart });
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  );
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
