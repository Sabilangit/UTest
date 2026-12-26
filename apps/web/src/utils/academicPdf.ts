import {
  SUS_ADJECTIVE_RANGES,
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
  type SusItemDiagnostic,
  type TaskScenarioRow,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import type { TaskChartDatum } from '../components/ReportCharts.js';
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
import { renderHeatmapVisualPng } from './reportChartImages.js';

export interface AcademicPdfSections {
  narrative: boolean;
  scenarios: boolean;
  funnel?: boolean;
  quantitative: boolean;
  qualitative: boolean;
  issues: boolean;
  sus: boolean;
  susDiagnostics: boolean;
  customSurvey: boolean;
  profiles: boolean;
  crossTabs?: boolean;
}

interface PdfImageAsset {
  bytes: Uint8Array;
  width: number;
  height: number;
}

interface TocEntry {
  label: string;
  level: 0 | 1 | 2 | 3;
  page: number;
  bold?: boolean;
}

interface TableEntry {
  caption: string;
  page: number;
}

interface LayoutSnapshot {
  toc: TocEntry[];
  tables: TableEntry[];
  figures: TableEntry[];
  tocPages: number;
  lotPages: number;
  lofPages: number;
  bodyStartPage?: number;
}

function toRomanLower(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return 'i';
  const pairs: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let n = Math.floor(num);
  let out = '';
  for (const [val, sym] of pairs) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function formatPhysicalPageLabel(physicalPage: number, bodyStartPage?: number): string {
  if (!bodyStartPage || bodyStartPage <= 2) return String(physicalPage);
  if (physicalPage < bodyStartPage) {
    return toRomanLower(Math.max(1, physicalPage - 1));
  }
  return String(physicalPage - bodyStartPage + 1);
}

type FontKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_L = 56;
const MARGIN_R = 56;
const MARGIN_T = 54;
const MARGIN_B = 56;
const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R;

const CHAR_WIDTH_MAP: Record<string, number> = {
  ' ': 0.25, '!': 0.33, '"': 0.41, '#': 0.5, '$': 0.5, '%': 0.83, '&': 0.78, "'": 0.18,
  '(': 0.33, ')': 0.33, '*': 0.5, '+': 0.56, ',': 0.25, '-': 0.33, '.': 0.25, '/': 0.28,
  '0': 0.5, '1': 0.5, '2': 0.5, '3': 0.5, '4': 0.5, '5': 0.5, '6': 0.5, '7': 0.5, '8': 0.5, '9': 0.5,
  ':': 0.28, ';': 0.28, '<': 0.56, '=': 0.56, '>': 0.56, '?': 0.44, '@': 0.92,
  A: 0.72, B: 0.67, C: 0.67, D: 0.72, E: 0.61, F: 0.56, G: 0.72, H: 0.72, I: 0.33,
  J: 0.39, K: 0.72, L: 0.61, M: 0.89, N: 0.72, O: 0.72, P: 0.56, Q: 0.72, R: 0.67,
  S: 0.56, T: 0.61, U: 0.72, V: 0.72, W: 0.94, X: 0.72, Y: 0.72, Z: 0.61,
  '[': 0.33, '\\': 0.28, ']': 0.33, '^': 0.47, _: 0.5, '`': 0.33,
  a: 0.44, b: 0.5, c: 0.44, d: 0.5, e: 0.44, f: 0.33, g: 0.5, h: 0.5, i: 0.28,
  j: 0.28, k: 0.5, l: 0.28, m: 0.78, n: 0.5, o: 0.5, p: 0.5, q: 0.5, r: 0.33,
  s: 0.39, t: 0.28, u: 0.5, v: 0.5, w: 0.72, x: 0.5, y: 0.5, z: 0.44,
  '{': 0.48, '|': 0.2, '}': 0.48, '~': 0.54, '\u00b1': 0.56, '\u00d7': 0.56, '\u00b7': 0.25,
};

function sanitizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\t/g, '  ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2192/g, '->')
    .replace(/\u21a9/g, '<-')
    .replace(/\u2022/g, '-')
    .replace(/\u03b1/g, 'alpha')
    .replace(/\u0394/g, 'Delta')
    .replace(/\u00b2/g, '^2')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x20-\x7e\n\u00b1\u00b7\u00d7]/g, '');
}

function escapePdfLiteral(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function estimateWidth(text: string, fontSize: number, font: FontKey): number {
  const s = sanitizePdfText(text);
  const scale =
    font === 'F2' || font === 'F4'
      ? 1.06
      : font === 'F5'
        ? 1.08
        : font === 'F3'
          ? 0.99
          : 1.0;
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    units += CHAR_WIDTH_MAP[s[i]] ?? 0.52;
  }
  return units * fontSize * scale;
}

