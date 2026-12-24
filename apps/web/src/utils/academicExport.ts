import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  UTEST_ATTRIBUTION,
  buildAcademicDefaultSections,
  buildExecutiveDigest,
  computeAdjustedWaldCI,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
  computeUsabilityMetrics,
  formatMissionObjective,
  getNielsenSeverityMeta,
  getSusInterpretation,
  selectApaReferences,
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
  renderHeatmapVisualPng,
  renderSusDiagnosticsChartPng,
  renderSusRulerChartPng,
  renderTaskDurationChartPng,
  renderTaskSuccessChartPng,
  type RenderedChartPng,
} from './reportChartImages.js';

// =========================================================================
// Minimal zero-dependency ZIP (STORE method 0) + OOXML Word (.docx) builder
// Opens cleanly in Microsoft Word, Google Docs, and LibreOffice Writer.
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

function escapeXml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mdCell(raw: string): string {
  return String(raw ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

interface DocBlockHeading {
  type: 'heading';
  level: 1 | 2 | 3;
  text: string;
  center?: boolean;
}

interface DocBlockParagraph {
  type: 'paragraph';
  text: string;
  bold?: boolean;
  italic?: boolean;
  center?: boolean;
  indent?: boolean;
}

interface DocBlockBullet {
  type: 'bullet';
  text: string;
}

interface DocBlockTable {
  type: 'table';
  caption?: string;
  headers: string[];
  rows: string[][];
  boldLastRow?: boolean;
  susColIndex?: number;
}

interface DocBlockPageBreak {
  type: 'pageBreak';
}

interface DocBlockImage {
  type: 'image';
  png: RenderedChartPng;
  caption?: string;
  alt?: string;
}

type DocBlock =
  | DocBlockHeading
  | DocBlockParagraph
  | DocBlockBullet
  | DocBlockTable
  | DocBlockImage
  | DocBlockPageBreak;

function susCellFillHex(cellText: string, isSummary: boolean): string | null {
  if (isSummary) return 'F4F4F5';
  const num = Number(cellText.replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  if (num > 70) return 'ECFDF5';
  if (num >= 50) return 'FEF9C3';
  return 'FFE4E6';
}

function renderBlocksToMarkdown(blocks: DocBlock[]): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      lines.push('', '---', '');
    } else if (b.type === 'heading') {
      lines.push(`${'#'.repeat(b.level)} ${b.text}`, '');
    } else if (b.type === 'paragraph') {
      const text = b.bold ? `**${b.text}**` : b.italic ? `*${b.text}*` : b.text;
      lines.push(text, '');
    } else if (b.type === 'bullet') {
      lines.push(`- ${b.text}`);
    } else if (b.type === 'image') {
      if (b.caption) lines.push(`*[${b.caption}]*`, '');
    } else if (b.type === 'table') {
      if (b.caption) lines.push(`**${b.caption}**`, '');
      lines.push(`| ${b.headers.map(mdCell).join(' | ')} |`);
      lines.push(`| ${b.headers.map(() => '---').join(' | ')} |`);
      b.rows.forEach((row, idx) => {
        const isLastBold = Boolean(b.boldLastRow && idx === b.rows.length - 1);
        const formatted = row.map((cell) => {
          const clean = mdCell(cell);
          return isLastBold && clean ? `**${clean}**` : clean;
        });
        lines.push(`| ${formatted.join(' | ')} |`);
      });
      lines.push('');
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

function renderBlocksToDocxBytes(
  blocks: DocBlock[],
  marginPreset: ReportMarginPreset = 'standard',
): Uint8Array {
  const bodyXml: string[] = [];
  const mediaFiles: { name: string; content: Uint8Array; rId: string }[] = [];
  const isKampus = marginPreset === 'kampus_4433';
  const pgMar = isKampus
    ? { top: 2268, right: 1701, bottom: 1701, left: 2268 } // 4-4-3-3 cm
    : { top: 1134, right: 1134, bottom: 1134, left: 1134 }; // 2 cm standard
  const usableTwips = 11906 - pgMar.left - pgMar.right;
  const maxImgWidthEmu = Math.round((usableTwips / 1440) * 914400);

  const xmlTextRuns = (text: string, opts?: { bold?: boolean; italic?: boolean; sizeHalfPt?: number }) => {
    const rPrParts = [
      `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>`,
      opts?.bold ? '<w:b/>' : '',
      opts?.italic ? '<w:i/>' : '',
      opts?.sizeHalfPt ? `<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>` : '',
    ]
      .filter(Boolean)
      .join('');
    const lines = String(text ?? '').split('\n');
    return lines
      .map(
        (ln, i) =>
          `<w:r><w:rPr>${rPrParts}</w:rPr>${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${escapeXml(ln)}</w:t></w:r>`,
      )
      .join('');
  };

  for (const b of blocks) {
    if (b.type === 'pageBreak') {
      bodyXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    } else if (b.type === 'image') {
      const imgNum = mediaFiles.length + 1;
      const rId = `rIdImg${imgNum}`;
      mediaFiles.push({
        name: `word/media/image${imgNum}.png`,
        content: b.png.bytes,
        rId,
      });
      const aspect = b.png.height / Math.max(1, b.png.width);
      const maxH = Math.round(5.2 * 914400);
      let cx = maxImgWidthEmu;
      let cy = Math.round(cx * aspect);
      if (cy > maxH) {
        cy = maxH;
        cx = Math.round(cy / Math.max(0.01, aspect));
      }
      const descr = escapeXml(b.alt || b.caption || `Gambar ${imgNum}`);
      bodyXml.push(
        `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="60"/></w:pPr><w:r><w:drawing>` +
          `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
          `<wp:extent cx="${cx}" cy="${cy}"/>` +
          `<wp:docPr id="${imgNum}" name="Picture ${imgNum}" descr="${descr}"/>` +
          `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
          `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
          `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
          `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
          `<pic:nvPicPr><pic:cNvPr id="${imgNum}" name="image${imgNum}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
          `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
          `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
          `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
      );
      if (b.caption) {
        bodyXml.push(
          `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="160"/></w:pPr>${xmlTextRuns(b.caption, { bold: true, sizeHalfPt: 19 })}</w:p>`,
        );
      }
    } else if (b.type === 'heading') {
      const styleId = b.level === 1 ? 'Heading1' : b.level === 2 ? 'Heading2' : 'Heading3';
      const jc = b.center ? '<w:jc w:val="center"/>' : '';
      const sz = b.level === 1 ? 26 : b.level === 2 ? 24 : 22;
      bodyXml.push(
        `<w:p><w:pPr><w:pStyle w:val="${styleId}"/>${jc}<w:spacing w:before="200" w:after="100"/></w:pPr>${xmlTextRuns(b.text, { bold: true, sizeHalfPt: sz })}</w:p>`,
      );
    } else if (b.type === 'paragraph') {
      const jc = b.center ? '<w:jc w:val="center"/>' : '<w:jc w:val="both"/>';
      const ind = b.indent ? '<w:ind w:firstLine="560"/>' : '';
      for (const para of b.text.split(/\n\s*\n/)) {
        const trimmed = para.trim();
        if (!trimmed) continue;
        bodyXml.push(
          `<w:p><w:pPr>${jc}${ind}<w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>${xmlTextRuns(trimmed, { bold: b.bold, italic: b.italic, sizeHalfPt: 22 })}</w:p>`,
        );
      }
    } else if (b.type === 'bullet') {
      bodyXml.push(
        `<w:p><w:pPr><w:ind w:left="540" w:hanging="240"/><w:spacing w:after="60"/></w:pPr>${xmlTextRuns(`•  ${b.text}`, { sizeHalfPt: 21 })}</w:p>`,
      );
    } else if (b.type === 'table') {
      const colCount = Math.max(1, b.headers.length);
      const cellW = Math.floor(usableTwips / colCount);
      const borders =
        '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="18181B"/>' +
        '<w:left w:val="single" w:sz="4" w:space="0" w:color="18181B"/>' +
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="18181B"/>' +
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="18181B"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="27272A"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="27272A"/>' +
        '</w:tblBorders>';
      const tblPr =
        `<w:tblPr><w:tblW w:w="${usableTwips}" w:type="dxa"/>${borders}` +
        '<w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar>' +
        '</w:tblPr>';

      const headerCells = b.headers
        .map(
          (h) =>
            `<w:tc><w:tcPr><w:tcW w:w="${cellW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F4F4F5"/></w:tcPr>` +
            `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="0"/></w:pPr>${xmlTextRuns(h, { bold: true, sizeHalfPt: 18 })}</w:p></w:tc>`,
        )
        .join('');
      const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells}</w:tr>`;

      const dataRows = b.rows
        .map((row, rIdx) => {
          const isLastBold = Boolean(b.boldLastRow && rIdx === b.rows.length - 1);
          const cells = row
            .map((cell, cIdx) => {
              const tint =
                b.susColIndex === cIdx ? susCellFillHex(cell, isLastBold) : isLastBold ? 'F4F4F5' : null;
              const shd = tint ? `<w:shd w:val="clear" w:color="auto" w:fill="${tint}"/>` : '';
              return (
                `<w:tc><w:tcPr><w:tcW w:w="${cellW}" w:type="dxa"/>${shd}</w:tcPr>` +
                `<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${xmlTextRuns(cell, { bold: isLastBold, sizeHalfPt: 18 })}</w:p></w:tc>`
              );
            })
            .join('');
          return `<w:tr>${cells}</w:tr>`;
        })
        .join('');

      bodyXml.push(`<w:tbl>${tblPr}${headerRow}${dataRows}</w:tbl>`);
      if (b.caption) {
        bodyXml.push(
          `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="180"/></w:pPr>${xmlTextRuns(b.caption, { bold: true, sizeHalfPt: 20 })}</w:p>`,
        );
      } else {
        bodyXml.push('<w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>');
      }
    }
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    '<w:body>' +
    bodyXml.join('') +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${pgMar.top}" w:right="${pgMar.right}" w:bottom="${pgMar.bottom}" w:left="${pgMar.left}"/></w:sectPr>` +
    '</w:body></w:document>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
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
    mediaRels +
    '</Relationships>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
    '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="22"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>' +
    '</w:styles>';

  return buildZipStore([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'word/_rels/document.xml.rels', content: docRelsXml },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'word/document.xml', content: documentXml },
    ...mediaFiles.map((m) => ({ name: m.name, content: m.content })),
  ]);
}

// =========================================================================
// Single-Study Document Block Builder
// =========================================================================

function buildCrossTabBlocks(
  crossTabs: SegmentCrossTabGroup[],
  nextTbl: (label: string) => string,
  blocks: DocBlock[],
): void {
  if (crossTabs.length === 0) return;
  blocks.push({ type: 'heading', level: 2, text: 'Segmentasi & Perbandingan Antar Segmen (Cross-Tab)' });
  for (const grp of crossTabs) {
    blocks.push({
      type: 'table',
      caption: nextTbl(`Perbandingan Metrik per Segmen (${grp.dimensionLabel})`),
      headers: ['Segmen', 'Resp.', 'Completion', 'Learnability', 'Efficiency', 'Error Rate', 'SUS', 'Grade', 'Kategori'],
      rows: grp.rows.map((r) => [
        r.segmentLabel,
        String(r.respondentCount),
        `${fmtDec(r.completionRatePct, 1)}%`,
        `${fmtDec(r.learnabilityPct, 2)}%`,
        `${fmtDec(r.efficiencyAvgSec, 2)} dtk`,
        `${fmtDec(r.errorRatePct, 2)}%`,
        r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-',
        r.susGrade,
        r.susAcceptability,
      ]),
      boldLastRow: true,
      susColIndex: 6,
    });
  }
}

interface PreRenderedReportCharts {
  taskSuccess?: RenderedChartPng | null;
  taskDuration?: RenderedChartPng | null;
  susRuler?: RenderedChartPng | null;
  susDiagnostics?: RenderedChartPng | null;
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

function buildSingleStudyBlocks(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { data, analytics, meta, sections, activeSegmentLabel, charts } = input;
  const blocks: DocBlock[] = [];
  let tblNum = 0;
  const nextTbl = (label: string) => `Tabel ${++tblNum}. ${label}`;

  const metrics: UsabilityMetricsSummary =
    data.usabilityMetrics ??
    analytics?.usabilityMetrics ??
    computeUsabilityMetrics(
      data.tasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.quantitative.length,
        unassistedSuccessCount: t.issueSummary.unassistedSuccessCount,
        assistedSuccessCount: t.quantitative.filter((q) => q.status === 'success' && q.usedHint).length,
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
    );

  const scenarios: TaskScenarioRow[] =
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
          successType: 'manual',
          successValue: '',
          checkpointCount: 0,
          objectiveText: formatMissionObjective({ startUrl: '/', successType: 'manual', successValue: '' }),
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

  // Cover
  blocks.push({
    type: 'heading',
    level: 1,
    text: (
      meta.reportTitle ||
      `Evaluasi UI/UX ${data.study.title} dengan Usability Testing dan System Usability Scale (SUS)`
    ).replace(/\n/g, ' '),
    center: true,
  });
  if (activeSegmentLabel) {
    blocks.push({ type: 'paragraph', text: `Filter Segmen Aktif: ${activeSegmentLabel}`, italic: true, center: true });
  }
  const authors = parseAcademicAuthors(meta.authorsText);
  if (meta.groupName.trim()) {
    blocks.push({ type: 'paragraph', text: `Disusun oleh: ${meta.groupName.trim()}`, bold: true, center: true });
  }
  for (const a of authors) {
    blocks.push({ type: 'paragraph', text: a.id ? `${a.name} (${a.id})` : a.name, center: true });
  }
  if (meta.supervisorName.trim()) {
    blocks.push({
      type: 'paragraph',
      text: `${meta.supervisorLabel.trim() || 'Dosen Pengampu:'} ${meta.supervisorName.trim()}`,
      center: true,
    });
  }
  if (meta.institutionLines.trim()) {
    blocks.push({ type: 'paragraph', text: meta.institutionLines.trim().replace(/\n/g, ' — '), bold: true, center: true });
  }
  blocks.push({ type: 'paragraph', text: meta.reportDate, center: true });
  blocks.push({ type: 'pageBreak' });

  if (sections.narrative) {
    blocks.push({ type: 'heading', level: 1, text: 'LATAR BELAKANG', center: true });
    blocks.push({ type: 'paragraph', text: meta.backgroundText.trim() || defaults.background, indent: true });
    blocks.push({ type: 'heading', level: 1, text: 'PENDAHULUAN', center: true });
    blocks.push({ type: 'paragraph', text: meta.introductionText.trim() || defaults.introduction, indent: true });
  }

  blocks.push({ type: 'heading', level: 1, text: 'PEMBAHASAN', center: true });

  if (sections.scenarios && scenarios.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'A. Task Scenario' });
    blocks.push({
      type: 'table',
      caption: nextTbl('Task Scenario'),
      headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
      rows: scenarios.map((sc) => [
        `Task ${sc.orderIndex}`,
        sc.title,
        [sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '', sc.instruction?.trim() || '-'].filter(Boolean).join('\n'),
        meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
      ]),
    });
  }

  if (sections.quantitative || sections.qualitative || sections.issues) {
    blocks.push({ type: 'heading', level: 2, text: 'B. Usability Testing' });
  }

  if (sections.quantitative) {
    blocks.push({ type: 'heading', level: 3, text: '1. Data Kuantitatif' });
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
      }
      blocks.push({
        type: 'table',
        caption: nextTbl(`Data Kuantitatif Task ${t.orderIndex} (${t.title})`),
        headers: ['Responden', 'Waktu (s)', 'Klik', 'Salah', 'Nyasar', 'Rage/Dead', 'Petunjuk', 'Status', 'Success Rate'],
        rows: rows.length > 0 ? rows : [['-', '0,00', '0', '0', '0', '0/0', '-', 'Belum ada data', '0%']],
        boldLastRow: rows.length > 0,
      });
    }
    blocks.push({
      type: 'bullet',
      text: `Learnability (Success Rate): ${metrics.totalSuccesses} / ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.learnabilityPct, 2)}% (tanpa petunjuk: ${fmtDec(metrics.unassistedLearnabilityPct, 2)}%).`,
    });
    blocks.push({
      type: 'bullet',
      text: `Efficiency (Rata-rata Waktu): ${fmtDec(metrics.efficiencyAvgSec, 2)} detik.`,
    });
    blocks.push({
      type: 'bullet',
      text: `Error Rate: ${metrics.totalErrorAttempts} / ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.errorRatePct, 2)}%.`,
    });
  }

  if (sections.qualitative) {
    blocks.push({ type: 'heading', level: 3, text: '2. Data Kualitatif' });
    for (const t of data.tasks) {
      const rows =
        t.qualitative.length > 0
          ? t.qualitative.map((q) => [
              q.participantCode,
              formatMissionStatusLabel(q.status),
              HINT_LABEL[q.hintSource] ?? q.hintSource,
              q.seqScore !== null ? `${q.seqScore}/7` : '-',
              [q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '', q.feedbackText].filter(Boolean).join(' ') || '-',
              [q.autoFlags.join('; '), q.usabilityIssue].filter(Boolean).join(' — ') || '-',
              q.researcherNote || '-',
            ])
          : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
      blocks.push({
        type: 'table',
        caption: nextTbl(`Data Kualitatif Task ${t.orderIndex}`),
        headers: ['Resp.', 'Status', 'Petunjuk', 'SEQ', 'Feedback Responden', 'Task Issue', 'Catatan Peneliti'],
        rows,
      });
    }
  }

  if (sections.issues) {
    blocks.push({ type: 'heading', level: 3, text: 'a. Temuan Masalah' });
    const rows =
      issues.length > 0
        ? issues.map((iss, idx) => {
            const sev = getNielsenSeverityMeta(iss.severity);
            const ev = iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`).join(', ') || '-';
            return [String(idx + 1), iss.title, `${sev.code} (${sev.shortLabel})`, iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum', ev];
          })
        : [['-', 'Belum ada isu terstruktur.', '-', '-', '-']];
    blocks.push({
      type: 'table',
      caption: nextTbl('Temuan Masalah'),
      headers: ['No', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
      rows,
    });
  }

  if (sections.sus) {
    blocks.push({ type: 'heading', level: 2, text: 'C. System Usability Scale (SUS)' });
    blocks.push({
      type: 'table',
      caption: nextTbl('Skala Likert'),
      headers: ['No', 'Skala', 'Skor'],
      rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label, String(l.score)]),
    });
    blocks.push({
      type: 'table',
      caption: nextTbl('Daftar Pertanyaan Kuesioner SUS'),
      headers: ['No', 'Pertanyaan (Question)'],
      rows: SUS_QUESTIONS_ID.map((q) => [q.code, q.polarity === 'negative' ? `${q.text} (R)` : q.text]),
    });

    const rawRows = data.sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]);
    if (rawRows.length > 0) {
      rawRows.push([
        'Rata-rata',
        ...Array.from({ length: 10 }, (_, idx) =>
          fmtDec(data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0) / data.sus.rawTable.length, 1),
        ),
      ]);
    }
    blocks.push({
      type: 'table',
      caption: nextTbl('Hasil Skor Responden SUS'),
      headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
      rows: rawRows.length > 0 ? rawRows : [['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']],
      boldLastRow: rawRows.length > 0,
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
    }
    blocks.push({
      type: 'table',
      caption: nextTbl('Hasil Perhitungan SUS'),
      headers: ['Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
      rows: calcRows.length > 0 ? calcRows : [['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']],
      boldLastRow: calcRows.length > 0,
      susColIndex: 12,
    });

    blocks.push({
      type: 'table',
      caption: nextTbl('SUS Score Grade Scale (Bangor et al.)'),
      headers: ['No', 'Grade', 'Keterangan'],
      rows: SUS_GRADE_RANGES.map((g, idx) => [String(idx + 1), g.grade, g.rangeLabel]),
    });

    if (data.sus.avgSusScore !== null) {
      const interp = getSusInterpretation(data.sus.avgSusScore);
      blocks.push({
        type: 'paragraph',
        text: `Pada skor ${fmtDec(data.sus.avgSusScore, 1)}, tingkat kepuasan pengguna berada pada kategori "${interp.acceptability}", Grade ${interp.grade} ("${interp.adjective}").`,
        indent: true,
      });
    }

    if (charts?.susRuler) {
      blocks.push({
        type: 'image',
        png: charts.susRuler,
        caption: 'Gambar. Rating Scale SUS Scores (Bangor et al.)',
      });
    }

    if (sections.susDiagnostics && data.sus.calculationTable.length > 0) {
      const diag = computeSusItemDiagnostics(data.sus.calculationTable.map((c) => c.convertedScores));
      if (charts?.susDiagnostics) {
        blocks.push({
          type: 'image',
          png: charts.susDiagnostics,
          caption: 'Gambar. Profil Kontribusi per Butir SUS (Q1–Q10)',
        });
      }
      blocks.push({
        type: 'table',
        caption: nextTbl('Diagnostik per Butir SUS (Q1-Q10)'),
        headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
        rows: diag.map((d) => [d.code, d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)', d.text, fmtDec(d.avgConverted, 2), d.isWeakest ? 'Prioritas' : '-']),
      });
    }
  }

  // Advanced Statistics & Reliability (ISO 25062 + Sauro-Lewis + Cronbach Alpha)
  if (meta.includeStatistics !== false) {
    const susAdv = computeSusAdvancedStats(
      data.sus.calculationTable.map((c) => c.convertedScores),
      data.sus.calculationTable.map((c) => c.totalScore),
    );
    const compCI = computeAdjustedWaldCI(metrics.totalSuccesses, metrics.totalOpportunities);
    const digest = buildExecutiveDigest({
      studyTitle: data.study.title,
      participantCount: data.profiles.length,
      metrics,
      tasks: data.tasks,
      susConvertedRows: data.sus.calculationTable.map((c) => c.convertedScores),
      avgSusScore: data.sus.avgSusScore,
      issues: data.issues ?? [],
    });

    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Analisis Statistik Lanjutan & Uji Reliabilitas (ISO 25062 / Sauro-Lewis)',
    });
    if (charts?.taskSuccess) {
      blocks.push({
        type: 'image',
        png: charts.taskSuccess,
        caption: 'Gambar. Grafik Perbandingan Tingkat Keberhasilan per Task',
      });
    }
    if (charts?.taskDuration) {
      blocks.push({
        type: 'image',
        png: charts.taskDuration,
        caption: 'Gambar. Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task',
      });
    }
    blocks.push({
      type: 'table',
      caption: nextTbl('Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Reliabilitas'),
      headers: ['Indikator', 'Nilai', 'Interpretasi / Standar'],
      rows: [
        [
          'Completion Rate (Adjusted-Wald 95% CI)',
          `${fmtDec(compCI.ratePct, 1)}%`,
          `95% CI: ${fmtDec(compCI.lowPct, 1)}% – ${fmtDec(compCI.highPct, 1)}% (${compCI.successes}/${compCI.trials})`,
        ],
        [
          'SUS Mean ± SD (Student-t 95% CI)',
          susAdv.descriptive.n > 0
            ? `${fmtDec(susAdv.descriptive.mean, 1)} ± ${fmtDec(susAdv.descriptive.sd, 1)}`
            : '-',
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `Median ${fmtDec(susAdv.descriptive.median, 1)} · 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : 'Sampel < 2 responden',
        ],
        [
          'Sauro-Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin terhadap rata-rata global 68`
            : '-',
        ],
        [
          'Sub-Skala SUS (Usability vs Learnability)',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `Usability ${fmtDec(susAdv.usabilitySubscale, 1)} · Learnability ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          'Lewis & Sauro (2009): 8 butir Usability vs Q4 & Q10 Learnability',
        ],
        [
          "Reliabilitas SUS (Cronbach's Alpha)",
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation} (${susAdv.cronbachAlpha.note})`,
        ],
      ],
    });
    if (digest.taskStats.length > 0) {
      blocks.push({
        type: 'table',
        caption: nextTbl('Statistik Sebaran Waktu & Interval Kepercayaan per Task'),
        headers: ['Task', 'Success Rate (95% CI)', 'Mean (dtk)', 'Median (dtk)', 'Geo. Mean (dtk)', 'SD (dtk)', 'SEQ'],
        rows: digest.taskStats.map((ts) => [
          `Task ${ts.orderIndex}: ${ts.title}`,
          `${fmtDec(ts.successCI.ratePct, 1)}% (${fmtDec(ts.successCI.lowPct, 0)}–${fmtDec(ts.successCI.highPct, 0)}%)`,
          ts.durationStats.n > 0 ? fmtDec(ts.durationStats.mean, 2) : '-',
          ts.durationStats.n > 0 ? fmtDec(ts.durationStats.median, 2) : '-',
          ts.durationStats.geometricMean !== null ? fmtDec(ts.durationStats.geometricMean, 2) : '-',
          ts.durationStats.n >= 2 ? fmtDec(ts.durationStats.sd, 2) : '-',
          ts.avgSeq !== null ? `${fmtDec(ts.avgSeq, 1)}/7` : '-',
        ]),
      });
    }
  }

  if (charts?.heatmaps && charts.heatmaps.length > 0 && meta.includeHeatmapThumbnails !== false) {
    blocks.push({ type: 'heading', level: 2, text: 'Bukti Visual Heatmap & Pola Klik Layar' });
    for (const hm of charts.heatmaps) {
      blocks.push({
        type: 'image',
        png: hm.png,
        caption: `Gambar. Heatmap Task ${hm.visual.orderIndex} — ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
      });
    }
  }

  if (sections.crossTabs !== false && data.crossTabs && data.crossTabs.length > 0) {
    buildCrossTabBlocks(data.crossTabs, nextTbl, blocks);
  }

  if (sections.profiles && data.profiles.length > 0) {
    const pFields = data.study.profileFields;
    blocks.push({
      type: 'table',
      caption: nextTbl('Profil Responden'),
      headers: ['Resp.', 'Nama', 'Perangkat', ...pFields.map((f) => f.label)],
      rows: data.profiles.map((p) => [p.participantCode, p.participantName, p.viewportBucket, ...pFields.map((f) => p.profile[f.id] ?? '-')]),
    });
  }

  blocks.push({
    type: 'table',
    caption: nextTbl('Hasil Perhitungan Metrik'),
    headers: ['Metrik Usability', 'Hasil Data'],
    rows: [
      ['Learnability', `${fmtDec(metrics.learnabilityPct, 2)}%`],
      ['Efficiency', `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`],
      ['Error Rate', `${fmtDec(metrics.errorRatePct, 2)}%`],
      ['Satisfaction (SUS)', data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-'],
    ],
  });

  if (sections.narrative) {
    blocks.push({ type: 'heading', level: 1, text: 'PENUTUP', center: true });
    blocks.push({ type: 'paragraph', text: meta.conclusionText.trim() || defaults.conclusion, indent: true });
  }

  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    blocks.push({ type: 'pageBreak' });
    blocks.push({ type: 'heading', level: 1, text: 'DAFTAR PUSTAKA', center: true });
    for (const ref of refs) {
      blocks.push({ type: 'paragraph', text: ref.citation });
    }
  }

  return blocks;
}

function buildExecutiveOrSummaryBlocks(input: {
  format: 'executive' | 'summary';
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  charts?: PreRenderedReportCharts;
}): DocBlock[] {
  const { format, data, analytics, meta, sections, activeSegmentLabel, charts } = input;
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

  const blocks: DocBlock[] = [];
  blocks.push({
    type: 'heading',
    level: 1,
    text:
      format === 'executive'
        ? `Laporan Eksekutif Usability: ${data.study.title}`
        : `Laporan Ringkas Usability: ${data.study.title}`,
  });
  blocks.push({
    type: 'paragraph',
    text: `Tanggal: ${meta.reportDate} · Responden: ${data.profiles.length} · Task: ${metrics.taskCount}${
      activeSegmentLabel ? ` · Segmen: ${activeSegmentLabel}` : ''
    }`,
    italic: true,
  });

  blocks.push({
    type: 'heading',
    level: 2,
    text: `Kesimpulan Utama (${digest.verdict.badge})`,
  });
  blocks.push({ type: 'paragraph', text: digest.verdict.headline, bold: true });
  blocks.push({ type: 'paragraph', text: digest.verdict.summary });

  blocks.push({
    type: 'table',
    headers: ['Metrik Inti', 'Hasil', 'Keterangan / 95% CI'],
    rows: [
      [
        'Learnability (Keberhasilan)',
        `${fmtDec(metrics.learnabilityPct, 1)}%`,
        `95% CI: ${fmtDec(digest.completionCI.lowPct, 1)}% – ${fmtDec(digest.completionCI.highPct, 1)}%`,
      ],
      ['Efficiency (Rata-rata Waktu)', `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`, `${metrics.attemptedTaskCount} task diuji`],
      ['Error Rate', `${fmtDec(metrics.errorRatePct, 1)}%`, `${metrics.totalWrongClicks} salah klik · ${metrics.totalRageClicks} rage click`],
      [
        'Satisfaction (SUS)',
        data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-',
        susAdv.cgs
          ? `CGS ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)${
              susAdv.cronbachAlpha.alpha !== null ? ` · Cronbach α=${fmtDec(susAdv.cronbachAlpha.alpha, 2)}` : ''
            }`
          : '-',
      ],
    ],
  });

  if (digest.topFindings.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Temuan Teratas' });
    for (const f of digest.topFindings) blocks.push({ type: 'bullet', text: f });
  }

  if (charts?.taskSuccess) {
    blocks.push({ type: 'image', png: charts.taskSuccess, caption: 'Grafik Tingkat Keberhasilan per Task' });
  }
  if (charts?.taskDuration) {
    blocks.push({ type: 'image', png: charts.taskDuration, caption: 'Grafik Waktu Penyelesaian & SEQ per Task' });
  }

  if (digest.actionMatrix.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'Matriks Prioritas Perbaikan' });
    blocks.push({
      type: 'table',
      headers: ['Prioritas', 'Temuan & Rekomendasi', 'Task', 'Area / PIC'],
      rows: digest.actionMatrix.map((a) => [
        a.severityLabel,
        `${a.title} — ${a.detail}`,
        a.taskRef,
        a.suggestedOwner,
      ]),
    });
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

  if (charts?.susRuler) {
    blocks.push({ type: 'image', png: charts.susRuler, caption: 'Skala Interpretasi SUS (Bangor et al.)' });
  }
  if (charts?.susDiagnostics) {
    blocks.push({ type: 'image', png: charts.susDiagnostics, caption: 'Diagnostik Butir SUS (Q1–Q10)' });
  }

  if (charts?.heatmaps && charts.heatmaps.length > 0 && meta.includeHeatmapThumbnails !== false) {
    blocks.push({ type: 'heading', level: 2, text: 'Bukti Visual Heatmap' });
    for (const hm of charts.heatmaps) {
      blocks.push({
        type: 'image',
        png: hm.png,
        caption: `Task ${hm.visual.orderIndex}: ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
      });
    }
  }

  if (format === 'summary' && sections.narrative && data.narrativeSummary) {
    blocks.push({ type: 'heading', level: 2, text: 'Ringkasan Narasi' });
    blocks.push({ type: 'paragraph', text: data.narrativeSummary });
  }

  blocks.push({
    type: 'paragraph',
    text: UTEST_ATTRIBUTION.footerText,
    italic: true,
  });

  return blocks;
}