function wrapText(text: string, maxWidth: number, fontSize: number, font: FontKey): string[] {
  const cleaned = sanitizePdfText(text);
  const paragraphs = cleaned.split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (estimateWidth(candidate, fontSize, font) <= maxWidth) {
        current = candidate;
      } else {
        if (current) out.push(current);
        if (estimateWidth(word, fontSize, font) <= maxWidth) {
          current = word;
        } else {
          // Break very long tokens (URLs/selectors) cleanly
          let chunk = '';
          for (const ch of word) {
            if (estimateWidth(chunk + ch, fontSize, font) > maxWidth && chunk) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) out.push(current);
  }
  return out.length > 0 ? out : [''];
}

function stringToLatin1Bytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

class PdfDocBuilder {
  pages: string[] = [''];
  y: number;
  marginL: number;
  marginR: number;
  marginT: number;
  marginB: number;
  contentW: number;
  logo: PdfImageAsset | null;
  extraImages: { key: string; asset: PdfImageAsset }[] = [];

  constructor(logo: PdfImageAsset | null = null, marginPreset: ReportMarginPreset = 'standard') {
    this.logo = logo;
    if (marginPreset === 'kampus_4433') {
      this.marginL = 113.39; // 4 cm
      this.marginT = 113.39; // 4 cm
      this.marginR = 85.04; // 3 cm
      this.marginB = 85.04; // 3 cm
    } else {
      this.marginL = MARGIN_L;
      this.marginT = MARGIN_T;
      this.marginR = MARGIN_R;
      this.marginB = MARGIN_B;
    }
    this.contentW = PAGE_W - this.marginL - this.marginR;
    this.y = this.marginT;
  }

  registerImage(asset: PdfImageAsset): string {
    const key = `Im${this.extraImages.length + 2}`;
    this.extraImages.push({ key, asset });
    return key;
  }

  drawRegisteredImage(key: string, x: number, yTop: number, w: number, h: number): void {
    const pdfY = PAGE_H - yTop - h;
    this.pushOp(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${pdfY.toFixed(2)} cm /${key} Do Q`);
  }

  get pageNumber(): number {
    return this.pages.length;
  }

  private pushOp(op: string): void {
    this.pages[this.pages.length - 1] += `${op}\n`;
  }

  addPage(): void {
    this.pages.push('');
    this.y = this.marginT;
  }

  ensureSpace(heightNeeded: number): void {
    if (this.y + heightNeeded > PAGE_H - this.marginB && this.y > this.marginT + 1) {
      this.addPage();
    }
  }

  setFillRgb(r: number, g: number, b: number): void {
    this.pushOp(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  setStrokeRgb(r: number, g: number, b: number): void {
    this.pushOp(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  setLineWidth(w: number): void {
    this.pushOp(`${w.toFixed(2)} w`);
  }

  drawRect(
    x: number,
    yTop: number,
    w: number,
    h: number,
    mode: 'S' | 'f' | 'B' = 'S',
  ): void {
    const pdfY = PAGE_H - yTop - h;
    this.pushOp(`${x.toFixed(2)} ${pdfY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${mode}`);
  }

  drawLine(x1: number, y1Top: number, x2: number, y2Top: number, dash?: string): void {
    if (dash) this.pushOp(`[${dash}] 0 d`);
    this.pushOp(
      `${x1.toFixed(2)} ${(PAGE_H - y1Top).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_H - y2Top).toFixed(2)} l S`,
    );
    if (dash) this.pushOp('[] 0 d');
  }

  drawCircle(cx: number, cyTop: number, r: number, mode: 'f' | 'B' | 'S' = 'f'): void {
    const cy = PAGE_H - cyTop;
    const k = 0.55228475 * r;
    this.pushOp(`${(cx + r).toFixed(2)} ${cy.toFixed(2)} m`);
    this.pushOp(
      `${(cx + r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx + k).toFixed(2)} ${(cy + r).toFixed(2)} ${cx.toFixed(2)} ${(cy + r).toFixed(2)} c`,
    );
    this.pushOp(
      `${(cx - k).toFixed(2)} ${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)} ${(cy + k).toFixed(2)} ${(cx - r).toFixed(2)} ${cy.toFixed(2)} c`,
    );
    this.pushOp(
      `${(cx - r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx - k).toFixed(2)} ${(cy - r).toFixed(2)} ${cx.toFixed(2)} ${(cy - r).toFixed(2)} c`,
    );
    this.pushOp(
      `${(cx + k).toFixed(2)} ${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)} ${(cy - k).toFixed(2)} ${(cx + r).toFixed(2)} ${cy.toFixed(2)} c ${mode}`,
    );
  }

  drawImage(x: number, yTop: number, w: number, h: number): void {
    if (!this.logo) return;
    const pdfY = PAGE_H - yTop - h;
    this.pushOp(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${pdfY.toFixed(2)} cm /Im1 Do Q`);
  }

  drawText(
    text: string,
    x: number,
    yTopBaseline: number,
    fontSize: number,
    font: FontKey = 'F1',
    align: 'left' | 'center' | 'right' = 'left',
  ): void {
    const clean = sanitizePdfText(text);
    if (!clean) return;
    let tx = x;
    if (align !== 'left') {
      const w = estimateWidth(clean, fontSize, font);
      tx = align === 'center' ? x - w / 2 : x - w;
    }
    const ty = PAGE_H - yTopBaseline;
    this.pushOp(`BT /${font} ${fontSize.toFixed(2)} Tf ${tx.toFixed(2)} ${ty.toFixed(2)} Td (${escapePdfLiteral(clean)}) Tj ET`);
  }

  writeParagraph(
    text: string,
    opts?: {
      fontSize?: number;
      font?: FontKey;
      lineHeight?: number;
      indent?: number;
      firstLineIndent?: number;
      spaceAfter?: number;
      align?: 'left' | 'center' | 'justify';
      color?: [number, number, number];
    },
  ): void {
    const fontSize = opts?.fontSize ?? 10.5;
    const font = opts?.font ?? 'F1';
    const lineHeight = opts?.lineHeight ?? fontSize * 1.48;
    const indent = opts?.indent ?? 0;
    const firstIndent = opts?.firstLineIndent ?? 0;
    const spaceAfter = opts?.spaceAfter ?? 6;
    const align = opts?.align ?? 'left';
    const [r, g, b] = opts?.color ?? [0.06, 0.06, 0.07];

    this.setFillRgb(r, g, b);
    const paragraphs = sanitizePdfText(text).split('\n');
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        this.y += lineHeight * 0.45;
        continue;
      }
      const maxW = this.contentW - indent;
      const lines = this.wrapParagraphWithFirstIndent(trimmed, maxW, firstIndent, fontSize, font);
      for (let i = 0; i < lines.length; i++) {
        this.ensureSpace(lineHeight);
        const line = lines[i];
        const xLeft = this.marginL + indent + (i === 0 ? firstIndent : 0);
        const lineMaxW = maxW - (i === 0 ? firstIndent : 0);
        if (align === 'center') {
          this.drawText(line, this.marginL + this.contentW / 2, this.y + fontSize, fontSize, font, 'center');
        } else if (align === 'justify' && i < lines.length - 1 && line.includes(' ')) {
          const words = line.split(' ');
          const textW = words.reduce((acc, w) => acc + estimateWidth(w, fontSize, font), 0);
          const extra = lineMaxW - textW;
          const gapW = extra > 0 && extra < 90 ? extra / (words.length - 1) : estimateWidth(' ', fontSize, font);
          let cursor = xLeft;
          for (const w of words) {
            this.drawText(w, cursor, this.y + fontSize, fontSize, font, 'left');
            cursor += estimateWidth(w, fontSize, font) + gapW;
          }
        } else {
          this.drawText(line, xLeft, this.y + fontSize, fontSize, font, 'left');
        }
        this.y += lineHeight;
      }
      this.y += spaceAfter;
    }
  }

  private wrapParagraphWithFirstIndent(
    text: string,
    maxW: number,
    firstIndent: number,
    fontSize: number,
    font: FontKey,
  ): string[] {
    const words = text.split(/\s+/);
    const out: string[] = [];
    let current = '';
    for (const word of words) {
      const limit = out.length === 0 ? maxW - firstIndent : maxW;
      const candidate = current ? `${current} ${word}` : word;
      if (estimateWidth(candidate, fontSize, font) <= limit) {
        current = candidate;
      } else {
        if (current) out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
    return out;
  }

  writeBullet(text: string, indent = 16, fontSize = 10): void {
    const lineHeight = fontSize * 1.45;
    const lines = wrapText(text, this.contentW - indent - 12, fontSize, 'F1');
    this.ensureSpace(lineHeight);
    this.setFillRgb(0.08, 0.08, 0.09);
    this.drawCircle(this.marginL + indent + 2.5, this.y + fontSize * 0.62, 1.8, 'f');
    for (const line of lines) {
      this.ensureSpace(lineHeight);
      this.drawText(line, this.marginL + indent + 11, this.y + fontSize, fontSize, 'F1', 'left');
      this.y += lineHeight;
    }
    this.y += 1.5;
  }

  drawTable(opts: {
    headers: string[];
    rows: string[][];
    colWidths: number[];
    colAligns?: ('left' | 'center' | 'right')[];
    fontSize?: number;
    headerBold?: boolean;
    boldLastRow?: boolean;
    caption?: string;
    onCaptionPage?: (page: number) => void;
    tintedColIndex?: number;
    tintFn?: (cellText: string, rowIdx: number) => [number, number, number] | null;
    padX?: number;
  }): void {
    const fontSize = opts.fontSize ?? 8;
    const lineH = fontSize * 1.3;
    const padX = opts.padX ?? 4;
    const padY = 4;
    const headerFont: FontKey = 'F2';
    const rawSum = opts.colWidths.reduce((s, w) => s + w, 0);
    const widthScale = rawSum > this.contentW + 0.5 ? this.contentW / rawSum : 1;
    const scaledColWidths = opts.colWidths.map((w) => w * widthScale);

    const drawRowCells = (
      cells: string[],
      yTop: number,
      rowH: number,
      font: FontKey,
      isHeader: boolean,
      rowIdx: number,
      fillRgb?: [number, number, number],
    ) => {
      let x = this.marginL;
      this.setLineWidth(0.45);
      this.setStrokeRgb(0.12, 0.12, 0.14);
      for (let c = 0; c < scaledColWidths.length; c++) {
        const w = scaledColWidths[c];
        const cellText = cells[c] ?? '';
        const customTint =
          !isHeader && opts.tintedColIndex === c && opts.tintFn
            ? opts.tintFn(cellText, rowIdx)
            : null;
        const bg = customTint ?? fillRgb;
        if (bg) {
          this.setFillRgb(bg[0], bg[1], bg[2]);
          this.drawRect(x, yTop, w, rowH, 'B');
        } else {
          this.drawRect(x, yTop, w, rowH, 'S');
        }
        const wrapped = wrapText(cellText, Math.max(8, w - padX * 2), fontSize, font);
        const align = isHeader ? 'center' : (opts.colAligns?.[c] ?? 'left');
        this.setFillRgb(0.06, 0.06, 0.07);
        const totalTextH = wrapped.length * lineH;
        const startTextY = yTop + (isHeader ? Math.max(padY, (rowH - totalTextH) / 2) : padY);
        for (let li = 0; li < wrapped.length; li++) {
          const line = wrapped[li];
          const tx =
            align === 'center'
              ? x + w / 2
              : align === 'right'
                ? x + w - padX
                : x + padX;
          this.drawText(line, tx, startTextY + (li + 0.78) * lineH, fontSize, font, align);
        }
        x += w;
      }
    };

    const measureRowH = (cells: string[], font: FontKey): number => {
      let maxLines = 1;
      for (let c = 0; c < scaledColWidths.length; c++) {
        const lines = wrapText(cells[c] ?? '', Math.max(8, scaledColWidths[c] - padX * 2), fontSize, font);
        if (lines.length > maxLines) maxLines = lines.length;
      }
      return Math.max(fontSize + padY * 2.2, maxLines * lineH + padY * 2);
    };

    const headerH = measureRowH(opts.headers, headerFont);
    const firstRowH = opts.rows.length > 0 ? measureRowH(opts.rows[0], 'F1') : 0;
    this.ensureSpace(headerH + firstRowH + 8);
    drawRowCells(opts.headers, this.y, headerH, headerFont, true, -1, [0.95, 0.95, 0.96]);
    this.y += headerH;

    for (let r = 0; r < opts.rows.length; r++) {
      const isLastBold = Boolean(opts.boldLastRow && r === opts.rows.length - 1);
      const font: FontKey = isLastBold ? 'F2' : 'F1';
      const rowH = measureRowH(opts.rows[r], font);
      if (this.y + rowH > PAGE_H - this.marginB && this.y > this.marginT + 1) {
        this.addPage();
        drawRowCells(opts.headers, this.y, headerH, headerFont, true, -1, [0.95, 0.95, 0.96]);
        this.y += headerH;
      }
      drawRowCells(
        opts.rows[r],
        this.y,
        rowH,
        font,
        false,
        r,
        isLastBold ? [0.96, 0.96, 0.97] : undefined,
      );
      this.y += rowH;
    }

    if (opts.caption) {
      this.ensureSpace(22);
      this.y += 9;
      opts.onCaptionPage?.(this.pageNumber);
      this.setFillRgb(0.06, 0.06, 0.07);
      this.drawText(opts.caption, this.marginL + this.contentW / 2, this.y + 8, 9.5, 'F2', 'center');
      this.y += 20;
    } else {
      this.y += 10;
    }
  }

  drawSusRuler(score: number | null, caption: string, onCaptionPage?: (page: number) => void): void {
    const blockH = 156;
    this.ensureSpace(blockH + 22);
    const boxX = this.marginL;
    const boxW = this.contentW;
    const topY = this.y + 4;

    // Outer frame
    this.setLineWidth(0.5);
    this.setStrokeRgb(0.75, 0.75, 0.78);
    this.drawRect(boxX, topY, boxW, 130, 'S');

    const scaleX = boxX + 86;
    const scaleW = boxW - 102;
    const xOf = (v: number) => scaleX + (Math.max(0, Math.min(100, v)) / 100) * scaleW;

    // Row labels
    this.setFillRgb(0.12, 0.12, 0.14);
    this.drawText('ACCEPTABILITY', boxX + 8, topY + 30, 6.2, 'F5', 'left');
    this.drawText('RANGES', boxX + 8, topY + 38, 6.2, 'F5', 'left');
    this.drawText('GRADE', boxX + 8, topY + 55, 6.2, 'F5', 'left');
    this.drawText('SCALE', boxX + 8, topY + 63, 6.2, 'F5', 'left');
    this.drawText('ADJECTIVE', boxX + 8, topY + 79, 6.2, 'F5', 'left');
    this.drawText('RATINGS', boxX + 8, topY + 87, 6.2, 'F5', 'left');

    // Tier 1 labels
    this.drawText('NOT ACCEPTABLE', (xOf(0) + xOf(50)) / 2, topY + 23, 6, 'F5', 'center');
    this.drawText('MARGINAL', (xOf(50) + xOf(70)) / 2, topY + 23, 6, 'F5', 'center');
    this.drawText('ACCEPTABLE', (xOf(70) + xOf(100)) / 2, topY + 23, 6, 'F5', 'center');

    // Tier 1 bars (aligned to sus.ts: 0-50, 50-70 [Low/High], 70-100)
    this.setStrokeRgb(0.15, 0.15, 0.17);
    this.setLineWidth(0.5);
    this.setFillRgb(0.87, 0.87, 0.89);
    this.drawRect(xOf(0), topY + 27, xOf(50) - xOf(0), 11, 'B');
    // Subtle diagonal hatch on Not Acceptable
    this.setStrokeRgb(0.45, 0.45, 0.48);
    this.setLineWidth(0.35);
    for (let hx = xOf(0) + 4; hx < xOf(50); hx += 5) {
      this.drawLine(hx, topY + 27, Math.max(xOf(0), hx - 6), topY + 38);
    }

    this.setStrokeRgb(0.15, 0.15, 0.17);
    this.setLineWidth(0.5);
    this.setFillRgb(0.15, 0.15, 0.17);
    this.drawRect(xOf(50), topY + 27, xOf(60) - xOf(50), 11, 'B');
    this.setFillRgb(0.46, 0.46, 0.5);
    this.drawRect(xOf(60), topY + 27, xOf(70) - xOf(60), 11, 'B');

    this.setFillRgb(0.92, 0.92, 0.93);
    this.drawRect(xOf(70), topY + 27, xOf(100) - xOf(70), 11, 'B');
    this.setStrokeRgb(0.55, 0.55, 0.58);
    this.setLineWidth(0.35);
    for (let hx = xOf(70); hx < xOf(100) - 2; hx += 5) {
      this.drawLine(hx, topY + 38, Math.min(xOf(100), hx + 6), topY + 27);
    }

    this.setFillRgb(1, 1, 1);
    this.drawText('LOW', (xOf(50) + xOf(60)) / 2, topY + 34.8, 5.2, 'F5', 'center');
    this.drawText('HIGH', (xOf(60) + xOf(70)) / 2, topY + 34.8, 5.2, 'F5', 'center');

    // Tier 2: Grade Scale (F, D, C, B, A matching sus.ts)
    const gradeOrder = [...SUS_GRADE_RANGES].reverse();
    const gradeShades = [0.89, 0.84, 0.78, 0.72, 0.65];
    this.setStrokeRgb(0.15, 0.15, 0.17);
    this.setLineWidth(0.5);
    gradeOrder.forEach((g, idx) => {
      const x1 = xOf(g.min);
      const x2 = xOf(g.max);
      const sh = gradeShades[idx];
      this.setFillRgb(sh, sh, sh + 0.01);
      this.drawRect(x1, topY + 49, x2 - x1, 12, 'B');
      this.setFillRgb(0.08, 0.08, 0.09);
      this.drawText(g.grade, (x1 + x2) / 2, topY + 57.6, 7.2, 'F5', 'center');
    });

    // Tier 3: Adjective Ratings
    this.setStrokeRgb(0.45, 0.45, 0.48);
    this.setLineWidth(0.45);
    for (const adj of SUS_ADJECTIVE_RANGES) {
      const xMid = (xOf(adj.min) + xOf(adj.max)) / 2;
      this.drawLine(xOf(adj.min), topY + 84, xOf(adj.min), topY + 95, '1.5 1.5');
      this.drawLine(xOf(adj.max), topY + 84, xOf(adj.max), topY + 95, '1.5 1.5');
      this.setFillRgb(0.1, 0.1, 0.12);
      if (adj.lines.length > 1) {
        this.drawText(adj.lines[0], xMid, topY + 75, 5.1, 'F5', 'center');
        this.drawText(adj.lines[1] ?? '', xMid, topY + 81.5, 5.1, 'F5', 'center');
      } else {
        this.drawText(adj.lines[0], xMid, topY + 79, 5.1, 'F5', 'center');
      }
    }

    // Bottom Axis 0 - 100
    this.setStrokeRgb(0.1, 0.1, 0.12);
    this.setLineWidth(0.65);
    this.setFillRgb(1, 1, 1);
    this.drawRect(scaleX, topY + 95, scaleW, 12, 'B');
    for (let i = 0; i <= 20; i++) {
      const val = i * 5;
      const x = xOf(val);
      const isMajor = val % 10 === 0;
      this.drawLine(x, topY + 95, x, topY + (isMajor ? 102 : 99));
      if (isMajor) {
        this.setFillRgb(0.12, 0.12, 0.14);
        this.drawText(String(val), x, topY + 114.5, 7, 'F1', 'center');
      }
    }
    this.drawText('SUS Score', scaleX + scaleW / 2, topY + 125.5, 7.8, 'F2', 'center');

    // Marker pin for actual score
    if (score !== null) {
      const mx = xOf(score);
      this.setStrokeRgb(0.06, 0.06, 0.07);
      this.setLineWidth(1.1);
      this.drawLine(mx, topY + 14, mx, topY + 107, '2.5 1.8');
      const pillW = 28;
      const px = Math.max(scaleX, Math.min(scaleX + scaleW - pillW, mx - pillW / 2));
      this.setFillRgb(0.08, 0.08, 0.09);
      this.drawRect(px, topY + 3, pillW, 10.5, 'f');
      this.setFillRgb(1, 1, 1);
      this.drawText(fmtDec(score, 1, true), px + pillW / 2, topY + 10.4, 6.6, 'F5', 'center');
      this.setFillRgb(0.08, 0.08, 0.09);
      this.setStrokeRgb(1, 1, 1);
      this.setLineWidth(0.8);
      this.drawCircle(mx, topY + 101, 2.8, 'B');
    }

    this.y = topY + 140;
    onCaptionPage?.(this.pageNumber);
    this.setFillRgb(0.06, 0.06, 0.07);
    this.drawText(caption, this.marginL + this.contentW / 2, this.y + 6, 9.5, 'F2', 'center');
    this.y += 18;
  }

  drawTaskSuccessChart(
    tasks: TaskChartDatum[],
    caption: string,
    opts?: { semantic?: boolean; onCaptionPage?: (page: number) => void },
  ): void {
    if (tasks.length === 0) return;
    const rowH = 27;
    const boxH = 34 + tasks.length * rowH + 14;
    this.ensureSpace(boxH + 28);
    const topY = this.y;
    const x0 = this.marginL;
    const w = this.contentW;

    this.setFillRgb(1, 1, 1);
    this.setStrokeRgb(0.75, 0.77, 0.8);
    this.setLineWidth(0.5);
    this.drawRect(x0, topY, w, boxH, 'B');

    // Legend
    const semantic = opts?.semantic === true;
    const cUn: [number, number, number] = semantic ? [0.02, 0.59, 0.41] : [0.1, 0.1, 0.12];
    const cAs: [number, number, number] = semantic ? [0.96, 0.62, 0.04] : [0.5, 0.5, 0.54];
    const cFa: [number, number, number] = semantic ? [0.88, 0.11, 0.28] : [0.86, 0.86, 0.89];

    let lx = x0 + 10;
    const legendItems: { label: string; col: [number, number, number] }[] = [
      { label: 'Sukses Murni', col: cUn },
      { label: 'Sukses + Petunjuk', col: cAs },
      { label: 'Gagal / Drop-off', col: cFa },
    ];
    for (const item of legendItems) {
      this.setFillRgb(item.col[0], item.col[1], item.col[2]);
      this.drawRect(lx, topY + 10, 7, 7, 'f');
      this.setFillRgb(0.25, 0.25, 0.28);
      this.drawText(item.label, lx + 10, topY + 16, 7.2, 'F1', 'left');
      lx += estimateWidth(item.label, 7.2, 'F1') + 22;
    }

    let ry = topY + 28;
    const barW = w - 20;
    for (const t of tasks) {
      const total = Math.max(1, t.totalAttempts);
      const uPct = t.totalAttempts > 0 ? Math.round((t.unassistedSuccess / total) * 100) : 0;
      const aPct = t.totalAttempts > 0 ? Math.round((t.assistedSuccess / total) * 100) : 0;
      const fPct = t.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;

      const labelRaw = sanitizePdfText(`Task ${t.orderIndex}: ${t.title}`);
      const label = labelRaw.length > 44 ? `${labelRaw.slice(0, 41)}...` : labelRaw;
      const meta = `Murni ${uPct}% | Hint ${aPct}% | Gagal ${fPct}% (${t.unassistedSuccess + t.assistedSuccess}/${t.totalAttempts})`;
      this.setFillRgb(0.08, 0.08, 0.1);
      this.drawText(label, x0 + 10, ry + 7, 7.5, 'F2', 'left');
      this.setFillRgb(0.32, 0.32, 0.36);
      this.drawText(meta, x0 + w - 10, ry + 7, 7, 'F1', 'right');

      const by = ry + 11;
      const bh = 8.5;
      this.setFillRgb(0.95, 0.95, 0.96);
      this.drawRect(x0 + 10, by, barW, bh, 'f');

      let cx = x0 + 10;
      const uW = (t.unassistedSuccess / total) * barW;
      const aW = (t.assistedSuccess / total) * barW;
      const fW = (t.failedCount / total) * barW;
      if (uW > 0) {
        this.setFillRgb(cUn[0], cUn[1], cUn[2]);
        this.drawRect(cx, by, uW, bh, 'f');
        cx += uW;
      }
      if (aW > 0) {
        this.setFillRgb(cAs[0], cAs[1], cAs[2]);
        this.drawRect(cx, by, aW, bh, 'f');
        cx += aW;
      }
      if (fW > 0) {
        this.setFillRgb(cFa[0], cFa[1], cFa[2]);
        this.drawRect(cx, by, fW, bh, 'f');
      }
      ry += rowH;
    }

    this.y = topY + boxH + 6;
    opts?.onCaptionPage?.(this.pageNumber);
    this.setFillRgb(0.06, 0.06, 0.07);
    this.drawText(caption, this.marginL + this.contentW / 2, this.y + 6, 9.5, 'F2', 'center');
    this.y += 18;
  }

  drawTaskDurationChart(
    tasks: TaskChartDatum[],
    caption: string,
    opts?: { semantic?: boolean; onCaptionPage?: (page: number) => void },
  ): void {
    if (tasks.length === 0) return;
    const rowH = 28;
    const boxH = 34 + tasks.length * rowH + 14;
    this.ensureSpace(boxH + 28);
    const topY = this.y;
    const x0 = this.marginL;
    const w = this.contentW;
    const maxDur = Math.max(1, ...tasks.map((t) => t.avgDurationSec));

    this.setFillRgb(1, 1, 1);
    this.setStrokeRgb(0.75, 0.77, 0.8);
    this.setLineWidth(0.5);
    this.drawRect(x0, topY, w, boxH, 'B');

    const semantic = opts?.semantic === true;
    const cMean: [number, number, number] = semantic ? [0.0, 0.41, 1.0] : [0.12, 0.12, 0.14];
    const cGeo: [number, number, number] = semantic ? [0.58, 0.77, 0.99] : [0.58, 0.58, 0.62];

    this.setFillRgb(cMean[0], cMean[1], cMean[2]);
    this.drawRect(x0 + 10, topY + 10, 7, 7, 'f');
    this.setFillRgb(0.25, 0.25, 0.28);
    this.drawText('Rata-rata (Mean)', x0 + 20, topY + 16, 7.2, 'F1', 'left');
    this.setFillRgb(cGeo[0], cGeo[1], cGeo[2]);
    this.drawRect(x0 + 110, topY + 10, 7, 7, 'f');
    this.setFillRgb(0.25, 0.25, 0.28);
    this.drawText('Geometric Mean', x0 + 120, topY + 16, 7.2, 'F1', 'left');

    let ry = topY + 28;
    const barW = w - 20;
    for (const t of tasks) {
      const geo = t.geometricMeanSec ?? t.medianDurationSec ?? null;
      const labelRaw = sanitizePdfText(`Task ${t.orderIndex}: ${t.title}`);
      const label = labelRaw.length > 42 ? `${labelRaw.slice(0, 39)}...` : labelRaw;
      const meta = `${fmtDec(t.avgDurationSec, 1)} dtk${geo !== null ? ` | Geo ${fmtDec(geo, 1)} dtk` : ''} | SEQ ${t.avgSeqScore !== null ? `${fmtDec(t.avgSeqScore, 1)}/7` : '-'}`;
      this.setFillRgb(0.08, 0.08, 0.1);
      this.drawText(label, x0 + 10, ry + 7, 7.5, 'F2', 'left');
      this.setFillRgb(0.32, 0.32, 0.36);
      this.drawText(meta, x0 + w - 10, ry + 7, 7, 'F1', 'right');

      this.setFillRgb(0.95, 0.95, 0.96);
      this.drawRect(x0 + 10, ry + 11, barW, 5.5, 'f');
      this.setFillRgb(cMean[0], cMean[1], cMean[2]);
      this.drawRect(x0 + 10, ry + 11, Math.min(barW, (t.avgDurationSec / maxDur) * barW), 5.5, 'f');

      if (geo !== null) {
        this.setFillRgb(0.95, 0.95, 0.96);
        this.drawRect(x0 + 10, ry + 18, barW, 4, 'f');
        this.setFillRgb(cGeo[0], cGeo[1], cGeo[2]);
        this.drawRect(x0 + 10, ry + 18, Math.min(barW, (geo / maxDur) * barW), 4, 'f');
      }
      ry += rowH;
    }

    this.y = topY + boxH + 6;
    opts?.onCaptionPage?.(this.pageNumber);
    this.setFillRgb(0.06, 0.06, 0.07);
    this.drawText(caption, this.marginL + this.contentW / 2, this.y + 6, 9.5, 'F2', 'center');
    this.y += 18;
  }

  drawSusDiagnosticsChart(
    diagnostics: SusItemDiagnostic[],
    caption: string,
    opts?: { semantic?: boolean; onCaptionPage?: (page: number) => void },
  ): void {
    if (diagnostics.length === 0) return;
    const rowH = 15.5;
    const boxH = 26 + diagnostics.length * rowH + 10;
    this.ensureSpace(boxH + 28);
    const topY = this.y;
    const x0 = this.marginL;
    const w = this.contentW;

    this.setFillRgb(1, 1, 1);
    this.setStrokeRgb(0.75, 0.77, 0.8);
    this.setLineWidth(0.5);
    this.drawRect(x0, topY, w, boxH, 'B');

    this.setFillRgb(0.32, 0.32, 0.36);
    this.drawText('Skala 0,0 - 4,0 (garis putus-putus = ambang 3,0)', x0 + 10, topY + 14, 7.2, 'F1', 'left');

    const barX = x0 + 48;
    const barW = w - 92;
    const threshX = barX + barW * 0.75;
    let ry = topY + 24;
    const semantic = opts?.semantic === true;

    for (const d of diagnostics) {
      this.setFillRgb(0.1, 0.1, 0.12);
      this.drawText(`${d.code}${d.polarity === 'positive' ? '+' : '-'}`, x0 + 10, ry + 8, 7.3, 'F2', 'left');
      this.setFillRgb(0.95, 0.95, 0.96);
      this.drawRect(barX, ry, barW, 9.5, 'f');

      if (semantic) {
        if (d.isWeakest) this.setFillRgb(0.88, 0.11, 0.28);
        else if (d.avgConverted >= 3.0) this.setFillRgb(0.02, 0.59, 0.41);
        else this.setFillRgb(0.96, 0.62, 0.04);
      } else {
        if (d.isWeakest) this.setFillRgb(0.55, 0.55, 0.6);
        else this.setFillRgb(0.12, 0.12, 0.15);
      }
      this.drawRect(barX, ry, Math.max(0, Math.min(barW, (d.avgConverted / 4) * barW)), 9.5, 'f');

      this.setStrokeRgb(0.25, 0.25, 0.28);
      this.setLineWidth(0.6);
      this.drawLine(threshX, ry - 1, threshX, ry + 10.5, '2 2');

      this.setFillRgb(0.1, 0.1, 0.12);
      this.drawText(fmtDec(d.avgConverted, 2), x0 + w - 10, ry + 8, 7.3, 'F2', 'right');
      ry += rowH;
    }

    this.y = topY + boxH + 6;
    opts?.onCaptionPage?.(this.pageNumber);
    this.setFillRgb(0.06, 0.06, 0.07);
    this.drawText(caption, this.marginL + this.contentW / 2, this.y + 6, 9.5, 'F2', 'center');
    this.y += 18;
  }

  drawBeforeAfterChart(cmp: BeforeAfterComparisonResult, caption: string): void {
    if (cmp.tasks.length === 0) return;
    const rowH = 30;
    const boxH = 34 + cmp.tasks.length * rowH + 14;
    this.ensureSpace(boxH + 28);
    const topY = this.y;
    const x0 = this.marginL;
    const w = this.contentW;

    this.setFillRgb(1, 1, 1);
    this.setStrokeRgb(0.75, 0.77, 0.8);
    this.setLineWidth(0.5);
    this.drawRect(x0, topY, w, boxH, 'B');

    this.setFillRgb(0.61, 0.64, 0.69);
    this.drawRect(x0 + 10, topY + 10, 7, 7, 'f');
    this.setFillRgb(0.25, 0.25, 0.28);
    this.drawText('Before', x0 + 20, topY + 16, 7.2, 'F1', 'left');
    this.setFillRgb(0.0, 0.41, 1.0);
    this.drawRect(x0 + 70, topY + 10, 7, 7, 'f');
    this.setFillRgb(0.25, 0.25, 0.28);
    this.drawText('After', x0 + 80, topY + 16, 7.2, 'F1', 'left');

    let ry = topY + 28;
    const barW = w - 20;
    for (const t of cmp.tasks) {
      const bVal = t.successRate.before ?? 0;
      const aVal = t.successRate.after ?? 0;
      const dStr =
        t.successRate.delta !== null
          ? ` (${t.successRate.delta > 0 ? '+' : ''}${fmtDec(t.successRate.delta, 1)}%)`
          : '';
      const labelRaw = sanitizePdfText(`Task ${t.orderIndex}: ${t.displayTitle}`);
      const label = labelRaw.length > 44 ? `${labelRaw.slice(0, 41)}...` : labelRaw;
      const meta = `${t.successRate.before !== null ? `${fmtDec(bVal, 1)}%` : '-'} -> ${
        t.successRate.after !== null ? `${fmtDec(aVal, 1)}%` : '-'
      }${dStr}`;

      this.setFillRgb(0.08, 0.08, 0.1);
      this.drawText(label, x0 + 10, ry + 7, 7.5, 'F2', 'left');
      this.setFillRgb(0.3, 0.3, 0.35);
      this.drawText(meta, x0 + w - 10, ry + 7, 7.1, 'F2', 'right');

      this.setFillRgb(0.95, 0.95, 0.96);
      this.drawRect(x0 + 10, ry + 11, barW, 5.5, 'f');
      this.setFillRgb(0.61, 0.64, 0.69);
      this.drawRect(x0 + 10, ry + 11, (Math.max(0, Math.min(100, bVal)) / 100) * barW, 5.5, 'f');

      this.setFillRgb(0.95, 0.95, 0.96);
      this.drawRect(x0 + 10, ry + 18, barW, 6.5, 'f');
      this.setFillRgb(0.0, 0.41, 1.0);
      this.drawRect(x0 + 10, ry + 18, (Math.max(0, Math.min(100, aVal)) / 100) * barW, 6.5, 'f');
      ry += rowH;
    }

    this.y = topY + boxH + 6;
    this.setFillRgb(0.06, 0.06, 0.07);
    this.drawText(caption, this.marginL + this.contentW / 2, this.y + 6, 9.2, 'F2', 'center');
    this.y += 18;
  }

  addPageNumbers(skipFirstPage = true, bodyStartPage?: number, footerLeftText?: string): void {
    const cleanFooter = footerLeftText ? sanitizePdfText(footerLeftText) : '';
    for (let i = 0; i < this.pages.length; i++) {
      const num = i + 1;
      if (skipFirstPage && num === 1) continue;
      const label = formatPhysicalPageLabel(num, bodyStartPage);
      if (cleanFooter) {
        this.pages[i] += `0.450 0.480 0.540 rg\nBT /F1 7.50 Tf ${this.marginL.toFixed(2)} 30.00 Td (${escapePdfLiteral(cleanFooter)}) Tj ET\n`;
        const rightX = this.marginL + this.contentW - estimateWidth(label, 8.5, 'F1');
        this.pages[i] += `0.320 0.340 0.380 rg\nBT /F1 8.50 Tf ${rightX.toFixed(2)} 30.00 Td (${label}) Tj ET\n`;
      } else {
        const centerX = this.marginL + this.contentW / 2;
        this.pages[i] += `0.200 0.200 0.220 rg\nBT /F1 9.50 Tf ${(centerX - estimateWidth(label, 9.5, 'F1') / 2).toFixed(2)} 30.00 Td (${label}) Tj ET\n`;
      }
    }
  }

  buildBytes(): Uint8Array {
    // Object 1: Catalog, Object 2: Pages, Objects 3..7: Fonts, Optional Object 8: Image
    const objects: Uint8Array[] = [];
    const addObj = (content: string | Uint8Array): number => {
      const idx = objects.length + 1;
      if (typeof content === 'string') {
        objects.push(stringToLatin1Bytes(`${idx} 0 obj\n${content}\nendobj\n`));
      } else {
        objects.push(content);
      }
      return idx;
    };

    const addStreamObj = (dict: string, streamBytes: Uint8Array): number => {
      const idx = objects.length + 1;
      const head = stringToLatin1Bytes(`${idx} 0 obj\n<< ${dict} /Length ${streamBytes.length} >>\nstream\n`);
      const tail = stringToLatin1Bytes('\nendstream\nendobj\n');
      const combined = new Uint8Array(head.length + streamBytes.length + tail.length);
      combined.set(head, 0);
      combined.set(streamBytes, head.length);
      combined.set(tail, head.length + streamBytes.length);
      objects.push(combined);
      return idx;
    };

    const catalogId = addObj('<< /Type /Catalog /Pages 2 0 R >>');
    void catalogId;
    addObj(''); // Placeholder for Pages (obj 2)

    const f1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
    const f2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
    const f3 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
    const f4 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic /Encoding /WinAnsiEncoding >>');
    const f5 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    const xObjectEntries: string[] = [];
    if (this.logo) {
      const imageObjId = addStreamObj(
        `/Type /XObject /Subtype /Image /Width ${this.logo.width} /Height ${this.logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        this.logo.bytes,
      );
      xObjectEntries.push(`/Im1 ${imageObjId} 0 R`);
    }
    for (const extra of this.extraImages) {
      const exId = addStreamObj(
        `/Type /XObject /Subtype /Image /Width ${extra.asset.width} /Height ${extra.asset.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        extra.asset.bytes,
      );
      xObjectEntries.push(`/${extra.key} ${exId} 0 R`);
    }

    const resources = `<< /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R /F4 ${f4} 0 R /F5 ${f5} 0 R >>${
      xObjectEntries.length > 0 ? ` /XObject << ${xObjectEntries.join(' ')} >>` : ''
    } >>`;

    const pageIds: number[] = [];
    for (const pageStream of this.pages) {
      const contentId = addStreamObj('', stringToLatin1Bytes(pageStream));
      const pageId = addObj(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources ${resources} /Contents ${contentId} 0 R >>`,
      );
      pageIds.push(pageId);
    }

    const infoId = addObj(
      `<< /Creator (${escapePdfLiteral(sanitizePdfText(UTEST_ATTRIBUTION.shortLabel))}) /Producer (${escapePdfLiteral(UTEST_ATTRIBUTION.platformName)}) >>`,
    );

    objects[1] = stringToLatin1Bytes(
      `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`,
    );

    const header = stringToLatin1Bytes('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const offsets: number[] = [0];
    let totalLen = header.length;
    for (const obj of objects) {
      offsets.push(totalLen);
      totalLen += obj.length;
    }

    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${totalLen}\n%%EOF`;
    const endBytes = stringToLatin1Bytes(xref + trailer);

    const pdf = new Uint8Array(totalLen + endBytes.length);
    pdf.set(header, 0);
    let pos = header.length;
    for (const obj of objects) {
      pdf.set(obj, pos);
      pos += obj.length;
    }
    pdf.set(endBytes, pos);
    return pdf;
  }
}

async function prepareLogoAsset(dataUrl: string): Promise<PdfImageAsset | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const maxDim = 600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 200) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 200) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    const b64 = jpegUrl.split(',')[1] ?? '';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { bytes, width, height };
  } catch {
    return null;
  }
}