// =========================================================================
// Combined Multi-Study Document Block Builder
// =========================================================================

function buildCombinedStudyBlocks(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}): DocBlock[] {
  const { merged, meta, sections } = input;
  const opts = merged.options;
  const blocks: DocBlock[] = [];
  let tblNum = 0;
  const nextTbl = (label: string) => `Tabel ${++tblNum}. ${label}`;

  blocks.push({
    type: 'heading',
    level: 1,
    text: (
      meta.reportTitle ||
      `Evaluasi UI/UX Gabungan (${merged.sources.length} Studi) dengan Usability Testing dan System Usability Scale (SUS)`
    ).replace(/\n/g, ' '),
    center: true,
  });
  blocks.push({
    type: 'paragraph',
    text: merged.sources.map((s) => `${s.alias}: ${s.title}`).join(' | '),
    italic: true,
    center: true,
  });
  blocks.push({ type: 'paragraph', text: meta.reportDate, center: true });
  blocks.push({ type: 'pageBreak' });

  if (sections.narrative) {
    blocks.push({ type: 'heading', level: 1, text: 'LATAR BELAKANG', center: true });
    blocks.push({ type: 'paragraph', text: meta.backgroundText.trim() || merged.defaults.background, indent: true });
    blocks.push({ type: 'heading', level: 1, text: 'PENDAHULUAN', center: true });
    blocks.push({ type: 'paragraph', text: meta.introductionText.trim() || merged.defaults.introduction, indent: true });
  }

  blocks.push({ type: 'heading', level: 1, text: 'PEMBAHASAN', center: true });
  blocks.push({
    type: 'table',
    caption: nextTbl('Daftar Studi yang Digabungkan'),
    headers: ['Alias', 'Judul Studi', 'Tipe', 'Responden', 'Task', 'Rata-rata SUS'],
    rows: merged.sources.map((s) => [
      s.alias,
      s.title,
      s.targetType === 'prototype' ? 'Prototipe' : 'Web',
      s.participantRangeLabel,
      String(s.taskCount),
      s.avgSusScore !== null ? fmtDec(s.avgSusScore, 1) : '-',
    ]),
  });

  if (sections.scenarios && merged.scenariosMerged.length > 0) {
    blocks.push({ type: 'heading', level: 2, text: 'A. Task Scenario' });
    if (opts.scenarios === 'merged') {
      blocks.push({
        type: 'table',
        caption: nextTbl('Task Scenario (Gabungan)'),
        headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
        rows: merged.scenariosMerged.map((sc) => [
          sc.displayNo,
          sc.note ? `${sc.title} ${sc.note}` : sc.title,
          [sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '', sc.instruction?.trim() || '-'].filter(Boolean).join('\n'),
          meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
        ]),
      });
    } else {
      for (const sl of merged.perStudy) {
        blocks.push({
          type: 'table',
          caption: nextTbl(`Task Scenario - ${sl.descriptor.alias}`),
          headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
          rows: sl.scenarios.map((sc) => [`Task ${sc.orderIndex}`, sc.title, sc.instruction || '-', sc.objectiveText]),
        });
      }
    }
  }

  if (sections.quantitative) {
    blocks.push({ type: 'heading', level: 2, text: 'B.1 Data Kuantitatif' });
    const buckets =
      opts.quantitative === 'merged'
        ? [{ tasks: merged.tasksMerged, showStudy: true }]
        : merged.perStudy.map((sl) => ({ tasks: sl.tasks, showStudy: false }));
    for (const bucket of buckets) {
      for (const tg of bucket.tasks) {
        const rows = tg.quantitative.map((q) => [
          ...(bucket.showStudy ? [q.sourceStudyAlias] : []),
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
            ...(bucket.showStudy ? ['All'] : []),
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
        }
        blocks.push({
          type: 'table',
          caption: nextTbl(`Data Kuantitatif ${tg.displayLabel}`),
          headers: [...(bucket.showStudy ? ['Studi'] : []), 'Resp.', 'Waktu (s)', 'Klik', 'Salah', 'Nyasar', 'Rage/Dead', 'Petunjuk', 'Status', 'Success'],
          rows,
          boldLastRow: rows.length > 0,
        });
      }
    }
  }

  if (sections.issues) {
    blocks.push({ type: 'heading', level: 2, text: 'B.2 Temuan Masalah' });
    const issueRows = merged.issuesMerged.map((iss, idx) => {
      const m = getNielsenSeverityMeta(iss.severity);
      const ev = iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`).join(', ') || '-';
      return [String(idx + 1), iss.sourceStudyAlias, iss.title, `${m.code} (${m.shortLabel})`, iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum', ev];
    });
    blocks.push({
      type: 'table',
      caption: nextTbl('Temuan Masalah (Gabungan)'),
      headers: ['No', 'Studi', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
      rows: issueRows.length > 0 ? issueRows : [['-', '-', 'Belum ada isu terstruktur.', '-', '-', '-']],
    });
  }

  if (sections.sus) {
    blocks.push({ type: 'heading', level: 2, text: 'C. System Usability Scale (SUS)' });
    const susBuckets =
      opts.sus === 'merged'
        ? [{ label: 'Gabungan', sus: merged.susMerged, showStudy: true }]
        : merged.perStudy.map((sl) => ({ label: sl.descriptor.alias, sus: sl.sus, showStudy: false }));
    for (const sb of susBuckets) {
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
      }
      blocks.push({
        type: 'table',
        caption: nextTbl(`Hasil Perhitungan SUS (${sb.label})`),
        headers: [...(sb.showStudy ? ['Studi'] : []), 'Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
        rows: calcRows,
        boldLastRow: calcRows.length > 0,
        susColIndex: sb.showStudy ? 13 : 12,
      });
    }
  }

  blocks.push({
    type: 'table',
    caption: nextTbl('Hasil Perhitungan Metrik (Per Studi & Gabungan)'),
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
    boldLastRow: true,
    susColIndex: 5,
  });

  if (sections.narrative) {
    blocks.push({ type: 'heading', level: 1, text: 'PENUTUP', center: true });
    blocks.push({ type: 'paragraph', text: meta.conclusionText.trim() || merged.defaults.conclusion, indent: true });
  }

  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    blocks.push({ type: 'pageBreak' });
    blocks.push({ type: 'heading', level: 1, text: 'DAFTAR PUSTAKA', center: true });
    for (const ref of refs) {
      blocks.push({ type: 'paragraph', text: ref.citation });
    }
  }

  return blocks;
}

// =========================================================================
// Public Export API
// =========================================================================

export function buildSingleAcademicMarkdown(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
}): string {
  const mode = input.format ?? 'academic';
  const blocks =
    mode === 'academic'
      ? buildSingleStudyBlocks(input)
      : buildExecutiveOrSummaryBlocks({ ...input, format: mode });
  return renderBlocksToMarkdown(blocks);
}

export function buildSingleAcademicDocxBytes(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
  charts?: PreRenderedReportCharts;
}): Uint8Array {
  const mode = input.format ?? 'academic';
  const blocks =
    mode === 'academic'
      ? buildSingleStudyBlocks(input)
      : buildExecutiveOrSummaryBlocks({ ...input, format: mode });
  return renderBlocksToDocxBytes(
    blocks,
    mode === 'academic' ? input.meta.marginPreset : 'standard',
  );
}

export function buildSingleAcademicDocx(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections & { crossTabs?: boolean };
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
  sections: AcademicPdfSections & { crossTabs?: boolean };
  activeSegmentLabel?: string;
  format?: ReportFormatMode;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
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

  const heatmaps: { visual: ReportTaskVisual; png: RenderedChartPng }[] = [];
  if (input.meta.includeHeatmapThumbnails !== false && input.visuals && input.visuals.length > 0) {
    for (const v of input.visuals.slice(0, 6)) {
      const png = await renderHeatmapVisualPng(v);
      if (png) heatmaps.push({ visual: v, png });
    }
  }

  const charts: PreRenderedReportCharts = {
    taskSuccess: renderTaskSuccessChartPng(taskChartData),
    taskDuration: renderTaskDurationChartPng(taskChartData),
    susRuler:
      input.sections.sus && input.data.sus.avgSusScore !== null
        ? renderSusRulerChartPng(input.data.sus.avgSusScore)
        : null,
    susDiagnostics:
      input.sections.sus && input.sections.susDiagnostics && susConverted.length > 0
        ? renderSusDiagnosticsChartPng(susDiag)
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
}): Uint8Array {
  return renderBlocksToDocxBytes(buildCombinedStudyBlocks(input));
}

export function buildCombinedAcademicDocx(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}): Blob {
  const bytes = buildCombinedAcademicDocxBytes(input);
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