function drawDotLeaderList(
  doc: PdfDocBuilder,
  heading: string,
  entries: { label: string; level?: 0 | 1 | 2 | 3; page: number; bold?: boolean }[],
  bodyStartPage?: number,
): void {
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText(heading, doc.marginL + doc.contentW / 2, doc.y + 12, 12, 'F2', 'center');
  doc.y += 28;

  for (const item of entries) {
    const lvl = item.level ?? 0;
    const font: FontKey = item.bold || lvl === 0 ? 'F2' : 'F1';
    const fontSize = 10;
    const lineH = 18.5;
    doc.ensureSpace(lineH);

    const xLeft = doc.marginL + lvl * 14;
    const pageStr = formatPhysicalPageLabel(item.page || 0, bodyStartPage);
    const pageW = estimateWidth(pageStr, fontSize, font);
    const maxLabelW = doc.contentW - lvl * 14 - pageW - 20;

    let label = sanitizePdfText(item.label);
    if (estimateWidth(label, fontSize, font) > maxLabelW) {
      while (label.length > 4 && estimateWidth(`${label}...`, fontSize, font) > maxLabelW) {
        label = label.slice(0, -1);
      }
      label = `${label}...`;
    }

    doc.setFillRgb(0.06, 0.06, 0.07);
    doc.drawText(label, xLeft, doc.y + fontSize, fontSize, font, 'left');
    const labelW = estimateWidth(label, fontSize, font);
    const dotsStart = xLeft + labelW + 4;
    const dotsEnd = doc.marginL + doc.contentW - pageW - 4;
    if (dotsEnd > dotsStart + 4) {
      doc.setStrokeRgb(0.28, 0.28, 0.3);
      doc.setLineWidth(0.5);
      doc.drawLine(dotsStart, doc.y + fontSize - 0.5, dotsEnd, doc.y + fontSize - 0.5, '0.8 2.2');
    }
    doc.drawText(pageStr, doc.marginL + doc.contentW, doc.y + fontSize, fontSize, font, 'right');
    doc.y += lineH;
  }
}

function getDerivedMetrics(data: PrintReportData, analytics?: PrintAnalyticsData['analytics']): UsabilityMetricsSummary {
  if (data.usabilityMetrics) return data.usabilityMetrics;
  if (analytics?.usabilityMetrics) return analytics.usabilityMetrics;
  return computeUsabilityMetrics(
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
}

function getDerivedScenarios(data: PrintReportData, meta: AcademicReportMeta): TaskScenarioRow[] {
  const base: TaskScenarioRow[] =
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
          objectiveText: formatMissionObjective({
            startUrl: '/',
            successType: 'manual',
            successValue: '',
          }),
        }));

  return base.map((sc) => ({
    ...sc,
    objectiveText: meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
  }));
}

function buildTaskChartDataForPdf(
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

async function prepareHeatmapPdfAssets(
  visuals: ReportTaskVisual[],
): Promise<{ visual: ReportTaskVisual; asset: PdfImageAsset }[]> {
  const out: { visual: ReportTaskVisual; asset: PdfImageAsset }[] = [];
  for (const v of visuals.slice(0, 6)) {
    const rendered = await renderHeatmapVisualPng(v);
    if (!rendered) continue;
    const jpeg = await prepareLogoAsset(rendered.dataUrl);
    if (jpeg) out.push({ visual: v, asset: jpeg });
  }
  return out;
}

function renderDocument(
  data: PrintReportData,
  analytics: PrintAnalyticsData['analytics'] | undefined,
  meta: AcademicReportMeta,
  sections: AcademicPdfSections,
  logo: PdfImageAsset | null,
  prevSnapshot: LayoutSnapshot | null,
  heatmapAssets: { visual: ReportTaskVisual; asset: PdfImageAsset }[] = [],
): { doc: PdfDocBuilder; snapshot: LayoutSnapshot } {
  const doc = new PdfDocBuilder(logo, meta.marginPreset ?? 'standard');
  const cx = doc.marginL + doc.contentW / 2;
  const toc: TocEntry[] = [];
  const tables: TableEntry[] = [];
  const figures: TableEntry[] = [];
  let tableCounter = 0;
  let figureCounter = 0;
  let secCode = 65; // 'A'
  const nextLetter = () => String.fromCharCode(secCode++);

  const nextTableCaption = (label: string) => {
    tableCounter += 1;
    return `Tabel ${tableCounter}. ${label}`;
  };
  const nextFigureCaption = (label: string) => {
    figureCounter += 1;
    return `Gambar ${figureCounter}. ${label}`;
  };

  const metrics = getDerivedMetrics(data, analytics);
  const scenarios = getDerivedScenarios(data, meta);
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

  // ==========================================================
  // PAGE 1: COVER
  // ==========================================================
  doc.y = Math.max(doc.marginT + 20, 82);
  const titleLines = wrapText(
    meta.reportTitle || `Evaluasi UI/UX ${data.study.title}\ndengan Usability Testing dan System Usability Scale (SUS)`,
    doc.contentW - 12,
    13.5,
    'F2',
  );
  doc.setFillRgb(0.05, 0.05, 0.06);
  for (const tl of titleLines) {
    doc.drawText(tl, cx, doc.y + 12, 13.5, 'F2', 'center');
    doc.y += 20;
  }

  // Logo space
  doc.y = Math.max(doc.y + 28, 195);
  if (logo) {
    const maxLogoW = 140;
    const maxLogoH = 140;
    const scale = Math.min(maxLogoW / logo.width, maxLogoH / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    doc.drawImage(cx - lw / 2, doc.y, lw, lh);
    doc.y += lh + 48;
  } else {
    doc.y = Math.max(doc.y + 30, 260);
  }

  const authors = parseAcademicAuthors(meta.authorsText);
  if (meta.groupName.trim() || authors.length > 0) {
    doc.setFillRgb(0.06, 0.06, 0.07);
    doc.drawText('Disusun oleh:', cx, doc.y + 11, 11, 'F1', 'center');
    doc.y += 19;
    if (meta.groupName.trim()) {
      doc.drawText(meta.groupName.trim(), cx, doc.y + 11, 11.5, 'F2', 'center');
      doc.y += 28;
    }
    if (authors.length > 0) {
      const blockW = Math.min(300, doc.contentW - 20);
      const xStart = cx - blockW / 2;
      for (const a of authors) {
        doc.drawText(a.name, xStart, doc.y + 10.5, 11, 'F2', 'left');
        if (a.id) {
          doc.drawText(`(${a.id})`, xStart + blockW, doc.y + 10.5, 11, 'F2', 'right');
        }
        doc.y += 20;
      }
      doc.y += 20;
    }
  }

  if (meta.supervisorName.trim()) {
    doc.y = Math.max(doc.y + 16, 540);
    doc.setFillRgb(0.06, 0.06, 0.07);
    doc.drawText(meta.supervisorLabel.trim() || 'Dosen Pengampu:', cx, doc.y + 10, 10.5, 'F1', 'center');
    doc.y += 18;
    doc.drawText(meta.supervisorName.trim(), cx, doc.y + 11, 11, 'F2', 'center');
  }

  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  doc.y = Math.min(PAGE_H - doc.marginB - Math.max(3, instLines.length + 1) * 17, 700);
  doc.setFillRgb(0.05, 0.05, 0.06);
  if (instLines.length > 0) {
    for (const il of instLines) {
      doc.drawText(il.toUpperCase(), cx, doc.y + 11, 11, 'F2', 'center');
      doc.y += 17;
    }
    if (meta.reportDate.trim()) {
      doc.drawText(meta.reportDate.trim(), cx, doc.y + 10, 9.5, 'F1', 'center');
    }
  } else {
    doc.drawText(data.study.title.toUpperCase(), cx, doc.y + 11, 11, 'F2', 'center');
    doc.y += 17;
    if (data.study.targetType !== 'prototype') {
      doc.drawText(data.study.baseUrl, cx, doc.y + 10, 9.5, 'F1', 'center');
      doc.y += 16;
    }
    doc.drawText(meta.reportDate, cx, doc.y + 10, 10, 'F1', 'center');
  }

  // ==========================================================
  // PAGE 2+: DAFTAR ISI (Roman numerals i, ii, iii...)
  // ==========================================================
  const prevBodyStart = prevSnapshot?.bodyStartPage;
  const includeLofPage = prevSnapshot === null || prevSnapshot.figures.length > 0;
  doc.addPage();
  const tocStartPage = doc.pageNumber;
  const tocPlaceholder = prevSnapshot?.toc ?? [];
  drawDotLeaderList(
    doc,
    'DAFTAR ISI',
    tocPlaceholder.length > 0
      ? tocPlaceholder
      : [
          { label: 'DAFTAR ISI', level: 0, page: 2, bold: true },
          { label: 'DAFTAR TABEL', level: 0, page: 3, bold: true },
          ...(includeLofPage ? [{ label: 'DAFTAR GAMBAR', level: 0 as const, page: 4, bold: true }] : []),
        ],
    prevBodyStart,
  );
  const tocPages = doc.pageNumber - tocStartPage + 1;
  toc.push({ label: 'DAFTAR ISI', level: 0, page: tocStartPage, bold: true });

  // ==========================================================
  // DAFTAR TABEL
  // ==========================================================
  doc.addPage();
  const lotStartPage = doc.pageNumber;
  drawDotLeaderList(
    doc,
    'DAFTAR TABEL',
    (prevSnapshot?.tables ?? []).map((t) => ({ label: t.caption, page: t.page, bold: true })),
    prevBodyStart,
  );
  const lotPages = doc.pageNumber - lotStartPage + 1;
  toc.push({ label: 'DAFTAR TABEL', level: 0, page: lotStartPage, bold: true });

  // ==========================================================
  // DAFTAR GAMBAR (only when figures exist)
  // ==========================================================
  let lofPages = 0;
  if (includeLofPage) {
    doc.addPage();
    const lofStartPage = doc.pageNumber;
    drawDotLeaderList(
      doc,
      'DAFTAR GAMBAR',
      (prevSnapshot?.figures ?? []).map((f) => ({ label: f.caption, page: f.page, bold: true })),
      prevBodyStart,
    );
    lofPages = doc.pageNumber - lofStartPage + 1;
    toc.push({ label: 'DAFTAR GAMBAR', level: 0, page: lofStartPage, bold: true });
  }

  // ==========================================================
  // BODY: LATAR BELAKANG & PENDAHULUAN (Arabic numerals 1, 2, 3...)
  // ==========================================================
  doc.addPage();
  const bodyStartPage = doc.pageNumber;
  if (sections.narrative) {
    toc.push({ label: 'LATAR BELAKANG', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('LATAR BELAKANG', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.backgroundText.trim() || defaults.background, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });

    doc.y += 10;
    doc.ensureSpace(44);
    toc.push({ label: 'PENDAHULUAN', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('PENDAHULUAN', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.introductionText.trim() || defaults.introduction, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });
  }

  // ==========================================================
  // PEMBAHASAN
  // ==========================================================
  if (sections.narrative) {
    doc.addPage();
  }
  toc.push({ label: 'PEMBAHASAN', level: 0, page: doc.pageNumber, bold: true });
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText('PEMBAHASAN', cx, doc.y + 11, 11.5, 'F2', 'center');
  doc.y += 24;

  // A. Task Scenario
  if (sections.scenarios && scenarios.length > 0) {
    const heading = `${nextLetter()}. Task Scenario`;
    toc.push({ label: heading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(heading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Task Scenario berfungsi sebagai panduan dan kerangka kerja utama dalam pelaksanaan Usability Testing. Skenario berikut merupakan rangkaian tugas spesifik yang dikerjakan responden untuk meniru alur penggunaan nyata.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );
    const caption = nextTableCaption('Task Scenario');
    doc.drawTable({
      headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
      rows: scenarios.map((sc) => {
        const descParts = [
          sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
          sc.instruction?.trim() ? sc.instruction.trim() : '-',
        ].filter(Boolean);
        return [`Task ${sc.orderIndex}`, sc.title, descParts.join('\n'), sc.objectiveText];
      }),
      colWidths: [48, 102, 186, 147.28],
      colAligns: ['left', 'left', 'left', 'left'],
      fontSize: 8.5,
      caption,
      onCaptionPage: (p) => tables.push({ caption, page: p }),
    });
  }

  // B. Usability Testing
  if (sections.quantitative || sections.qualitative || sections.issues) {
    doc.ensureSpace(46);
    const heading = `${nextLetter()}. Usability Testing`;
    toc.push({ label: heading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(heading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Usability Testing digunakan untuk menilai kemudahan dan efektivitas pengguna saat berinteraksi dengan sistem melalui serangkaian skenario tugas yang terukur.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );
  }

  // B.1 Data Kuantitatif
  if (sections.quantitative) {
    doc.ensureSpace(40);
    toc.push({ label: '1. Data Kuantitatif', level: 2, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('1. Data Kuantitatif', doc.marginL + 12, doc.y + 10, 10.5, 'F2', 'left');
    doc.y += 16;

    for (const t of data.tasks) {
      const caption = nextTableCaption(`Data Kuantitatif Task ${t.orderIndex}`);
      const quantRows = t.quantitative.map((q) => [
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
      if (quantRows.length > 0) {
        quantRows.push([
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
        quantRows.push(['-', '0,00', '0', '0', '0', '0/0', '-', 'Belum ada data', '0%']);
      }

      doc.drawTable({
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
        rows: quantRows,
        colWidths: [64, 48, 34, 34, 38, 52, 74, 80, 59.28],
        colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
        fontSize: 7.4,
        boldLastRow: t.quantitative.length > 0,
        caption,
        onCaptionPage: (p) => tables.push({ caption, page: p }),
      });
    }

    // a. Learnability
    doc.ensureSpace(88);
    toc.push({ label: 'a. Learnability', level: 3, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('a. Learnability', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
    doc.y += 16;
    doc.writeParagraph(
      'Pengukuran learnability menilai seberapa mudah pengguna mempelajari dan menyelesaikan tugas. Indikator yang digunakan adalah tingkat keberhasilan penyelesaian tugas (task success rate).',
      { fontSize: 10, lineHeight: 15, indent: 22, spaceAfter: 5 },
    );
    doc.writeParagraph(
      `Langkah 1 - Total peluang keberhasilan: ${metrics.totalOpportunities} percobaan task (${metrics.taskCount} task).`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 3 },
    );
    doc.writeParagraph('Langkah 2 - Jumlah task yang berhasil:', {
      fontSize: 9.8,
      font: 'F2',
      indent: 22,
      spaceAfter: 2,
    });
    for (const tm of metrics.perTask) {
      doc.writeBullet(
        `Task ${tm.orderIndex} (${tm.title}): berhasil ${tm.successCount} dari ${tm.totalAttempts} percobaan (${fmtDec(tm.successRatePct, 1)}%).`,
        28,
        9.4,
      );
    }
    doc.writeParagraph(
      `Langkah 3 - Success Rate (Learnability): ${metrics.totalSuccesses} : ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.learnabilityPct, 2)}% (tanpa petunjuk: ${fmtDec(metrics.unassistedLearnabilityPct, 2)}%).`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 10 },
    );

    // b. Efficiency
    doc.ensureSpace(82);
    toc.push({ label: 'b. Efficiency', level: 3, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('b. Efficiency', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
    doc.y += 16;
    doc.writeParagraph(
      'Efficiency mengukur seberapa cepat pengguna menyelesaikan task berdasarkan rata-rata waktu penyelesaian per tugas.',
      { fontSize: 10, lineHeight: 15, indent: 22, spaceAfter: 5 },
    );
    doc.writeParagraph(
      `Langkah 1 - Total percobaan task: ${metrics.totalOpportunities} percobaan.`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 3 },
    );
    doc.writeParagraph('Langkah 2 - Rata-rata waktu per task:', {
      fontSize: 9.8,
      font: 'F2',
      indent: 22,
      spaceAfter: 2,
    });
    for (const tm of metrics.perTask) {
      doc.writeBullet(`Task ${tm.orderIndex}: ${fmtDec(tm.avgDurationSec, 2)} detik`, 28, 9.4);
    }
    doc.writeParagraph(
      `Langkah 3 - Efficiency (Time): ${fmtDec(metrics.efficiencySumOfTaskAvgsSec, 2)} : ${Math.max(1, metrics.attemptedTaskCount)} = ${fmtDec(metrics.efficiencyAvgSec, 2)} detik.`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 10 },
    );

    // c. Error
    doc.ensureSpace(88);
    toc.push({ label: 'c. Error', level: 3, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('c. Error', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
    doc.y += 16;
    doc.writeParagraph(
      'Metrik error mengukur persentase percobaan yang mengalami kegagalan (give up/drop-off) atau friksi interaksi (salah klik > 0, nyasar URL > 0, rage click > 0, atau dead click >= 2).',
      { fontSize: 10, lineHeight: 15, indent: 22, spaceAfter: 5 },
    );
    doc.writeParagraph(
      `Langkah 1 - Total peluang task: ${metrics.totalOpportunities} percobaan.`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 3 },
    );
    doc.writeParagraph('Langkah 2 - Jumlah percobaan dengan error per task:', {
      fontSize: 9.8,
      font: 'F2',
      indent: 22,
      spaceAfter: 2,
    });
    for (const tm of metrics.perTask) {
      doc.writeBullet(
        `Task ${tm.orderIndex}: ${tm.errorAttemptCount} percobaan (gagal: ${tm.failureCount}, salah klik: ${tm.wrongClickTotal}, nyasar: ${tm.offPathTotal}, rage: ${tm.rageClickTotal}, dead: ${tm.deadClickTotal}).`,
        28,
        9.4,
      );
    }
    doc.writeParagraph(
      `Langkah 3 - Error Rate: ${metrics.totalErrorAttempts} : ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.errorRatePct, 2)}%.`,
      { fontSize: 9.8, font: 'F2', indent: 22, spaceAfter: 12 },
    );
  }

  // B.2 Data Kualitatif
  if (sections.qualitative) {
    doc.ensureSpace(40);
    toc.push({ label: '2. Data Kualitatif', level: 2, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('2. Data Kualitatif', doc.marginL + 12, doc.y + 10, 10.5, 'F2', 'left');
    doc.y += 16;

    for (const t of data.tasks) {
      const caption = nextTableCaption(`Data Kualitatif Task ${t.orderIndex}`);
      const qualRows =
        t.qualitative.length > 0
          ? t.qualitative.map((q) => {
              const fbParts = [
                q.feedbackTags && q.feedbackTags.length > 0 ? `[${q.feedbackTags.join(', ')}]` : '',
                q.feedbackText || '',
              ].filter(Boolean);
              const issueParts = [
                q.autoFlags.length > 0 ? q.autoFlags.join('; ') : '',
                q.usabilityIssue || '',
              ].filter(Boolean);
              return [
                q.participantCode,
                formatMissionStatusLabel(q.status),
                HINT_LABEL[q.hintSource] ?? q.hintSource,
                q.seqScore !== null ? `${q.seqScore}/7` : '-',
                fbParts.join('\n') || '-',
                issueParts.join('\n') || '-',
                q.researcherNote || '-',
              ];
            })
          : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];

      doc.drawTable({
        headers: [
          'Resp.',
          'Status',
          'Petunjuk',
          'SEQ',
          'Feedback Responden',
          'Task Issue',
          'Catatan Peneliti',
        ],
        rows: qualRows,
        colWidths: [34, 58, 56, 30, 112, 100, 93.28],
        colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
        fontSize: 7.2,
        caption,
        onCaptionPage: (p) => tables.push({ caption, page: p }),
      });
    }
  }

  // B.2.a Temuan Masalah
  if (sections.issues) {
    doc.ensureSpace(48);
    toc.push({ label: 'a. Temuan Masalah', level: 3, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('a. Temuan Masalah', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
    doc.y += 16;
    doc.writeParagraph(
      'Berdasarkan hasil usability testing yang telah dilaksanakan, berikut rangkuman kendala utama yang dialami responden beserta tingkat keparahan (skala Nielsen S0-S4) dan sumber bukti sesi.',
      { fontSize: 10, lineHeight: 15, indent: 22, spaceAfter: 8 },
    );
    const caption = nextTableCaption('Temuan Masalah');
    const issueRows =
      issues.length > 0
        ? issues.map((iss, idx) => {
            const metaSev = getNielsenSeverityMeta(iss.severity);
            const evText =
              iss.evidence.length > 0
                ? iss.evidence
                    .map((ev) => `${ev.participantCode} (${formatOffsetMs(ev.offsetMs)})`)
                    .join(', ')
                : `Task ${iss.missionOrderIndex ?? '-'}`;
            return [
              String(idx + 1),
              iss.title,
              `${metaSev.code} (${metaSev.shortLabel})`,
              iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum',
              evText,
            ];
          })
        : [['-', 'Belum ada isu terstruktur yang dicatat pada Sintesis Isu.', '-', '-', '-']];
    doc.drawTable({
      headers: ['No', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
      rows: issueRows,
      colWidths: [28, 198, 72, 52, 133.28],
      colAligns: ['center', 'left', 'center', 'center', 'left'],
      fontSize: 8,
      caption,
      onCaptionPage: (p) => tables.push({ caption, page: p }),
    });

    for (let i = 0; i < issues.length; i++) {
      const iss = issues[i];
      if (!iss.description.trim()) continue;
      doc.writeParagraph(`Masalah ${i + 1} (${iss.title}): ${iss.description.trim()}`, {
        fontSize: 9.6,
        lineHeight: 14.8,
        indent: 22,
        align: 'justify',
        spaceAfter: 5,
      });
    }
  }

  // C. System Usability Scale (SUS)
  if (sections.sus) {
    doc.ensureSpace(48);
    const susHeading = `${nextLetter()}. System Usability Scale (SUS)`;
    toc.push({ label: susHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(susHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Kuesioner System Usability Scale (SUS) terdiri dari 10 pernyataan baku dengan skala Likert 5 tingkat (1 = Sangat Tidak Setuju hingga 5 = Sangat Setuju) untuk mengevaluasi kepuasan dan kemudahan penggunaan sistem secara menyeluruh.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );

    const likertCaption = nextTableCaption('Skala Likert');
    doc.drawTable({
      headers: ['No', 'Skala', 'Skor'],
      rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label, String(l.score)]),
      colWidths: [60, 323.28, 100],
      colAligns: ['center', 'left', 'center'],
      fontSize: 8.5,
      caption: likertCaption,
      onCaptionPage: (p) => tables.push({ caption: likertCaption, page: p }),
    });

    const qCaption = nextTableCaption('Daftar Pertanyaan Kuesioner SUS');
    doc.drawTable({
      headers: ['No', 'Pertanyaan (Question)'],
      rows: SUS_QUESTIONS_ID.map((q) => [
        q.code,
        q.polarity === 'negative' ? `${q.text} (R)` : q.text,
      ]),
      colWidths: [48, 435.28],
      colAligns: ['center', 'left'],
      fontSize: 8.5,
      caption: qCaption,
      onCaptionPage: (p) => tables.push({ caption: qCaption, page: p }),
    });

    doc.writeParagraph('Keterangan: (R) = Pernyataan negatif. Langkah perhitungan skor SUS:', {
      fontSize: 9.5,
      font: 'F3',
      spaceAfter: 4,
    });
    doc.writeBullet('1. Mengonversi skor: pernyataan positif (Q1, Q3, Q5, Q7, Q9) dihitung x - 1; pernyataan negatif (Q2, Q4, Q6, Q8, Q10) dihitung 5 - x.', 12, 9.5);
    doc.writeBullet('2. Menghitung total skor setiap responden dengan menjumlahkan seluruh nilai konversi C1 s.d. C10 (rentang 0 - 40).', 12, 9.5);
    doc.writeBullet('3. Mengonversi ke skala SUS dengan mengalikan total skor responden terhadap 2,5 (rentang 0 - 100).', 12, 9.5);
    doc.y += 4;

    // Raw SUS Table
    const rawCaption = nextTableCaption('Hasil Skor Responden');
    const rawRows = data.sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]);
    if (rawRows.length > 0) {
      const avgRaw = Array.from({ length: 10 }, (_, idx) =>
        fmtDec(
          data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0) /
            data.sus.rawTable.length,
          1,
        ),
      );
      rawRows.push(['Rata-rata', ...avgRaw]);
    } else {
      rawRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
    }
    doc.drawTable({
      headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
      rows: rawRows,
      colWidths: [83.28, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
      fontSize: 8,
      boldLastRow: data.sus.rawTable.length > 0,
      caption: rawCaption,
      onCaptionPage: (p) => tables.push({ caption: rawCaption, page: p }),
    });

    // Calculation SUS Table
    const calcCaption = nextTableCaption('Hasil Perhitungan SUS');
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
    doc.drawTable({
      headers: ['Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
      rows: calcRows,
      colWidths: [40, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 30, 36, 26, 91.28],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'left'],
      fontSize: 7.2,
      boldLastRow: data.sus.calculationTable.length > 0,
      tintedColIndex: 12,
      tintFn: (text, rowIdx) => {
        if (rowIdx === data.sus.calculationTable.length) return [0.95, 0.95, 0.96];
        const num = Number(text.replace(',', '.'));
        if (!Number.isFinite(num)) return null;
        if (num > 70) return [0.92, 0.97, 0.94];
        if (num >= 50) return [0.99, 0.96, 0.89];
        return [0.99, 0.93, 0.93];
      },
      caption: calcCaption,
      onCaptionPage: (p) => tables.push({ caption: calcCaption, page: p }),
    });

    // Grade Scale Table (aligned to Bangor/Sauro-Lewis & sus.ts)
    const gradeCaption = nextTableCaption('SUS Score Grade Scale (Bangor et al.)');
    doc.drawTable({
      headers: ['No', 'Grade', 'Keterangan'],
      rows: SUS_GRADE_RANGES.map((g, idx) => [String(idx + 1), g.grade, g.rangeLabel]),
      colWidths: [60, 120, 303.28],
      colAligns: ['center', 'center', 'center'],
      fontSize: 8.5,
      caption: gradeCaption,
      onCaptionPage: (p) => tables.push({ caption: gradeCaption, page: p }),
    });

    // Figure 1: Bangor 3-tier Ruler
    const figCaption = nextFigureCaption('Rating scale SUS scores');
    doc.drawSusRuler(data.sus.avgSusScore, figCaption, (p) =>
      figures.push({ caption: figCaption, page: p }),
    );

    // Interpretation paragraph
    if (data.sus.avgSusScore !== null) {
      const interp = getSusInterpretation(data.sus.avgSusScore);
      doc.writeParagraph(
        `Pada skor ${fmtDec(data.sus.avgSusScore, 1)}, metrik satisfaction menunjukkan tingkat kepuasan pengguna berada pada kategori "${interp.acceptability}", Grade ${interp.grade} ("${interp.adjective}"). Hal ini mengacu pada standar interpretasi Bangor et al. (Not Acceptable < 50, Marginal 50 - 70, Acceptable > 70).`,
        { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 10 },
      );
    }

    // Optional SUS Diagnostics
    if (sections.susDiagnostics && data.sus.calculationTable.length > 0) {
      const diag = computeSusItemDiagnostics(data.sus.calculationTable.map((c) => c.convertedScores));
      const diagCaption = nextTableCaption('Diagnostik per Butir SUS (Q1-Q10)');
      doc.drawTable({
        headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
        rows: diag.map((d) => [
          d.code,
          d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
          d.text,
          fmtDec(d.avgConverted, 2),
          d.isWeakest ? 'Prioritas' : '-',
        ]),
        colWidths: [40, 62, 241.28, 72, 68],
        colAligns: ['center', 'center', 'left', 'center', 'center'],
        fontSize: 7.6,
        caption: diagCaption,
        onCaptionPage: (p) => tables.push({ caption: diagCaption, page: p }),
      });
    }
  }

  // Optional Custom Survey
  if (sections.customSurvey && data.customSurvey && data.customSurvey.length > 0) {
    const surveyCaption = nextTableCaption('Ringkasan Pertanyaan Tambahan');
    doc.drawTable({
      headers: ['No', 'Pertanyaan', 'Tipe', 'Ringkasan Jawaban'],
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
      colWidths: [30, 175, 76, 202.28],
      colAligns: ['center', 'left', 'center', 'left'],
      fontSize: 7.8,
      caption: surveyCaption,
      onCaptionPage: (p) => tables.push({ caption: surveyCaption, page: p }),
    });
  }

  // Optional Profiles
  if (sections.profiles && data.profiles.length > 0) {
    const pFields = data.study.profileFields;
    const baseCols = [50, 96, 56];
    const dynW =
      pFields.length > 0
        ? Math.max(40, (doc.contentW - 202) / pFields.length)
        : Math.max(40, doc.contentW - 202);
    const profCaption = nextTableCaption('Profil Responden');
    doc.drawTable({
      headers: ['Resp.', 'Nama', 'Perangkat', ...pFields.map((f) => f.label)],
      rows: data.profiles.map((p) => [
        p.participantCode,
        p.participantName,
        p.viewportBucket,
        ...pFields.map((f) => p.profile[f.id] ?? '-'),
      ]),
      colWidths:
        pFields.length > 0
          ? [...baseCols, ...pFields.map(() => dynW)]
          : [72, 230, 181.28],
      colAligns: ['left', 'left', 'center', ...pFields.map(() => 'left' as const)],
      fontSize: 7.8,
      caption: profCaption,
      onCaptionPage: (p) => tables.push({ caption: profCaption, page: p }),
    });
  }

  // Optional Segment Cross-Tab Tables
  if (sections.crossTabs !== false && data.crossTabs && data.crossTabs.length > 0) {
    doc.ensureSpace(100);
    const ctHeading = `${nextLetter()}. Perbandingan Segmen (Cross-Tab)`;
    toc.push({ label: ctHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(ctHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    for (const grp of data.crossTabs) {
      const ctCaption = nextTableCaption(`Perbandingan Metrik per Segmen (${grp.dimensionLabel})`);
      doc.drawTable({
        headers: [grp.dimensionLabel, 'Resp.', 'Learnability', 'Efficiency', 'Error Rate', 'SUS', 'Grade', 'Kategori'],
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
        colWidths: [96, 40, 66, 66, 62, 42, 34, 77.28],
        colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
        fontSize: 7.8,
        boldLastRow: true,
        tintedColIndex: 5,
        tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === grp.rows.length - 1),
        caption: ctCaption,
        onCaptionPage: (p) => tables.push({ caption: ctCaption, page: p }),
      });
    }
  }

  // Advanced Statistics, Vector Charts & Reliability (ISO 25062 + Sauro-Lewis + Cronbach Alpha)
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
    const taskChartData = buildTaskChartDataForPdf(data, digest);

    doc.ensureSpace(120);
    const statHeading = `${nextLetter()}. Analisis Statistik Lanjutan & Reliabilitas (ISO 25062)`;
    toc.push({ label: statHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(statHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    if (taskChartData.length > 0) {
      const figSuccessCap = nextFigureCaption('Grafik Perbandingan Tingkat Keberhasilan per Task');
      doc.drawTaskSuccessChart(taskChartData, figSuccessCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figSuccessCap, page: p }),
      });

      const figDurCap = nextFigureCaption('Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task');
      doc.drawTaskDurationChart(taskChartData, figDurCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figDurCap, page: p }),
      });
    }

    if (sections.sus && sections.susDiagnostics && susConverted.length > 0) {
      const diag = computeSusItemDiagnostics(susConverted);
      const figDiagCap = nextFigureCaption('Profil Kontribusi Rata-rata per Butir SUS (Q1-Q10)');
      doc.drawSusDiagnosticsChart(diag, figDiagCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figDiagCap, page: p }),
      });
    }

    const statTblCap = nextTableCaption(
      'Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Uji Reliabilitas',
    );
    doc.drawTable({
      headers: ['Indikator Statistik', 'Hasil', 'Standar / Interpretasi'],
      rows: [
        [
          'Completion Rate (Adjusted-Wald 95% CI)',
          `${fmtDec(compCI.ratePct, 1)}%`,
          `95% CI: ${fmtDec(compCI.lowPct, 1)}% - ${fmtDec(compCI.highPct, 1)}% (${compCI.successes}/${compCI.trials})`,
        ],
        [
          'SUS Mean +- SD (Student-t 95% CI)',
          susAdv.descriptive.n > 0
            ? `${fmtDec(susAdv.descriptive.mean, 1)} +- ${fmtDec(susAdv.descriptive.sd, 1)}`
            : '-',
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `Median ${fmtDec(susAdv.descriptive.median, 1)} | 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} - ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : 'Minimal 2 responden untuk SD & CI',
        ],
        [
          'Sauro-Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin terhadap benchmark global 68`
            : '-',
        ],
        [
          'Sub-Skala SUS (Lewis & Sauro, 2009)',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `Usability ${fmtDec(susAdv.usabilitySubscale, 1)} | Learnability ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          '8 butir Usability (Q1-Q3, Q5-Q9) vs 2 butir Learnability (Q4, Q10)',
        ],
        [
          "Reliabilitas SUS (Cronbach's Alpha)",
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation}. ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWidths: [148, 102, 233.28],
      colAligns: ['left', 'center', 'left'],
      fontSize: 7.8,
      caption: statTblCap,
      onCaptionPage: (p) => tables.push({ caption: statTblCap, page: p }),
    });

    if (digest.taskStats.length > 0) {
      const distCap = nextTableCaption('Sebaran Waktu Penyelesaian (Mean, Median, Geo. Mean, SD) & 95% CI per Task');
      doc.drawTable({
        headers: ['Task', 'Success (95% CI)', 'Mean', 'Median', 'Geo. Mean', 'SD', 'SEQ'],
        rows: digest.taskStats.map((ts) => [
          `Task ${ts.orderIndex}: ${ts.title}`,
          `${fmtDec(ts.successCI.ratePct, 1)}% (${fmtDec(ts.successCI.lowPct, 0)}-${fmtDec(ts.successCI.highPct, 0)}%)`,
          ts.durationStats.n > 0 ? `${fmtDec(ts.durationStats.mean, 1)} dtk` : '-',
          ts.durationStats.n > 0 ? `${fmtDec(ts.durationStats.median, 1)} dtk` : '-',
          ts.durationStats.geometricMean !== null ? `${fmtDec(ts.durationStats.geometricMean, 1)} dtk` : '-',
          ts.durationStats.n >= 2 ? `${fmtDec(ts.durationStats.sd, 1)}` : '-',
          ts.avgSeq !== null ? `${fmtDec(ts.avgSeq, 1)}/7` : '-',
        ]),
        colWidths: [145, 92, 54, 54, 58, 40, 40.28],
        colAligns: ['left', 'center', 'right', 'right', 'right', 'right', 'center'],
        fontSize: 7.4,
        caption: distCap,
        onCaptionPage: (p) => tables.push({ caption: distCap, page: p }),
      });
    }
  }

  // Optional Heatmap Visual Evidence
  if (meta.includeHeatmapThumbnails !== false && heatmapAssets.length > 0) {
    doc.ensureSpace(180);
    const hmHeading = `${nextLetter()}. Bukti Visual Heatmap & Pola Klik`;
    toc.push({ label: hmHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(hmHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    for (const hm of heatmapAssets) {
      const imKey = doc.registerImage(hm.asset);
      const maxW = doc.contentW;
      const maxH = 260;
      const ratio = Math.min(maxW / Math.max(1, hm.asset.width), maxH / Math.max(1, hm.asset.height));
      const dw = hm.asset.width * ratio;
      const dh = hm.asset.height * ratio;
      doc.ensureSpace(dh + 32);
      const ix = doc.marginL + (doc.contentW - dw) / 2;
      doc.drawRegisteredImage(imKey, ix, doc.y, dw, dh);
      doc.y += dh + 6;
      const hmCap = nextFigureCaption(
        `Heatmap Task ${hm.visual.orderIndex} - ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik)`,
      );
      figures.push({ caption: hmCap, page: doc.pageNumber });
      doc.setFillRgb(0.06, 0.06, 0.07);
      doc.drawText(hmCap, doc.marginL + doc.contentW / 2, doc.y + 6, 8.8, 'F2', 'center');
      doc.y += 20;
    }
  }

  // Final Summary Table: Hasil Perhitungan Metrik
  const metricCaption = nextTableCaption('Hasil Perhitungan Metrik');
  doc.drawTable({
    headers: ['Metrik Usability', 'Hasil Data'],
    rows: [
      ['Learnability', `${fmtDec(metrics.learnabilityPct, 2)}%`],
      ['Efficiency', `${fmtDec(metrics.efficiencyAvgSec, 2)} detik`],
      ['Error Rate', `${fmtDec(metrics.errorRatePct, 2)}%`],
      [
        'Satisfaction (SUS)',
        data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-',
      ],
    ],
    colWidths: [241.64, 241.64],
    colAligns: ['center', 'center'],
    fontSize: 9.2,
    caption: metricCaption,
    onCaptionPage: (p) => tables.push({ caption: metricCaption, page: p }),
  });

  // PENUTUP
  if (sections.narrative) {
    doc.ensureSpace(150);
    doc.y += 10;
    toc.push({ label: 'PENUTUP', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('PENUTUP', doc.marginL + doc.contentW / 2, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.conclusionText.trim() || defaults.conclusion, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });
  }

  // DAFTAR PUSTAKA (APA 7th)
  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    doc.addPage();
    toc.push({ label: 'DAFTAR PUSTAKA', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('DAFTAR PUSTAKA', doc.marginL + doc.contentW / 2, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 24;
    for (const ref of refs) {
      doc.writeParagraph(ref.citation, {
        fontSize: 9.6,
        lineHeight: 14.8,
        indent: 18,
        firstLineIndent: -18,
        align: 'left',
        spaceAfter: 7,
      });
    }
  }

  doc.addPageNumbers(true, bodyStartPage);

  return {
    doc,
    snapshot: { toc, tables, figures, tocPages, lotPages, lofPages, bodyStartPage },
  };
}

export async function generateAcademicReportPdf(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  const [logo, heatmapAssets] = await Promise.all([
    prepareLogoAsset(input.meta.logoDataUrl),
    input.meta.includeHeatmapThumbnails !== false && input.visuals?.length
      ? prepareHeatmapPdfAssets(input.visuals)
      : Promise.resolve([]),
  ]);

  let snapshot: LayoutSnapshot | null = null;
  let finalDoc: PdfDocBuilder | null = null;

  // Up to 3 passes so TOC/LOT/LOF page counts and Roman/Arabic dot-leader page numbers converge 100% accurately.
  for (let pass = 0; pass < 3; pass++) {
    const result = renderDocument(
      input.data,
      input.analytics,
      input.meta,
      input.sections,
      logo,
      snapshot,
      heatmapAssets,
    );
    const same =
      snapshot !== null &&
      JSON.stringify(snapshot) === JSON.stringify(result.snapshot);
    snapshot = result.snapshot;
    finalDoc = result.doc;
    if (same) break;
  }

  const bytes = finalDoc!.buildBytes();
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
}

export async function generateExecutiveReportPdf(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  const { data, analytics, meta, sections, visuals = [] } = input;
  const [logo, heatmapAssets] = await Promise.all([
    prepareLogoAsset(meta.logoDataUrl),
    meta.includeHeatmapThumbnails !== false && visuals.length > 0
      ? prepareHeatmapPdfAssets(visuals)
      : Promise.resolve([]),
  ]);

  const doc = new PdfDocBuilder(logo, 'standard');
  const metrics = getDerivedMetrics(data, analytics);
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
  const taskChartData = buildTaskChartDataForPdf(data, digest);
  const geos = digest.taskStats
    .map((ts) => ts.durationStats.geometricMean)
    .filter((v): v is number => v !== null);
  const avgGeoSec = geos.length > 0 ? geos.reduce((a, b) => a + b, 0) / geos.length : null;

  // Header Banner
  doc.setFillRgb(0.0, 0.41, 1.0);
  doc.drawRect(doc.marginL, doc.y, doc.contentW, 4, 'f');
  doc.y += 14;
  doc.setFillRgb(0.35, 0.4, 0.48);
  doc.drawText('UTEST - LAPORAN EKSEKUTIF USABILITY', doc.marginL, doc.y + 7, 8, 'F5', 'left');
  doc.drawText(meta.reportDate, doc.marginL + doc.contentW, doc.y + 7, 8, 'F1', 'right');
  doc.y += 14;
  doc.setFillRgb(0.06, 0.09, 0.15);
  doc.writeParagraph(data.study.title, { fontSize: 16, font: 'F2', lineHeight: 20, spaceAfter: 4 });
  if (data.study.description?.trim()) {
    doc.writeParagraph(data.study.description.trim(), {
      fontSize: 9.2,
      lineHeight: 13.5,
      color: [0.3, 0.34, 0.4],
      spaceAfter: 4,
    });
  }
  doc.writeParagraph(
    `${data.study.targetType === 'prototype' ? 'Prototype Interaktif' : 'Website Live'} | ${data.profiles.length} Responden | ${metrics.taskCount} Task | Verdict: ${digest.verdict.badge}`,
    { fontSize: 9.2, font: 'F3', color: [0.32, 0.36, 0.44], spaceAfter: 10 },
  );

  // Verdict box (auto-sized height so long summaries never overflow)
  const headlineLines = wrapText(digest.verdict.headline, doc.contentW - 20, 10.5, 'F2');
  const summaryLines = wrapText(digest.verdict.summary, doc.contentW - 20, 8.8, 'F1');
  const boxH = Math.max(54, 18 + headlineLines.length * 14 + summaryLines.length * 12.5 + 10);
  doc.ensureSpace(boxH + 10);
  const vBoxY = doc.y;
  doc.setFillRgb(0.95, 0.97, 1.0);
  doc.setStrokeRgb(0.0, 0.41, 1.0);
  doc.setLineWidth(1.2);
  doc.drawRect(doc.marginL, vBoxY, doc.contentW, boxH, 'B');
  doc.y = vBoxY + 9;
  doc.writeParagraph(digest.verdict.headline, {
    fontSize: 10.5,
    font: 'F2',
    lineHeight: 14,
    indent: 10,
    spaceAfter: 3,
    color: [0.06, 0.09, 0.15],
  });
  doc.writeParagraph(digest.verdict.summary, {
    fontSize: 8.8,
    lineHeight: 12.5,
    indent: 10,
    spaceAfter: 4,
    color: [0.22, 0.27, 0.34],
  });
  doc.y = Math.max(doc.y, vBoxY + boxH + 8);

  // 4-metric KPI table
  doc.drawTable({
    headers: ['Learnability (95% CI)', 'Efficiency', 'Error Rate', 'Satisfaction (SUS)'],
    rows: [
      [
        `${fmtDec(metrics.learnabilityPct, 1)}%\n(95% CI: ${fmtDec(digest.completionCI.lowPct, 0)}-${fmtDec(digest.completionCI.highPct, 0)}%)`,
        `${fmtDec(metrics.efficiencyAvgSec, 1)} dtk\n(${avgGeoSec !== null ? `Geo ~${fmtDec(avgGeoSec, 1)} dtk` : `${metrics.attemptedTaskCount} task`})`,
        `${fmtDec(metrics.errorRatePct, 1)}%\n(${metrics.totalWrongClicks} salah · ${metrics.totalRageClicks} rage)`,
        data.sus.avgSusScore !== null
          ? `${fmtDec(data.sus.avgSusScore, 1)}\n(${susAdv.cgs ? `CGS ${susAdv.cgs.grade} · ~P${susAdv.cgs.approxPercentile}` : '-'})`
          : '-',
      ],
    ],
    colWidths: [120.82, 120.82, 120.82, 120.82],
    colAligns: ['center', 'center', 'center', 'center'],
    fontSize: 8.5,
  });

  if (digest.topFindings.length > 0) {
    doc.ensureSpace(50);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('TEMUAN UTAMA (60-SECOND BRIEF)', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 16;
    for (const f of digest.topFindings) {
      doc.writeBullet(f, 8, 9.2);
    }
    doc.y += 6;
  }

  if (taskChartData.length > 0) {
    doc.drawTaskSuccessChart(taskChartData, 'Grafik Keberhasilan per Task', { semantic: true });
    doc.drawTaskDurationChart(taskChartData, 'Grafik Waktu Penyelesaian & Skor SEQ per Task', {
      semantic: true,
    });
  }

  if (digest.actionMatrix.length > 0) {
    doc.ensureSpace(80);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('MATRIKS PRIORITAS PERBAIKAN & REKOMENDASI AKSI', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 16;
    doc.drawTable({
      headers: ['Prioritas', 'Temuan & Rekomendasi', 'Task', 'Area / PIC'],
      rows: digest.actionMatrix.map((a) => [
        a.severityLabel,
        `${a.title}\n${a.detail}`,
        a.taskRef,
        a.suggestedOwner,
      ]),
      colWidths: [78, 250.28, 56, 99],
      colAligns: ['center', 'left', 'center', 'center'],
      fontSize: 8,
    });
  }

  if (sections.sus && data.sus.avgSusScore !== null) {
    doc.ensureSpace(90);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('KEPUASAN PENGGUNA (SUS), SUB-SKALA & DIAGNOSTIK', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 16;
    doc.drawSusRuler(data.sus.avgSusScore, 'Skala Interpretasi SUS (Bangor et al.)');
    doc.drawTable({
      headers: ['Indikator SUS', 'Hasil', 'Benchmark / Interpretasi'],
      rows: [
        [
          'Skor SUS & 95% CI',
          `${fmtDec(data.sus.avgSusScore, 1)} (${data.sus.interpretation?.grade ?? '-'})`,
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `${data.sus.interpretation?.acceptability ?? '-'} | 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} - ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : (data.sus.interpretation?.acceptability ?? '-'),
        ],
        [
          'Sauro-Lewis CGS & Benchmark (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~P${susAdv.cgs.approxPercentile})` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin vs rata-rata global 68`
            : '-',
        ],
        [
          'Sub-Skala Usability / Learnability',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `${fmtDec(susAdv.usabilitySubscale, 1)} / ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          'Lewis & Sauro (2009): 8 butir Usability vs Q4 & Q10 Learnability',
        ],
        [
          "Reliabilitas (Cronbach's Alpha)",
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation}. ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWidths: [148, 102, 233.28],
      colAligns: ['left', 'center', 'left'],
      fontSize: 7.8,
    });
    if (sections.susDiagnostics && susConverted.length > 0) {
      const diag = computeSusItemDiagnostics(susConverted);
      doc.drawSusDiagnosticsChart(diag, 'Diagnostik Kontribusi per Butir SUS (Q1-Q10)', {
        semantic: true,
      });
    }
  }

  if (digest.quotes.length > 0) {
    doc.ensureSpace(70);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('KUTIPAN RESPONDEN TERPILIH', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 16;
    for (const q of digest.quotes) {
      doc.writeBullet(
        `"${q.text}" - ${q.participantCode} (${q.taskLabel}${q.seqScore !== null ? `, SEQ ${q.seqScore}/7` : ''})`,
        8,
        8.8,
      );
    }
    doc.y += 6;
  }

  if (heatmapAssets.length > 0) {
    doc.ensureSpace(180);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('BUKTI VISUAL HEATMAP & POLA KLIK', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 18;
    for (const hm of heatmapAssets) {
      const imKey = doc.registerImage(hm.asset);
      const ratio = Math.min(doc.contentW / Math.max(1, hm.asset.width), 240 / Math.max(1, hm.asset.height));
      const dw = hm.asset.width * ratio;
      const dh = hm.asset.height * ratio;
      doc.ensureSpace(dh + 28);
      doc.drawRegisteredImage(imKey, doc.marginL + (doc.contentW - dw) / 2, doc.y, dw, dh);
      doc.y += dh + 6;
      doc.setFillRgb(0.25, 0.25, 0.28);
      doc.drawText(
        `Task ${hm.visual.orderIndex}: ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
        doc.marginL + doc.contentW / 2,
        doc.y + 6,
        8.2,
        'F2',
        'center',
      );
      doc.y += 18;
    }
  }

  doc.addPageNumbers(false, undefined, UTEST_ATTRIBUTION.pdfFooterText);
  const bytes = doc.buildBytes();
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
}

export async function generateSummaryReportPdf(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  const { data, analytics, meta, sections, visuals = [] } = input;
  const [logo, heatmapAssets] = await Promise.all([
    prepareLogoAsset(meta.logoDataUrl),
    meta.includeHeatmapThumbnails !== false && visuals.length > 0
      ? prepareHeatmapPdfAssets(visuals)
      : Promise.resolve([]),
  ]);

  const doc = new PdfDocBuilder(logo, 'standard');
  const metrics = getDerivedMetrics(data, analytics);
  const scenarios = getDerivedScenarios(data, meta);
  const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
  const digest = buildExecutiveDigest({
    studyTitle: data.study.title,
    participantCount: data.profiles.length,
    metrics,
    tasks: data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: data.sus.avgSusScore,
    issues: data.issues ?? [],
  });
  const taskChartData = buildTaskChartDataForPdf(data, digest);

  const sectionTitle = (label: string) => {
    doc.ensureSpace(44);
    doc.y += 4;
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText(label.toUpperCase(), doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.setStrokeRgb(0.84, 0.85, 0.88);
    doc.setLineWidth(0.5);
    doc.drawLine(doc.marginL, doc.y + 14, doc.marginL + doc.contentW, doc.y + 14);
    doc.y += 20;
  };

  // Header
  doc.setFillRgb(0.09, 0.09, 0.11);
  doc.drawRect(doc.marginL, doc.y, doc.contentW, 3, 'f');
  doc.y += 12;
  doc.setFillRgb(0.35, 0.37, 0.42);
  doc.drawText(
    `LAPORAN EVALUASI USABILITY: UTEST (${data.study.targetType === 'prototype' ? 'PROTOTYPE FIGMA' : 'WEBSITE LIVE'})`,
    doc.marginL,
    doc.y + 7,
    7.8,
    'F5',
    'left',
  );
  doc.drawText(`Dicetak: ${meta.reportDate}`, doc.marginL + doc.contentW, doc.y + 7, 7.8, 'F1', 'right');
  doc.y += 13;
  doc.setFillRgb(0.06, 0.06, 0.08);
  doc.writeParagraph(data.study.title, { fontSize: 15.5, font: 'F2', lineHeight: 19, spaceAfter: 3 });
  if (data.study.targetType !== 'prototype' && data.study.baseUrl) {
    doc.writeParagraph(data.study.baseUrl, { fontSize: 8.5, color: [0.38, 0.4, 0.46], spaceAfter: 6 });
  }

  // 4 KPI Cards Table
  doc.drawTable({
    headers: ['Learnability', 'Efficiency', 'Error Rate', 'Satisfaction (SUS)'],
    rows: [
      [
        `${fmtDec(metrics.learnabilityPct, 1)}%`,
        `${fmtDec(metrics.efficiencyAvgSec, 2)} dtk`,
        `${fmtDec(metrics.errorRatePct, 1)}%`,
        data.sus.avgSusScore !== null
          ? `${fmtDec(data.sus.avgSusScore, 1)}${data.sus.interpretation ? ` (${data.sus.interpretation.grade})` : ''}`
          : '-',
      ],
    ],
    colWidths: [120.82, 120.82, 120.82, 120.82],
    colAligns: ['center', 'center', 'center', 'center'],
    fontSize: 9.2,
    tintedColIndex: 3,
    tintFn: (text) => getCombinedSusTint(text.split(' ')[0], false),
  });

  if (sections.narrative && data.narrativeSummary) {
    sectionTitle('Ringkasan Narasi');
    doc.writeParagraph(data.narrativeSummary, { fontSize: 9.6, lineHeight: 14.8, align: 'justify', spaceAfter: 8 });
  }

  if (sections.scenarios && scenarios.length > 0) {
    sectionTitle('Skenario Task');
    doc.drawTable({
      headers: ['Task', 'Konteks & Instruksi', 'Tujuan Pengujian'],
      rows: scenarios.map((sc) => [
        `Task ${sc.orderIndex}: ${sc.title}`,
        [sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '', sc.instruction?.trim() || '-']
          .filter(Boolean)
          .join('\n'),
        sc.objectiveText,
      ]),
      colWidths: [125, 210, 148.28],
      colAligns: ['left', 'left', 'left'],
      fontSize: 8,
    });
  }

  if (sections.funnel !== false && analytics && analytics.funnel.length > 0) {
    sectionTitle('Funnel Keberhasilan per Task');
    if (taskChartData.length > 0) {
      doc.drawTaskSuccessChart(taskChartData, 'Funnel Keberhasilan per Task', { semantic: true });
    }
    doc.drawTable({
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
      colWidths: [176.28, 78, 86, 78, 65],
      colAligns: ['left', 'center', 'center', 'center', 'center'],
      fontSize: 7.8,
    });
  }

  if (sections.quantitative && data.tasks.length > 0) {
    sectionTitle('Hasil Kuantitatif per Task');
    for (const t of data.tasks) {
      doc.ensureSpace(46);
      doc.setFillRgb(0.1, 0.1, 0.12);
      doc.drawText(`Task ${t.orderIndex}: ${t.title}`, doc.marginL, doc.y + 9, 9.2, 'F2', 'left');
      doc.y += 14;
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
      doc.drawTable({
        headers: ['Responden', 'Waktu (s)', 'Klik', 'Salah', 'Nyasar', 'Rage/Dead', 'Petunjuk', 'Status', 'Success'],
        rows,
        colWidths: [64, 48, 34, 34, 38, 52, 74, 80, 59.28],
        colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
        fontSize: 7.3,
        boldLastRow: t.quantitative.length > 0,
      });
    }
  }

  if (sections.qualitative && data.tasks.length > 0) {
    sectionTitle('Temuan Kualitatif, Task Issue & Catatan Peneliti');
    for (const t of data.tasks) {
      doc.ensureSpace(46);
      doc.setFillRgb(0.1, 0.1, 0.12);
      doc.drawText(`Task ${t.orderIndex}: ${t.title}`, doc.marginL, doc.y + 9, 9.2, 'F2', 'left');
      doc.y += 14;
      const rows =
        t.qualitative.length > 0
          ? t.qualitative.map((q) => [
              q.participantCode,
              formatMissionStatusLabel(q.status),
              HINT_LABEL[q.hintSource] ?? q.hintSource,
              q.seqScore !== null ? `${q.seqScore}/7` : '-',
              [q.feedbackTags?.length ? `[${q.feedbackTags.join(', ')}]` : '', q.feedbackText || '']
                .filter(Boolean)
                .join('\n') || '-',
              [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n') || '-',
              q.researcherNote || '-',
            ])
          : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
      doc.drawTable({
        headers: ['Resp.', 'Status', 'Petunjuk', 'SEQ', 'Feedback Responden', 'Task Issue', 'Catatan Peneliti'],
        rows,
        colWidths: [34, 58, 56, 30, 112, 100, 93.28],
        colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
        fontSize: 7.1,
      });
    }
  }

  if (sections.issues && (data.issues?.length ?? 0) > 0) {
    sectionTitle('Sintesis Isu UX (Skala Severity Nielsen 0-4)');
    doc.drawTable({
      headers: ['Severity', 'Judul Isu & Deskripsi', 'Task / Tag', 'Bukti Timestamp Replay'],
      rows: data.issues!.map((iss) => {
        const metaSev = getNielsenSeverityMeta(iss.severity);
        return [
          `${metaSev.code} · ${metaSev.shortLabel}`,
          [iss.title, iss.description?.trim() || ''].filter(Boolean).join('\n'),
          [iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum', iss.tag || '']
            .filter(Boolean)
            .join('\n'),
          iss.evidence.length > 0
            ? iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)}): ${e.note}`).join('\n')
            : '-',
        ];
      }),
      colWidths: [72, 178, 68, 165.28],
      colAligns: ['left', 'left', 'left', 'left'],
      fontSize: 7.6,
    });
  }

  if (sections.sus) {
    sectionTitle('System Usability Scale (SUS)');
    doc.writeParagraph(
      `Rata-rata Skor SUS: ${data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '-'}${
        data.sus.interpretation
          ? ` (${data.sus.interpretation.acceptability}, Grade ${data.sus.interpretation.grade}: ${data.sus.interpretation.adjective})`
          : ''
      }`,
      { fontSize: 9.5, font: 'F2', spaceAfter: 6 },
    );
    doc.drawSusRuler(data.sus.avgSusScore, 'Skala Interpretasi Skor SUS (Bangor et al.)');
    doc.drawTable({
      headers: ['Skor', 'Keterangan Skala Likert'],
      rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label]),
      colWidths: [64, 419.28],
      colAligns: ['center', 'left'],
      fontSize: 8,
    });
    doc.drawTable({
      headers: ['Grade', 'Rentang Skor SUS (Bangor et al.)'],
      rows: SUS_GRADE_RANGES.map((g) => [g.grade, g.rangeLabel]),
      colWidths: [64, 419.28],
      colAligns: ['center', 'left'],
      fontSize: 8,
    });
    doc.drawTable({
      headers: ['Kode', 'Daftar 10 Pernyataan SUS (Ganjil: x - 1, Genap: 5 - x, Total x 2,5)'],
      rows: SUS_QUESTIONS_ID.map((q) => [q.code, q.polarity === 'negative' ? `${q.text} (R)` : q.text]),
      colWidths: [48, 435.28],
      colAligns: ['center', 'left'],
      fontSize: 7.9,
    });

    if (data.sus.rawTable.length > 0) {
      const avgRaw = Array.from({ length: 10 }, (_, idx) =>
        fmtDec(data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0) / data.sus.rawTable.length, 1),
      );
      doc.drawTable({
        headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
        rows: [
          ...data.sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]),
          ['Rata-rata', ...avgRaw],
        ],
        colWidths: [83.28, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40],
        colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
        fontSize: 7.8,
        boldLastRow: true,
        caption: 'Tabel Skor Mentah SUS (Q1-Q10)',
      });
    }

    if (data.sus.calculationTable.length > 0) {
      const calcRows = data.sus.calculationTable.map((c) => [
        c.participantCode,
        ...c.convertedScores.map(String),
        String(c.rawSum),
        fmtDec(c.totalScore, 1),
        c.grade,
        c.acceptability,
      ]);
      if (data.sus.avgSusScore !== null) {
        calcRows.push([
          'Rata-rata',
          '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
          fmtDec(data.sus.avgSusScore / 2.5, 1),
          fmtDec(data.sus.avgSusScore, 1),
          data.sus.interpretation?.grade ?? '-',
          data.sus.interpretation?.acceptability ?? '-',
        ]);
      }
      doc.drawTable({
        headers: ['Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
        rows: calcRows,
        colWidths: [40, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 30, 36, 26, 91.28],
        colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'left'],
        fontSize: 7.1,
        boldLastRow: data.sus.avgSusScore !== null,
        tintedColIndex: 12,
        tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === data.sus.calculationTable.length),
        caption: 'Tabel Perhitungan SUS',
      });
    }

    if (sections.susDiagnostics && susConverted.length > 0) {
      const diag = computeSusItemDiagnostics(susConverted);
      doc.drawSusDiagnosticsChart(diag, 'Diagnostik per Butir SUS (Q1-Q10)', { semantic: true });
      doc.drawTable({
        headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
        rows: diag.map((d) => [
          d.code,
          d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
          d.text,
          fmtDec(d.avgConverted, 2),
          d.isWeakest ? 'Prioritas' : '-',
        ]),
        colWidths: [40, 62, 241.28, 72, 68],
        colAligns: ['center', 'center', 'left', 'center', 'center'],
        fontSize: 7.5,
      });
    }
  }

  if (sections.customSurvey && data.customSurvey && data.customSurvey.length > 0) {
    sectionTitle('Ringkasan Pertanyaan Tambahan');
    doc.drawTable({
      headers: ['No', 'Pertanyaan', 'Tipe', 'Ringkasan Jawaban'],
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
      colWidths: [30, 175, 76, 202.28],
      colAligns: ['center', 'left', 'center', 'left'],
      fontSize: 7.8,
    });
  }

  if (sections.profiles && data.profiles.length > 0) {
    sectionTitle('Profil Responden');
    const pFields = data.study.profileFields;
    const baseCols = [50, 96, 56];
    const dynW = pFields.length > 0 ? Math.max(40, (doc.contentW - 202) / pFields.length) : 0;
    doc.drawTable({
      headers: ['Resp.', 'Nama', 'Perangkat', ...pFields.map((f) => f.label)],
      rows: data.profiles.map((p) => [
        p.participantCode,
        p.participantName,
        p.viewportBucket,
        ...pFields.map((f) => p.profile[f.id] ?? '-'),
      ]),
      colWidths: pFields.length > 0 ? [...baseCols, ...pFields.map(() => dynW)] : [72, 230, 181.28],
      colAligns: ['left', 'left', 'center', ...pFields.map(() => 'left' as const)],
      fontSize: 7.7,
    });
  }

  if (sections.crossTabs !== false && data.crossTabs && data.crossTabs.length > 0) {
    sectionTitle('Perbandingan Segmen (Cross-Tab)');
    for (const grp of data.crossTabs) {
      doc.drawTable({
        headers: [grp.dimensionLabel, 'Resp.', 'Learnability', 'Efficiency', 'Error Rate', 'SUS', 'Grade', 'Kategori'],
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
        colWidths: [96, 40, 66, 66, 62, 42, 34, 77.28],
        colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
        fontSize: 7.7,
        boldLastRow: true,
        tintedColIndex: 5,
        tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === grp.rows.length - 1),
      });
    }
  }

  if (heatmapAssets.length > 0) {
    sectionTitle('Bukti Visual Heatmap & Pola Klik');
    for (const hm of heatmapAssets) {
      const imKey = doc.registerImage(hm.asset);
      const ratio = Math.min(doc.contentW / Math.max(1, hm.asset.width), 240 / Math.max(1, hm.asset.height));
      const dw = hm.asset.width * ratio;
      const dh = hm.asset.height * ratio;
      doc.ensureSpace(dh + 28);
      doc.drawRegisteredImage(imKey, doc.marginL + (doc.contentW - dw) / 2, doc.y, dw, dh);
      doc.y += dh + 6;
      doc.setFillRgb(0.25, 0.25, 0.28);
      doc.drawText(
        `Task ${hm.visual.orderIndex}: ${hm.visual.surfaceLabel} (${hm.visual.totalClicks} klik, ${hm.visual.issueClicks} bermasalah)`,
        doc.marginL + doc.contentW / 2,
        doc.y + 6,
        8.2,
        'F2',
        'center',
      );
      doc.y += 18;
    }
  }

  doc.addPageNumbers(false, undefined, UTEST_ATTRIBUTION.pdfFooterText);
  const bytes = doc.buildBytes();
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
}

export async function generateExecutiveOrSummaryPdf(input: {
  format: 'executive' | 'summary';
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  if (input.format === 'summary') {
    return generateSummaryReportPdf(input);
  }
  return generateExecutiveReportPdf(input);
}

export async function generateStudyReportPdf(input: {
  format: ReportFormatMode;
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
  visuals?: ReportTaskVisual[];
}): Promise<Blob> {
  if (input.format === 'academic') {
    return generateAcademicReportPdf(input);
  }
  if (input.format === 'summary') {
    return generateSummaryReportPdf(input);
  }
  return generateExecutiveReportPdf(input);
}

export function triggerPdfDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ==========================================================
// COMBINED MULTI-STUDY ACADEMIC PDF GENERATOR
// Reuses PdfDocBuilder, drawSusRuler, and drawDotLeaderList
// ==========================================================

function getCombinedSusTint(text: string, isSummaryRow: boolean): [number, number, number] | null {
  if (isSummaryRow) return [0.95, 0.95, 0.96];
  const num = Number(text.replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  if (num > 70) return [0.92, 0.97, 0.94];
  if (num >= 50) return [0.99, 0.96, 0.89];
  return [0.99, 0.93, 0.93];
}

function drawCombinedMetricsBreakdown(
  doc: PdfDocBuilder,
  metrics: UsabilityMetricsSummary,
  toc: TocEntry[],
): void {
  doc.ensureSpace(92);
  toc.push({ label: 'a. Learnability', level: 3, page: doc.pageNumber });
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText('a. Learnability', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
  doc.y += 16;
  doc.writeParagraph(
    'Pengukuran learnability menilai seberapa mudah pengguna mempelajari dan menyelesaikan tugas. Indikator yang digunakan adalah tingkat keberhasilan penyelesaian tugas (task success rate).',
    { fontSize: 9.8, lineHeight: 14.8, indent: 22, spaceAfter: 4 },
  );
  doc.writeParagraph(
    `Langkah 1 - Total peluang keberhasilan: ${metrics.totalOpportunities} percobaan task (${metrics.taskCount} kelompok task).`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 2 },
  );
  doc.writeParagraph('Langkah 2 - Jumlah task yang berhasil:', {
    fontSize: 9.5,
    font: 'F2',
    indent: 22,
    spaceAfter: 2,
  });
  for (const tm of metrics.perTask) {
    doc.writeBullet(
      `Task ${tm.orderIndex} (${tm.title}): berhasil ${tm.successCount} dari ${tm.totalAttempts} percobaan (${fmtDec(tm.successRatePct, 1)}%).`,
      28,
      9.2,
    );
  }
  doc.writeParagraph(
    `Langkah 3 - Success Rate (Learnability): ${metrics.totalSuccesses} : ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.learnabilityPct, 2)}% (tanpa petunjuk: ${fmtDec(metrics.unassistedLearnabilityPct, 2)}%).`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 9 },
  );

  doc.ensureSpace(86);
  toc.push({ label: 'b. Efficiency', level: 3, page: doc.pageNumber });
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText('b. Efficiency', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
  doc.y += 16;
  doc.writeParagraph(
    'Efficiency mengukur seberapa cepat pengguna menyelesaikan task berdasarkan rata-rata waktu penyelesaian per tugas.',
    { fontSize: 9.8, lineHeight: 14.8, indent: 22, spaceAfter: 4 },
  );
  doc.writeParagraph(
    `Langkah 1 - Total percobaan task: ${metrics.totalOpportunities} percobaan.`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 2 },
  );
  doc.writeParagraph('Langkah 2 - Rata-rata waktu per task:', {
    fontSize: 9.5,
    font: 'F2',
    indent: 22,
    spaceAfter: 2,
  });
  for (const tm of metrics.perTask) {
    doc.writeBullet(`Task ${tm.orderIndex} (${tm.title}): ${fmtDec(tm.avgDurationSec, 2)} detik`, 28, 9.2);
  }
  doc.writeParagraph(
    `Langkah 3 - Efficiency (Time): ${fmtDec(metrics.efficiencySumOfTaskAvgsSec, 2)} : ${Math.max(1, metrics.attemptedTaskCount)} = ${fmtDec(metrics.efficiencyAvgSec, 2)} detik.`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 9 },
  );

  doc.ensureSpace(92);
  toc.push({ label: 'c. Error', level: 3, page: doc.pageNumber });
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText('c. Error', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
  doc.y += 16;
  doc.writeParagraph(
    'Metrik error mengukur persentase percobaan yang mengalami kegagalan (give up/drop-off) atau friksi interaksi (salah klik > 0, nyasar URL > 0, rage click > 0, atau dead click >= 2).',
    { fontSize: 9.8, lineHeight: 14.8, indent: 22, spaceAfter: 4 },
  );
  doc.writeParagraph(
    `Langkah 1 - Total peluang task: ${metrics.totalOpportunities} percobaan.`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 2 },
  );
  doc.writeParagraph('Langkah 2 - Jumlah percobaan dengan error per task:', {
    fontSize: 9.5,
    font: 'F2',
    indent: 22,
    spaceAfter: 2,
  });
  for (const tm of metrics.perTask) {
    doc.writeBullet(
      `Task ${tm.orderIndex} (${tm.title}): ${tm.errorAttemptCount} percobaan (gagal: ${tm.failureCount}, salah klik: ${tm.wrongClickTotal}, nyasar: ${tm.offPathTotal}, rage: ${tm.rageClickTotal}, dead: ${tm.deadClickTotal}).`,
      28,
      9.2,
    );
  }
  doc.writeParagraph(
    `Langkah 3 - Error Rate: ${metrics.totalErrorAttempts} : ${metrics.totalOpportunities} x 100% = ${fmtDec(metrics.errorRatePct, 2)}%.`,
    { fontSize: 9.5, font: 'F2', indent: 22, spaceAfter: 10 },
  );
}

function drawCombinedSusCommonIntro(
  doc: PdfDocBuilder,
  nextTableCaption: (label: string) => string,
  tables: TableEntry[],
): void {
  const likertCaption = nextTableCaption('Skala Likert');
  doc.drawTable({
    headers: ['No', 'Skala', 'Skor'],
    rows: SUS_LIKERT_SCALE.map((l) => [String(l.score), l.label, String(l.score)]),
    colWidths: [60, 323.28, 100],
    colAligns: ['center', 'left', 'center'],
    fontSize: 8.5,
    caption: likertCaption,
    onCaptionPage: (p) => tables.push({ caption: likertCaption, page: p }),
  });

  const qCaption = nextTableCaption('Daftar Pertanyaan Kuesioner SUS');
  doc.drawTable({
    headers: ['No', 'Pertanyaan (Question)'],
    rows: SUS_QUESTIONS_ID.map((q) => [
      q.code,
      q.polarity === 'negative' ? `${q.text} (R)` : q.text,
    ]),
    colWidths: [48, 435.28],
    colAligns: ['center', 'left'],
    fontSize: 8.5,
    caption: qCaption,
    onCaptionPage: (p) => tables.push({ caption: qCaption, page: p }),
  });

  doc.writeParagraph('Keterangan: (R) = Pernyataan negatif. Langkah perhitungan skor SUS:', {
    fontSize: 9.5,
    font: 'F3',
    spaceAfter: 4,
  });
  doc.writeBullet('1. Mengonversi skor: pernyataan positif (Q1, Q3, Q5, Q7, Q9) dihitung x - 1; pernyataan negatif (Q2, Q4, Q6, Q8, Q10) dihitung 5 - x.', 12, 9.5);
  doc.writeBullet('2. Menghitung total skor setiap responden dengan menjumlahkan seluruh nilai konversi C1 s.d. C10 (rentang 0 - 40).', 12, 9.5);
  doc.writeBullet('3. Mengonversi ke skala SUS dengan mengalikan total skor responden terhadap 2,5 (rentang 0 - 100).', 12, 9.5);
  doc.y += 4;
}

function renderCombinedDocument(
  merged: MergedReportOutput,
  meta: AcademicReportMeta,
  sections: AcademicPdfSections,
  logo: PdfImageAsset | null,
  prevSnapshot: LayoutSnapshot | null,
): { doc: PdfDocBuilder; snapshot: LayoutSnapshot } {
  const doc = new PdfDocBuilder(logo, meta.marginPreset ?? 'standard');
  const cx = doc.marginL + doc.contentW / 2;
  const toc: TocEntry[] = [];
  const tables: TableEntry[] = [];
  const figures: TableEntry[] = [];
  let tableCounter = 0;
  let figureCounter = 0;
  let secCode = 65; // 'A'
  const nextLetter = () => String.fromCharCode(secCode++);

  const nextTableCaption = (label: string) => {
    tableCounter += 1;
    return `Tabel ${tableCounter}. ${label}`;
  };
  const nextFigureCaption = (label: string) => {
    figureCounter += 1;
    return `Gambar ${figureCounter}. ${label}`;
  };

  const opts = merged.options;
  const presetLabel =
    opts.preset === 'merged_all'
      ? 'Preset: Gabung Semua'
      : opts.preset === 'separated_by_study'
        ? 'Preset: Pisah per Studi'
        : 'Preset: Kustom';
  const aliasSummary = merged.sources.map((s) => `${s.alias}: ${s.title}`).join('  |  ');

  // ==========================================================
  // PAGE 1: COVER
  // ==========================================================
  doc.y = Math.max(doc.marginT + 20, 82);
  const titleLines = wrapText(
    meta.reportTitle ||
      `Evaluasi UI/UX Gabungan (${merged.sources.length} Studi)\ndengan Usability Testing dan System Usability Scale (SUS)`,
    doc.contentW - 12,
    13.5,
    'F2',
  );
  doc.setFillRgb(0.05, 0.05, 0.06);
  for (const tl of titleLines) {
    doc.drawText(tl, cx, doc.y + 12, 13.5, 'F2', 'center');
    doc.y += 20;
  }
  doc.y += 10;
  doc.setFillRgb(0.28, 0.28, 0.31);
  doc.drawText(`Laporan Gabungan Multi-Studi (${presetLabel})`, cx, doc.y + 10, 10.2, 'F3', 'center');
  doc.y += 15;
  for (const al of wrapText(aliasSummary, doc.contentW - 12, 8.6, 'F1')) {
    doc.drawText(al, cx, doc.y + 8.6, 8.6, 'F1', 'center');
    doc.y += 12.5;
  }

  doc.y = Math.max(doc.y + 24, 195);
  if (logo) {
    const scale = Math.min(140 / logo.width, 140 / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    doc.drawImage(cx - lw / 2, doc.y, lw, lh);
    doc.y += lh + 42;
  } else {
    doc.y = Math.max(doc.y + 28, 260);
  }

  const authors = parseAcademicAuthors(meta.authorsText);
  if (meta.groupName.trim() || authors.length > 0) {
    doc.setFillRgb(0.06, 0.06, 0.07);
    doc.drawText('Disusun oleh:', cx, doc.y + 11, 11, 'F1', 'center');
    doc.y += 19;
    if (meta.groupName.trim()) {
      doc.drawText(meta.groupName.trim(), cx, doc.y + 11, 11.5, 'F2', 'center');
      doc.y += 28;
    }
    if (authors.length > 0) {
      const blockW = Math.min(300, doc.contentW - 20);
      const xStart = cx - blockW / 2;
      for (const a of authors) {
        doc.drawText(a.name, xStart, doc.y + 10.5, 11, 'F2', 'left');
        if (a.id) {
          doc.drawText(`(${a.id})`, xStart + blockW, doc.y + 10.5, 11, 'F2', 'right');
        }
        doc.y += 20;
      }
      doc.y += 20;
    }
  }

  if (meta.supervisorName.trim()) {
    doc.y = Math.max(doc.y + 16, 540);
    doc.setFillRgb(0.06, 0.06, 0.07);
    doc.drawText(meta.supervisorLabel.trim() || 'Dosen Pengampu:', cx, doc.y + 10, 10.5, 'F1', 'center');
    doc.y += 18;
    doc.drawText(meta.supervisorName.trim(), cx, doc.y + 11, 11, 'F2', 'center');
  }

  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  doc.y = Math.min(PAGE_H - doc.marginB - Math.max(3, instLines.length + 1) * 17, 700);
  doc.setFillRgb(0.05, 0.05, 0.06);
  if (instLines.length > 0) {
    for (const il of instLines) {
      doc.drawText(il.toUpperCase(), cx, doc.y + 11, 11, 'F2', 'center');
      doc.y += 17;
    }
    if (meta.reportDate.trim()) {
      doc.drawText(meta.reportDate.trim(), cx, doc.y + 10, 9.5, 'F1', 'center');
    }
  } else {
    doc.drawText(`LAPORAN GABUNGAN (${merged.sources.length} STUDI)`, cx, doc.y + 11, 11, 'F2', 'center');
    doc.y += 17;
    doc.drawText(meta.reportDate, cx, doc.y + 10, 10, 'F1', 'center');
  }

  // ==========================================================
  // DAFTAR ISI, DAFTAR TABEL, DAFTAR GAMBAR (Roman i, ii, iii...)
  // ==========================================================
  const prevBodyStart = prevSnapshot?.bodyStartPage;
  const includeLofPage = prevSnapshot === null || prevSnapshot.figures.length > 0;
  doc.addPage();
  const tocStartPage = doc.pageNumber;
  drawDotLeaderList(
    doc,
    'DAFTAR ISI',
    (prevSnapshot?.toc?.length ?? 0) > 0
      ? prevSnapshot!.toc
      : [
          { label: 'DAFTAR ISI', level: 0, page: 2, bold: true },
          { label: 'DAFTAR TABEL', level: 0, page: 3, bold: true },
          ...(includeLofPage ? [{ label: 'DAFTAR GAMBAR', level: 0 as const, page: 4, bold: true }] : []),
        ],
    prevBodyStart,
  );
  const tocPages = doc.pageNumber - tocStartPage + 1;
  toc.push({ label: 'DAFTAR ISI', level: 0, page: tocStartPage, bold: true });

  doc.addPage();
  const lotStartPage = doc.pageNumber;
  drawDotLeaderList(
    doc,
    'DAFTAR TABEL',
    (prevSnapshot?.tables ?? []).map((t) => ({ label: t.caption, page: t.page, bold: true })),
    prevBodyStart,
  );
  const lotPages = doc.pageNumber - lotStartPage + 1;
  toc.push({ label: 'DAFTAR TABEL', level: 0, page: lotStartPage, bold: true });

  let lofPages = 0;
  if (includeLofPage) {
    doc.addPage();
    const lofStartPage = doc.pageNumber;
    drawDotLeaderList(
      doc,
      'DAFTAR GAMBAR',
      (prevSnapshot?.figures ?? []).map((f) => ({ label: f.caption, page: f.page, bold: true })),
      prevBodyStart,
    );
    lofPages = doc.pageNumber - lofStartPage + 1;
    toc.push({ label: 'DAFTAR GAMBAR', level: 0, page: lofStartPage, bold: true });
  }

  // ==========================================================
  // LATAR BELAKANG & PENDAHULUAN (Arabic 1, 2, 3...)
  // ==========================================================
  doc.addPage();
  const bodyStartPage = doc.pageNumber;
  if (sections.narrative) {
    toc.push({ label: 'LATAR BELAKANG', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('LATAR BELAKANG', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.backgroundText.trim() || merged.defaults.background, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });

    doc.y += 10;
    doc.ensureSpace(44);
    toc.push({ label: 'PENDAHULUAN', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('PENDAHULUAN', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.introductionText.trim() || merged.defaults.introduction, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });
    doc.addPage();
  }

  // ==========================================================
  // PEMBAHASAN + LEGENDA SUMBER STUDI
  // ==========================================================
  toc.push({ label: 'PEMBAHASAN', level: 0, page: doc.pageNumber, bold: true });
  doc.setFillRgb(0.05, 0.05, 0.06);
  doc.drawText('PEMBAHASAN', cx, doc.y + 11, 11.5, 'F2', 'center');
  doc.y += 22;

  const legendCaption = nextTableCaption('Daftar Studi yang Digabungkan');
  doc.drawTable({
    headers: ['Alias', 'Judul Studi', 'Tipe Target', 'Responden', 'Task', 'Rata-rata SUS'],
    rows: merged.sources.map((s) => [
      s.alias,
      s.title,
      s.targetType === 'prototype' ? 'Prototipe' : 'Web',
      s.participantRangeLabel,
      String(s.taskCount),
      s.avgSusScore !== null ? fmtDec(s.avgSusScore, 1) : '-',
    ]),
    colWidths: [38, 195.28, 64, 72, 46, 68],
    colAligns: ['center', 'left', 'center', 'center', 'center', 'center'],
    fontSize: 8.1,
    caption: legendCaption,
    onCaptionPage: (p) => tables.push({ caption: legendCaption, page: p }),
  });

  if (merged.warnings.length > 0) {
    doc.writeParagraph(`Catatan Penggabungan Data: ${merged.warnings.join(' ')}`, {
      fontSize: 8.8,
      font: 'F3',
      color: [0.42, 0.25, 0.04],
      spaceAfter: 8,
    });
  }

  // A. Task Scenario
  if (sections.scenarios && merged.scenariosMerged.length > 0) {
    doc.ensureSpace(96);
    const scHeading = `${nextLetter()}. Task Scenario`;
    toc.push({ label: scHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(scHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Task Scenario berfungsi sebagai panduan dan kerangka kerja inti pelaksanaan Usability Testing pada seluruh studi yang digabungkan. Tabel berikut merangkum konteks, instruksi, dan tujuan pengujian tiap tugas.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );

    if (opts.scenarios === 'merged') {
      const cap = nextTableCaption(
        opts.taskAlignment === 'parallel' ? 'Task Scenario (Gabungan Paralel)' : 'Task Scenario (Gabungan Berurutan)',
      );
      doc.drawTable({
        headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
        rows: merged.scenariosMerged.map((sc) => {
          const title = sc.note ? `${sc.title}\n${sc.note}` : sc.title;
          const desc = [
            sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
            sc.instruction?.trim() || '-',
          ]
            .filter(Boolean)
            .join('\n');
          const obj = meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText;
          return [sc.displayNo, title, desc, obj];
        }),
        colWidths: [54, 100, 182, 147.28],
        colAligns: ['left', 'left', 'left', 'left'],
        fontSize: 8.2,
        caption: cap,
        onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
      });
    } else {
      for (const slice of merged.perStudy) {
        if (slice.scenarios.length === 0) continue;
        const cap = nextTableCaption(`Task Scenario - ${slice.descriptor.alias} (${slice.descriptor.title})`);
        doc.drawTable({
          headers: ['No.', 'Judul Task', 'Deskripsi Detail Skenario', 'Tujuan Pengujian Utama'],
          rows: slice.scenarios.map((sc) => {
            const desc = [
              sc.contextText?.trim() ? `Konteks: ${sc.contextText.trim()}` : '',
              sc.instruction?.trim() || '-',
            ]
              .filter(Boolean)
              .join('\n');
            const obj = meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText;
            return [`Task ${sc.orderIndex}`, sc.title, desc, obj];
          }),
          colWidths: [48, 102, 186, 147.28],
          colAligns: ['left', 'left', 'left', 'left'],
          fontSize: 8.2,
          caption: cap,
          onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
        });
      }
    }
  }

  // B. Usability Testing
  if (sections.quantitative || sections.qualitative || sections.issues) {
    doc.ensureSpace(100);
    const utHeading = `${nextLetter()}. Usability Testing`;
    toc.push({ label: utHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(utHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Usability Testing digunakan untuk menilai kemudahan, kecepatan, dan tingkat kendala pengguna saat menyelesaikan serangkaian skenario tugas terukur pada studi-studi yang dievaluasi.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );
  }

  // B.1 Data Kuantitatif
  if (sections.quantitative) {
    doc.ensureSpace(100);
    toc.push({ label: '1. Data Kuantitatif', level: 2, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('1. Data Kuantitatif', doc.marginL + 12, doc.y + 10, 10.5, 'F2', 'left');
    doc.y += 16;

    if (opts.quantitative === 'merged') {
      for (const tg of merged.tasksMerged) {
        const caption = nextTableCaption(`Data Kuantitatif ${tg.displayLabel}`);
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
        doc.drawTable({
          headers: ['Studi', 'Resp.', 'Waktu (s)', 'Klik', 'Salah', 'Nyasar', 'Rage/Dead', 'Petunjuk', 'Status', 'Success'],
          rows,
          colWidths: [32, 46, 46, 30, 30, 36, 48, 76, 86, 53.28],
          colAligns: ['center', 'left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
          fontSize: 7.2,
          padX: 3,
          boldLastRow: tg.quantitative.length > 0,
          caption,
          onCaptionPage: (p) => tables.push({ caption, page: p }),
        });
      }
      drawCombinedMetricsBreakdown(doc, merged.combinedMetrics, toc);
    } else {
      for (let si = 0; si < merged.perStudy.length; si++) {
        const slice = merged.perStudy[si];
        doc.ensureSpace(92);
        doc.setFillRgb(0.08, 0.08, 0.1);
        doc.drawText(
          `Studi ${si + 1} (${slice.descriptor.alias}): ${slice.descriptor.title}`,
          doc.marginL + 16,
          doc.y + 9.5,
          9.8,
          'F4',
          'left',
        );
        doc.y += 15;
        for (const tg of slice.tasks) {
          const caption = nextTableCaption(`Data Kuantitatif Task ${tg.orderIndex} - ${slice.descriptor.alias}`);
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
          doc.drawTable({
            headers: ['Responden', 'Waktu (s)', 'Klik', 'Salah', 'Nyasar', 'Rage/Dead', 'Petunjuk', 'Status', 'Success Rate'],
            rows,
            colWidths: [64, 48, 34, 34, 38, 52, 74, 80, 59.28],
            colAligns: ['left', 'right', 'right', 'right', 'right', 'center', 'left', 'left', 'center'],
            fontSize: 7.3,
            boldLastRow: tg.quantitative.length > 0,
            caption,
            onCaptionPage: (p) => tables.push({ caption, page: p }),
          });
        }
        doc.writeParagraph(
          `Ringkasan ${slice.descriptor.alias}: Learnability ${fmtDec(slice.metrics.learnabilityPct, 2)}% | Efficiency ${fmtDec(slice.metrics.efficiencyAvgSec, 2)} detik | Error Rate ${fmtDec(slice.metrics.errorRatePct, 2)}%.`,
          { fontSize: 9.2, font: 'F2', indent: 16, spaceAfter: 10 },
        );
      }
    }
  }

  // B.2 Data Kualitatif
  if (sections.qualitative) {
    doc.ensureSpace(100);
    toc.push({ label: '2. Data Kualitatif', level: 2, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('2. Data Kualitatif', doc.marginL + 12, doc.y + 10, 10.5, 'F2', 'left');
    doc.y += 16;

    if (opts.qualitative === 'merged') {
      for (const tg of merged.tasksMerged) {
        const caption = nextTableCaption(`Data Kualitatif ${tg.displayLabel}`);
        const rows =
          tg.qualitative.length > 0
            ? tg.qualitative.map((q) => {
                const fb = [
                  q.feedbackTags && q.feedbackTags.length > 0 ? `[${q.feedbackTags.join(', ')}]` : '',
                  q.feedbackText || '',
                ]
                  .filter(Boolean)
                  .join('\n');
                const iss = [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n');
                return [
                  q.sourceStudyAlias,
                  q.participantCode,
                  formatMissionStatusLabel(q.status),
                  HINT_LABEL[q.hintSource] ?? q.hintSource,
                  q.seqScore !== null ? `${q.seqScore}/7` : '-',
                  fb || '-',
                  iss || '-',
                  q.researcherNote || '-',
                ];
              })
            : [['-', '-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
        doc.drawTable({
          headers: ['Studi', 'Resp.', 'Status', 'Petunjuk', 'SEQ', 'Feedback Responden', 'Task Issue', 'Catatan Peneliti'],
          rows,
          colWidths: [30, 38, 52, 54, 28, 100, 93, 88.28],
          colAligns: ['center', 'left', 'left', 'left', 'center', 'left', 'left', 'left'],
          fontSize: 6.9,
          padX: 3,
          caption,
          onCaptionPage: (p) => tables.push({ caption, page: p }),
        });
      }
    } else {
      for (let si = 0; si < merged.perStudy.length; si++) {
        const slice = merged.perStudy[si];
        doc.ensureSpace(92);
        doc.setFillRgb(0.08, 0.08, 0.1);
        doc.drawText(
          `Studi ${si + 1} (${slice.descriptor.alias}): ${slice.descriptor.title}`,
          doc.marginL + 16,
          doc.y + 9.5,
          9.8,
          'F4',
          'left',
        );
        doc.y += 15;
        for (const tg of slice.tasks) {
          const caption = nextTableCaption(`Data Kualitatif Task ${tg.orderIndex} - ${slice.descriptor.alias}`);
          const rows =
            tg.qualitative.length > 0
              ? tg.qualitative.map((q) => {
                  const fb = [
                    q.feedbackTags && q.feedbackTags.length > 0 ? `[${q.feedbackTags.join(', ')}]` : '',
                    q.feedbackText || '',
                  ]
                    .filter(Boolean)
                    .join('\n');
                  const iss = [q.autoFlags.join('; '), q.usabilityIssue || ''].filter(Boolean).join('\n');
                  return [
                    q.participantCode,
                    formatMissionStatusLabel(q.status),
                    HINT_LABEL[q.hintSource] ?? q.hintSource,
                    q.seqScore !== null ? `${q.seqScore}/7` : '-',
                    fb || '-',
                    iss || '-',
                    q.researcherNote || '-',
                  ];
                })
              : [['-', '-', '-', '-', 'Belum ada data kualitatif.', '-', '-']];
          doc.drawTable({
            headers: ['Resp.', 'Status', 'Petunjuk', 'SEQ', 'Feedback Responden', 'Task Issue', 'Catatan Peneliti'],
            rows,
            colWidths: [34, 58, 56, 30, 112, 100, 93.28],
            colAligns: ['left', 'left', 'left', 'center', 'left', 'left', 'left'],
            fontSize: 7.1,
            caption,
            onCaptionPage: (p) => tables.push({ caption, page: p }),
          });
        }
      }
    }
  }

  // B.2.a Temuan Masalah
  if (sections.issues) {
    doc.ensureSpace(100);
    toc.push({ label: 'a. Temuan Masalah', level: 3, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('a. Temuan Masalah', doc.marginL + 22, doc.y + 10, 10.2, 'F4', 'left');
    doc.y += 16;
    doc.writeParagraph(
      'Berdasarkan hasil usability testing yang telah dilaksanakan, berikut rangkuman kendala utama beserta tingkat keparahan (skala Nielsen S0-S4) dan sumber bukti sesi.',
      { fontSize: 10, lineHeight: 15, indent: 22, spaceAfter: 8 },
    );

    if (opts.issues === 'merged') {
      const cap = nextTableCaption('Temuan Masalah (Gabungan)');
      const rows =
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
      doc.drawTable({
        headers: ['No', 'Studi', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
        rows,
        colWidths: [24, 32, 178, 70, 48, 131.28],
        colAligns: ['center', 'center', 'left', 'center', 'center', 'left'],
        fontSize: 7.8,
        caption: cap,
        onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
      });
      for (let i = 0; i < merged.issuesMerged.length; i++) {
        const iss = merged.issuesMerged[i];
        if (!iss.description.trim()) continue;
        doc.writeParagraph(`Masalah ${i + 1} [${iss.sourceStudyAlias}] (${iss.title}): ${iss.description.trim()}`, {
          fontSize: 9.3,
          lineHeight: 14.3,
          indent: 22,
          align: 'justify',
          spaceAfter: 4.5,
        });
      }
    } else {
      for (const slice of merged.perStudy) {
        const cap = nextTableCaption(`Temuan Masalah - ${slice.descriptor.alias}`);
        const rows =
          slice.issues.length > 0
            ? slice.issues.map((iss, idx) => {
                const m = getNielsenSeverityMeta(iss.severity);
                const ev =
                  iss.evidence.length > 0
                    ? iss.evidence.map((e) => `${e.participantCode} (${formatOffsetMs(e.offsetMs)})`).join(', ')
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
        doc.drawTable({
          headers: ['No', 'Temuan Masalah', 'Severity', 'Task', 'Sumber Bukti'],
          rows,
          colWidths: [28, 198, 72, 52, 133.28],
          colAligns: ['center', 'left', 'center', 'center', 'left'],
          fontSize: 7.9,
          caption: cap,
          onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
        });
        for (let i = 0; i < slice.issues.length; i++) {
          const iss = slice.issues[i];
          if (!iss.description.trim()) continue;
          doc.writeParagraph(`Masalah ${i + 1} (${iss.title}): ${iss.description.trim()}`, {
            fontSize: 9.3,
            lineHeight: 14.2,
            indent: 22,
            align: 'justify',
            spaceAfter: 4,
          });
        }
      }
    }
  }

  // C. System Usability Scale (SUS)
  if (sections.sus) {
    doc.ensureSpace(100);
    const susHeading = `${nextLetter()}. System Usability Scale (SUS)`;
    toc.push({ label: susHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(susHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;
    doc.writeParagraph(
      'Kuesioner System Usability Scale (SUS) terdiri dari 10 pernyataan baku dengan skala Likert 5 tingkat (1 = Sangat Tidak Setuju hingga 5 = Sangat Setuju) untuk mengevaluasi kepuasan dan kemudahan penggunaan sistem secara menyeluruh.',
      { fontSize: 10.2, lineHeight: 15.8, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
    );
    drawCombinedSusCommonIntro(doc, nextTableCaption, tables);

    if (opts.sus === 'merged') {
      const sus = merged.susMerged;
      const rawCap = nextTableCaption('Hasil Skor Responden SUS (Gabungan)');
      const rawRows = sus.rawTable.map((r) => [r.sourceStudyAlias, r.participantCode, ...r.answers.map(String)]);
      if (rawRows.length > 0) {
        rawRows.push(['All', 'Rata-rata', ...sus.rawAvgPerQ.map((v) => fmtDec(v, 1))]);
      } else {
        rawRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
      }
      doc.drawTable({
        headers: ['Studi', 'Resp.', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
        rows: rawRows,
        colWidths: [34, 59.28, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39],
        colAligns: ['center', 'left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
        fontSize: 7.8,
        boldLastRow: sus.rawTable.length > 0,
        caption: rawCap,
        onCaptionPage: (p) => tables.push({ caption: rawCap, page: p }),
      });

      const calcCap = nextTableCaption('Hasil Perhitungan SUS (Gabungan)');
      const calcRows = sus.calculationTable.map((c) => [
        c.sourceStudyAlias,
        c.participantCode,
        ...c.convertedScores.map(String),
        String(c.rawSum),
        fmtDec(c.totalScore, 1),
        c.grade,
        c.acceptability,
      ]);
      if (calcRows.length > 0 && sus.avgSusScore !== null) {
        calcRows.push([
          'All',
          'Rata-rata',
          '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
          fmtDec(sus.avgSusScore / 2.5, 1),
          fmtDec(sus.avgSusScore, 1),
          sus.interpretation?.grade ?? '-',
          sus.interpretation?.acceptability ?? '-',
        ]);
      } else {
        calcRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
      }
      doc.drawTable({
        headers: ['Studi', 'Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
        rows: calcRows,
        colWidths: [28, 44, 24, 24, 24, 24, 24, 24, 24, 24, 24, 24, 28, 34, 24, 85.28],
        colAligns: ['center', 'left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'left'],
        fontSize: 6.9,
        padX: 2.5,
        boldLastRow: sus.calculationTable.length > 0,
        tintedColIndex: 13,
        tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === sus.calculationTable.length),
        caption: calcCap,
        onCaptionPage: (p) => tables.push({ caption: calcCap, page: p }),
      });

      const gradeCap = nextTableCaption('SUS Score Grade Scale (Bangor et al.)');
      doc.drawTable({
        headers: ['No', 'Grade', 'Keterangan'],
        rows: SUS_GRADE_RANGES.map((g, idx) => [String(idx + 1), g.grade, g.rangeLabel]),
        colWidths: [60, 120, 303.28],
        colAligns: ['center', 'center', 'center'],
        fontSize: 8.5,
        caption: gradeCap,
        onCaptionPage: (p) => tables.push({ caption: gradeCap, page: p }),
      });

      const figCap = nextFigureCaption('Rating scale SUS scores (Gabungan)');
      doc.drawSusRuler(sus.avgSusScore, figCap, (p) => figures.push({ caption: figCap, page: p }));
      if (sus.avgSusScore !== null && sus.interpretation) {
        doc.writeParagraph(
          `Pada skor gabungan ${fmtDec(sus.avgSusScore, 1)} (n = ${sus.calculationTable.length}), metrik satisfaction menunjukkan kategori "${sus.interpretation.acceptability}", Grade ${sus.interpretation.grade} ("${sus.interpretation.adjective}").`,
          { fontSize: 10, lineHeight: 15.4, firstLineIndent: 24, align: 'justify', spaceAfter: 8 },
        );
      }

      if (sections.susDiagnostics && sus.calculationTable.length > 0) {
        const diagCap = nextTableCaption('Diagnostik per Butir SUS (Q1-Q10 Gabungan)');
        doc.drawTable({
          headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
          rows: sus.diagnostics.map((d) => [
            d.code,
            d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
            d.text,
            fmtDec(d.avgConverted, 2),
            d.isWeakest ? 'Prioritas' : '-',
          ]),
          colWidths: [40, 62, 241.28, 72, 68],
          colAligns: ['center', 'center', 'left', 'center', 'center'],
          fontSize: 7.5,
          caption: diagCap,
          onCaptionPage: (p) => tables.push({ caption: diagCap, page: p }),
        });
      }
    } else {
      for (let si = 0; si < merged.perStudy.length; si++) {
        const slice = merged.perStudy[si];
        const sus = slice.sus;
        doc.ensureSpace(100);
        toc.push({ label: `${si + 1}. SUS ${slice.descriptor.alias}`, level: 2, page: doc.pageNumber });
        doc.setFillRgb(0.05, 0.05, 0.06);
        doc.drawText(
          `${si + 1}. SUS Studi ${si + 1} (${slice.descriptor.alias}): ${slice.descriptor.title}`,
          doc.marginL + 12,
          doc.y + 10,
          10.3,
          'F2',
          'left',
        );
        doc.y += 16;

        const rawCap = nextTableCaption(`Hasil Skor Responden SUS - ${slice.descriptor.alias}`);
        const rawRows = sus.rawTable.map((r) => [r.participantCode, ...r.answers.map(String)]);
        if (rawRows.length > 0) {
          rawRows.push(['Rata-rata', ...sus.rawAvgPerQ.map((v) => fmtDec(v, 1))]);
        } else {
          rawRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
        }
        doc.drawTable({
          headers: ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
          rows: rawRows,
          colWidths: [83.28, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40],
          colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
          fontSize: 7.9,
          boldLastRow: sus.rawTable.length > 0,
          caption: rawCap,
          onCaptionPage: (p) => tables.push({ caption: rawCap, page: p }),
        });

        const calcCap = nextTableCaption(`Hasil Perhitungan SUS - ${slice.descriptor.alias}`);
        const calcRows = sus.calculationTable.map((c) => [
          c.participantCode,
          ...c.convertedScores.map(String),
          String(c.rawSum),
          fmtDec(c.totalScore, 1),
          c.grade,
          c.acceptability,
        ]);
        if (calcRows.length > 0 && sus.avgSusScore !== null) {
          calcRows.push([
            'Rata-rata',
            '-', '-', '-', '-', '-', '-', '-', '-', '-', '-',
            fmtDec(sus.avgSusScore / 2.5, 1),
            fmtDec(sus.avgSusScore, 1),
            sus.interpretation?.grade ?? '-',
            sus.interpretation?.acceptability ?? '-',
          ]);
        } else {
          calcRows.push(['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-']);
        }
        doc.drawTable({
          headers: ['Resp.', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jml', 'Skor', 'Gr.', 'Kategori'],
          rows: calcRows,
          colWidths: [40, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 30, 36, 26, 91.28],
          colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'left'],
          fontSize: 7.1,
          boldLastRow: sus.calculationTable.length > 0,
          tintedColIndex: 12,
          tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === sus.calculationTable.length),
          caption: calcCap,
          onCaptionPage: (p) => tables.push({ caption: calcCap, page: p }),
        });

        const figCap = nextFigureCaption(`Rating scale SUS scores (${slice.descriptor.alias}: ${slice.descriptor.title})`);
        doc.drawSusRuler(sus.avgSusScore, figCap, (p) => figures.push({ caption: figCap, page: p }));
        if (sus.avgSusScore !== null && sus.interpretation) {
          doc.writeParagraph(
            `Pada ${slice.descriptor.alias}, rata-rata skor SUS adalah ${fmtDec(sus.avgSusScore, 1)} (kategori "${sus.interpretation.acceptability}", Grade ${sus.interpretation.grade} - "${sus.interpretation.adjective}").`,
            { fontSize: 9.8, lineHeight: 15, firstLineIndent: 22, align: 'justify', spaceAfter: 7 },
          );
        }

        if (sections.susDiagnostics && sus.calculationTable.length > 0) {
          const diagCap = nextTableCaption(`Diagnostik per Butir SUS - ${slice.descriptor.alias}`);
          doc.drawTable({
            headers: ['Kode', 'Polaritas', 'Pernyataan', 'Rata-rata / 4,0', 'Catatan'],
            rows: sus.diagnostics.map((d) => [
              d.code,
              d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)',
              d.text,
              fmtDec(d.avgConverted, 2),
              d.isWeakest ? 'Prioritas' : '-',
            ]),
            colWidths: [40, 62, 241.28, 72, 68],
            colAligns: ['center', 'center', 'left', 'center', 'center'],
            fontSize: 7.4,
            caption: diagCap,
            onCaptionPage: (p) => tables.push({ caption: diagCap, page: p }),
          });
        }
      }

      const gradeCap = nextTableCaption('SUS Score Grade Scale (Bangor et al.)');
      doc.drawTable({
        headers: ['No', 'Grade', 'Keterangan'],
        rows: SUS_GRADE_RANGES.map((g, idx) => [String(idx + 1), g.grade, g.rangeLabel]),
        colWidths: [60, 120, 303.28],
        colAligns: ['center', 'center', 'center'],
        fontSize: 8.5,
        caption: gradeCap,
        onCaptionPage: (p) => tables.push({ caption: gradeCap, page: p }),
      });
    }
  }

  // D. Profil Responden
  if (sections.profiles && merged.totalParticipants > 0) {
    doc.ensureSpace(100);
    const profHeading = `${nextLetter()}. Profil Responden`;
    toc.push({ label: profHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(profHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    if (opts.profiles === 'merged') {
      const labels = merged.unionProfileLabels;
      const baseCols = [34, 44, 84, 52]; // 214
      const dynW = labels.length > 0 ? Math.max(36, (doc.contentW - 214) / labels.length) : 0;
      const cap = nextTableCaption('Profil Responden (Gabungan Union)');
      doc.drawTable({
        headers: ['Studi', 'Resp.', 'Nama', 'Perangkat', ...labels],
        rows: merged.profilesMerged.map((p) => [
          p.sourceStudyAlias,
          p.participantCode,
          p.participantName,
          p.viewportBucket,
          ...labels.map((lbl) => p.valuesByLabel[lbl] || '-'),
        ]),
        colWidths: labels.length > 0 ? [...baseCols, ...labels.map(() => dynW)] : [48, 68, 220, 147.28],
        colAligns: ['center', 'left', 'left', 'center', ...labels.map(() => 'left' as const)],
        fontSize: 7.4,
        padX: 3,
        caption: cap,
        onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
      });
    } else {
      for (const slice of merged.perStudy) {
        if (slice.profiles.length === 0) continue;
        const labels = slice.profileLabels;
        const baseCols = [50, 96, 56]; // 202
        const dynW = labels.length > 0 ? Math.max(36, (doc.contentW - 202) / labels.length) : 0;
        const cap = nextTableCaption(`Profil Responden - ${slice.descriptor.alias}`);
        doc.drawTable({
          headers: ['Resp.', 'Nama', 'Perangkat', ...labels],
          rows: slice.profiles.map((p) => [
            p.participantCode,
            p.participantName,
            p.viewportBucket,
            ...labels.map((lbl) => p.valuesByLabel[lbl] || '-'),
          ]),
          colWidths: labels.length > 0 ? [...baseCols, ...labels.map(() => dynW)] : [72, 230, 181.28],
          colAligns: ['left', 'left', 'center', ...labels.map(() => 'left' as const)],
          fontSize: 7.6,
          caption: cap,
          onCaptionPage: (p) => tables.push({ caption: cap, page: p }),
        });
      }
    }
  }

  // Statistik Lanjutan, Grafik Visual & Reliabilitas (ISO 25062 + Sauro-Lewis)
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
    const combinedTaskCharts: TaskChartDatum[] = merged.tasksMerged.map((tg, idx) => {
      const durs = tg.quantitative.map((q) => q.durationSec).filter((v) => Number.isFinite(v));
      const dStat = computeDescriptiveStats(durs, 2);
      const seqs = tg.qualitative
        .map((q) => q.seqScore)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const avgSeq = seqs.length > 0 ? seqs.reduce((a, b) => a + b, 0) / seqs.length : null;
      return {
        orderIndex: idx + 1,
        title: tg.displayLabel,
        totalAttempts: tg.quantitative.length,
        unassistedSuccess: tg.summary.unassistedSuccessCount,
        assistedSuccess: tg.summary.assistedSuccessCount,
        failedCount: Math.max(
          0,
          tg.quantitative.length - tg.summary.unassistedSuccessCount - tg.summary.assistedSuccessCount,
        ),
        avgDurationSec: tg.summary.avgDurationSec,
        medianDurationSec: dStat.median,
        geometricMeanSec: dStat.geometricMean,
        avgSeqScore: avgSeq,
      };
    });

    doc.ensureSpace(120);
    const statHeading = `${nextLetter()}. Analisis Statistik Lanjutan & Reliabilitas (ISO 25062)`;
    toc.push({ label: statHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(statHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    if (combinedTaskCharts.length > 0) {
      const figSuccessCap = nextFigureCaption('Grafik Perbandingan Tingkat Keberhasilan per Task (Gabungan)');
      doc.drawTaskSuccessChart(combinedTaskCharts, figSuccessCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figSuccessCap, page: p }),
      });

      const figDurCap = nextFigureCaption(
        'Grafik Perbandingan Waktu Penyelesaian & Skor SEQ per Task (Gabungan)',
      );
      doc.drawTaskDurationChart(combinedTaskCharts, figDurCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figDurCap, page: p }),
      });
    }

    if (sections.sus && sections.susDiagnostics && susConverted.length > 0) {
      const figDiagCap = nextFigureCaption('Profil Kontribusi Rata-rata per Butir SUS Gabungan (Q1-Q10)');
      doc.drawSusDiagnosticsChart(merged.susMerged.diagnostics, figDiagCap, {
        semantic: false,
        onCaptionPage: (p) => figures.push({ caption: figDiagCap, page: p }),
      });
    }

    const statCap = nextTableCaption(
      'Ringkasan Statistik Deskriptif, Interval Kepercayaan 95% & Reliabilitas (Gabungan)',
    );
    doc.drawTable({
      headers: ['Indikator Statistik', 'Nilai', 'Standar / Interpretasi'],
      rows: [
        [
          'Completion Rate Gabungan (Adjusted-Wald 95% CI)',
          `${fmtDec(compCI.ratePct, 1)}%`,
          `95% CI: ${fmtDec(compCI.lowPct, 1)}% - ${fmtDec(compCI.highPct, 1)}% (${compCI.successes}/${compCI.trials})`,
        ],
        [
          'SUS Mean ± SD Gabungan (Student-t 95% CI)',
          susAdv.descriptive.n > 0
            ? `${fmtDec(susAdv.descriptive.mean, 1)} ± ${fmtDec(susAdv.descriptive.sd, 1)}`
            : '-',
          susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
            ? `Median ${fmtDec(susAdv.descriptive.median, 1)} | 95% CI: ${fmtDec(susAdv.ci95ClampedLow, 1)} - ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
            : 'Minimal 2 responden untuk SD & CI',
        ],
        [
          'Sauro-Lewis CGS & Benchmark Global (68)',
          susAdv.cgs ? `Grade ${susAdv.cgs.grade} (~Persentil ${susAdv.cgs.approxPercentile}%)` : '-',
          susAdv.benchmark68Delta !== null
            ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${fmtDec(susAdv.benchmark68Delta, 1)} poin terhadap benchmark global 68`
            : '-',
        ],
        [
          'Sub-Skala SUS (Lewis & Sauro, 2009)',
          susAdv.usabilitySubscale !== null && susAdv.learnabilitySubscale !== null
            ? `Usability ${fmtDec(susAdv.usabilitySubscale, 1)} | Learnability ${fmtDec(susAdv.learnabilitySubscale, 1)}`
            : '-',
          '8 butir Usability (Q1-Q3, Q5-Q9) vs 2 butir Learnability (Q4, Q10)',
        ],
        [
          "Reliabilitas SUS (Cronbach's Alpha)",
          susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : '-',
          `${susAdv.cronbachAlpha.interpretation}. ${susAdv.cronbachAlpha.note}`,
        ],
      ],
      colWidths: [148, 102, 233.28],
      colAligns: ['left', 'center', 'left'],
      fontSize: 7.8,
      caption: statCap,
      onCaptionPage: (p) => tables.push({ caption: statCap, page: p }),
    });
  }

  // Perbandingan Antar Studi & Hasil Perhitungan Metrik
  if (opts.metrics === 'separated' && merged.perStudy.length >= 2) {
    doc.ensureSpace(120);
    const cmpHeading = `${nextLetter()}. Perbandingan Antar Studi`;
    toc.push({ label: cmpHeading, level: 1, page: doc.pageNumber });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText(cmpHeading, doc.marginL, doc.y + 10.5, 11, 'F2', 'left');
    doc.y += 18;

    const metricCap = nextTableCaption('Hasil Perhitungan Metrik (Per Studi dan Gabungan)');
    doc.drawTable({
      headers: ['Studi', 'Resp.', 'Learnability', 'Efficiency', 'Error Rate', 'SUS', 'Grade', 'Kategori'],
      rows: merged.comparisonRows.map((r) => [
        r.isCombined ? 'Gabungan' : `${r.alias}`,
        String(r.participantCount),
        `${fmtDec(r.learnabilityPct, 2)}%`,
        `${fmtDec(r.efficiencyAvgSec, 2)} dtk`,
        `${fmtDec(r.errorRatePct, 2)}%`,
        r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-',
        r.susGrade,
        r.susAcceptability,
      ]),
      colWidths: [86, 42, 66, 68, 62, 46, 36, 77.28],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center', 'center', 'center'],
      fontSize: 8.1,
      boldLastRow: true,
      tintedColIndex: 5,
      tintFn: (text, rowIdx) => getCombinedSusTint(text, rowIdx === merged.comparisonRows.length - 1),
      caption: metricCap,
      onCaptionPage: (p) => tables.push({ caption: metricCap, page: p }),
    });
  } else {
    const metricCap = nextTableCaption('Hasil Perhitungan Metrik (Gabungan)');
    const susDisplay =
      merged.susMerged.avgSusScore !== null
        ? `${fmtDec(merged.susMerged.avgSusScore, 1)} (Grade ${merged.susMerged.interpretation?.grade ?? '-'}, ${merged.susMerged.interpretation?.acceptability ?? '-'})`
        : '-';
    doc.drawTable({
      headers: ['Metrik Usability', `Hasil Data Gabungan (n = ${merged.totalParticipants})`],
      rows: [
        ['Learnability', `${fmtDec(merged.combinedMetrics.learnabilityPct, 2)}%`],
        ['Efficiency', `${fmtDec(merged.combinedMetrics.efficiencyAvgSec, 2)} detik`],
        ['Error Rate', `${fmtDec(merged.combinedMetrics.errorRatePct, 2)}%`],
        ['Satisfaction (SUS)', susDisplay],
      ],
      colWidths: [241.64, 241.64],
      colAligns: ['center', 'center'],
      fontSize: 9.0,
      caption: metricCap,
      onCaptionPage: (p) => tables.push({ caption: metricCap, page: p }),
    });
  }

  // PENUTUP
  if (sections.narrative) {
    doc.ensureSpace(150);
    doc.y += 10;
    toc.push({ label: 'PENUTUP', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('PENUTUP', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 22;
    doc.writeParagraph(meta.conclusionText.trim() || merged.defaults.conclusion, {
      fontSize: 10.5,
      lineHeight: 16.5,
      firstLineIndent: 26,
      align: 'justify',
      spaceAfter: 8,
    });
  }

  // DAFTAR PUSTAKA (APA 7th)
  if (meta.includeReferences !== false) {
    const refs = selectApaReferences({
      includeSus: sections.sus,
      includeIssues: sections.issues,
    });
    doc.addPage();
    toc.push({ label: 'DAFTAR PUSTAKA', level: 0, page: doc.pageNumber, bold: true });
    doc.setFillRgb(0.05, 0.05, 0.06);
    doc.drawText('DAFTAR PUSTAKA', cx, doc.y + 11, 11.5, 'F2', 'center');
    doc.y += 24;
    for (const ref of refs) {
      doc.writeParagraph(ref.citation, {
        fontSize: 9.6,
        lineHeight: 14.8,
        indent: 18,
        firstLineIndent: -18,
        align: 'left',
        spaceAfter: 7,
      });
    }
  }

  doc.addPageNumbers(true, bodyStartPage);
  return {
    doc,
    snapshot: { toc, tables, figures, tocPages, lotPages, lofPages, bodyStartPage },
  };
}

export async function generateCombinedAcademicReportPdf(input: {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}): Promise<Blob> {
  const logo = await prepareLogoAsset(input.meta.logoDataUrl);

  let snapshot: LayoutSnapshot | null = null;
  let finalDoc: PdfDocBuilder | null = null;

  for (let pass = 0; pass < 3; pass++) {
    const result = renderCombinedDocument(
      input.merged,
      input.meta,
      input.sections,
      logo,
      snapshot,
    );
    const same =
      snapshot !== null && JSON.stringify(snapshot) === JSON.stringify(result.snapshot);
    snapshot = result.snapshot;
    finalDoc = result.doc;
    if (same) break;
  }

  const bytes = finalDoc!.buildBytes();
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/pdf' },
  );
}

export async function generateBeforeAfterPdf(input: {
  baseline: MergeableReportBundle;
  followup: MergeableReportBundle;
  reportDate: string;
}): Promise<Blob> {
  const { baseline, followup, reportDate } = input;
  const cmp = buildBeforeAfterComparison(baseline, followup);
  const doc = new PdfDocBuilder(null, 'standard');

  const fmtSigned = (d: number | null, suffix = '') => {
    if (d === null) return '-';
    return `${d > 0 ? '+' : ''}${fmtDec(d, 1)}${suffix}`;
  };
  const dirLabel = (dir: 'improved' | 'regressed' | 'unchanged') =>
    dir === 'improved' ? 'Membaik' : dir === 'regressed' ? 'Menurun' : 'Stabil';

  // Header
  doc.setFillRgb(0.0, 0.41, 1.0);
  doc.drawRect(doc.marginL, doc.y, doc.contentW, 4, 'f');
  doc.y += 14;
  doc.setFillRgb(0.0, 0.41, 1.0);
  doc.drawText('UTEST - LAPORAN KOMPARASI ITERASI (BEFORE VS AFTER)', doc.marginL, doc.y + 7, 8, 'F5', 'left');
  doc.setFillRgb(0.35, 0.4, 0.48);
  doc.drawText(reportDate, doc.marginL + doc.contentW, doc.y + 7, 8, 'F1', 'right');
  doc.y += 14;
  doc.setFillRgb(0.06, 0.09, 0.15);
  doc.writeParagraph(`${baseline.study.title} -> ${followup.study.title}`, {
    fontSize: 15,
    font: 'F2',
    lineHeight: 19,
    spaceAfter: 4,
  });
  doc.writeParagraph(
    `Before: ${baseline.study.title} (n=${cmp.baselineRespondents})  |  After: ${followup.study.title} (n=${cmp.followupRespondents})`,
    { fontSize: 9, font: 'F3', color: [0.35, 0.38, 0.45], spaceAfter: 10 },
  );

  // Summary box
  const sLines = wrapText(cmp.summaryText, doc.contentW - 20, 9.2, 'F1');
  const boxH = Math.max(40, 16 + sLines.length * 13.5 + 8);
  doc.ensureSpace(boxH + 8);
  const boxY = doc.y;
  doc.setFillRgb(0.95, 0.97, 1.0);
  doc.setStrokeRgb(0.0, 0.41, 1.0);
  doc.setLineWidth(1.0);
  doc.drawRect(doc.marginL, boxY, doc.contentW, boxH, 'B');
  doc.y = boxY + 10;
  doc.writeParagraph(cmp.summaryText, {
    fontSize: 9.2,
    lineHeight: 13.5,
    indent: 10,
    spaceAfter: 4,
    color: [0.16, 0.2, 0.28],
  });
  doc.y = Math.max(doc.y, boxY + boxH + 10);

  // 4 Core KPI Delta Table
  doc.setFillRgb(0.06, 0.09, 0.15);
  doc.drawText('PERBANDINGAN 4 METRIK UTAMA', doc.marginL, doc.y + 10, 10, 'F2', 'left');
  doc.y += 16;
  doc.drawTable({
    headers: ['Metrik Usability', 'Before', 'After', 'Delta', 'Status'],
    rows: [
      [
        'Learnability (Success)',
        cmp.learnability.before !== null ? `${fmtDec(cmp.learnability.before, 1)}%` : '-',
        cmp.learnability.after !== null ? `${fmtDec(cmp.learnability.after, 1)}%` : '-',
        fmtSigned(cmp.learnability.delta, '%'),
        dirLabel(cmp.learnability.direction),
      ],
      [
        'Efficiency (Waktu)',
        cmp.efficiencySec.before !== null ? `${fmtDec(cmp.efficiencySec.before, 1)} dtk` : '-',
        cmp.efficiencySec.after !== null ? `${fmtDec(cmp.efficiencySec.after, 1)} dtk` : '-',
        fmtSigned(cmp.efficiencySec.delta, ' dtk'),
        dirLabel(cmp.efficiencySec.direction),
      ],
      [
        'Error Rate',
        cmp.errorRate.before !== null ? `${fmtDec(cmp.errorRate.before, 1)}%` : '-',
        cmp.errorRate.after !== null ? `${fmtDec(cmp.errorRate.after, 1)}%` : '-',
        fmtSigned(cmp.errorRate.delta, '%'),
        dirLabel(cmp.errorRate.direction),
      ],
      [
        'Satisfaction (SUS)',
        cmp.susScore.before !== null ? fmtDec(cmp.susScore.before, 1) : '-',
        cmp.susScore.after !== null ? fmtDec(cmp.susScore.after, 1) : '-',
        fmtSigned(cmp.susScore.delta, ''),
        dirLabel(cmp.susScore.direction),
      ],
    ],
    colWidths: [148.28, 86, 86, 86, 77],
    colAligns: ['left', 'center', 'center', 'center', 'center'],
    fontSize: 8.5,
  });

  if (cmp.tasks.length > 0) {
    doc.drawBeforeAfterChart(cmp, 'Perbandingan Keberhasilan per Task (Before vs After)');

    doc.ensureSpace(64);
    doc.setFillRgb(0.06, 0.09, 0.15);
    doc.drawText('TABEL RINCIAN DELTA PER TASK', doc.marginL, doc.y + 10, 10, 'F2', 'left');
    doc.y += 16;
    doc.drawTable({
      headers: [
        'Task',
        'Success (Before -> After)',
        'Delta Success',
        'Waktu (Before -> After)',
        'Delta Waktu',
        'Delta Error',
      ],
      rows: cmp.tasks.map((t) => [
        `Task ${t.orderIndex}: ${t.displayTitle}`,
        `${t.successRate.before !== null ? `${fmtDec(t.successRate.before, 1)}%` : '-'} -> ${
          t.successRate.after !== null ? `${fmtDec(t.successRate.after, 1)}%` : '-'
        }`,
        fmtSigned(t.successRate.delta, '%'),
        `${t.avgDurationSec.before !== null ? `${fmtDec(t.avgDurationSec.before, 1)} dtk` : '-'} -> ${
          t.avgDurationSec.after !== null ? `${fmtDec(t.avgDurationSec.after, 1)} dtk` : '-'
        }`,
        fmtSigned(t.avgDurationSec.delta, ' dtk'),
        fmtSigned(t.errorRate.delta, '%'),
      ]),
      colWidths: [130.28, 88, 62, 88, 60, 55],
      colAligns: ['left', 'center', 'center', 'center', 'center', 'center'],
      fontSize: 7.5,
    });
  }

  doc.addPageNumbers(false, undefined, UTEST_ATTRIBUTION.pdfFooterText);
  const bytes = doc.buildBytes();
  return new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/pdf' },
  );
}
