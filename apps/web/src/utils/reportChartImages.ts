import {
  SUS_ADJECTIVE_RANGES,
  SUS_GRADE_RANGES,
  type BeforeAfterComparisonResult,
  type SusItemDiagnostic,
} from '@utest/shared';
import type { TaskChartDatum } from '../components/ReportCharts.js';
import type { ReportTaskVisual } from './academicReportMeta.js';

export interface RenderedChartPng {
  bytes: Uint8Array;
  width: number;
  height: number;
  dataUrl: string;
}

export type ChartVisualVariant = 'semantic' | 'academic';

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function createCanvas(
  width: number,
  height: number,
  bgColor = '#FFFFFF',
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 3 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

export async function renderLogoDataUrlToPng(
  dataUrl: string,
  maxDim = 480,
): Promise<RenderedChartPng | null> {
  if (typeof document === 'undefined' || !dataUrl || !dataUrl.startsWith('data:image/')) {
    return null;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Logo decode failed'));
      el.src = dataUrl;
    });
    const natW = Math.max(1, img.naturalWidth || 200);
    const natH = Math.max(1, img.naturalHeight || 200);
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));
    const pack = createCanvas(width, height, '#FFFFFF');
    if (!pack) return null;
    pack.ctx.drawImage(img, 0, 0, width, height);
    const pngUrl = pack.canvas.toDataURL('image/png');
    return { bytes: dataUrlToBytes(pngUrl), width, height, dataUrl: pngUrl };
  } catch {
    return null;
  }
}

export function renderTaskSuccessChartPng(
  tasks: TaskChartDatum[],
  variant: ChartVisualVariant = 'semantic',
): RenderedChartPng | null {
  if (tasks.length === 0) return null;
  const width = 960;
  const rowH = 56;
  const height = Math.max(180, 102 + tasks.length * rowH);
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const isAcademic = variant === 'academic';
  const cUnassisted = isAcademic ? '#18181B' : '#059669';
  const cAssisted = isAcademic ? '#71717A' : '#F59E0B';
  const cFailed = isAcademic ? '#E4E4E7' : '#E11D48';

  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // Header & Legend
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 19px Inter, Arial, sans-serif';
  ctx.fillText('Tingkat Keberhasilan per Task', 28, 36);

  const legendItems = [
    { label: 'Sukses Murni', color: cUnassisted, border: false },
    { label: 'Sukses + Petunjuk', color: cAssisted, border: false },
    { label: 'Gagal / Drop-off', color: cFailed, border: isAcademic },
  ];
  ctx.font = '13px Inter, Arial, sans-serif';
  let totalLegendW = 0;
  for (const item of legendItems) {
    totalLegendW += 18 + ctx.measureText(item.label).width + 22;
  }
  let lx = Math.max(360, width - 28 - totalLegendW + 22);
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.fillRect(lx, 24, 12, 12);
    if (item.border) {
      ctx.strokeStyle = '#71717A';
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, 24, 12, 12);
    }
    ctx.fillStyle = '#4B5563';
    ctx.fillText(item.label, lx + 17, 35);
    lx += 17 + ctx.measureText(item.label).width + 22;
  }

  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 54);
  ctx.lineTo(width - 28, 54);
  ctx.stroke();

  let y = 80;
  const barX = 28;
  const barW = width - 56;
  for (const t of tasks) {
    const total = Math.max(1, t.totalAttempts);
    const uPct = t.totalAttempts > 0 ? Math.round((t.unassistedSuccess / total) * 100) : 0;
    const aPct = t.totalAttempts > 0 ? Math.round((t.assistedSuccess / total) * 100) : 0;
    const fPct = t.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;

    const summary = `Murni ${uPct}% · Hint ${aPct}% · Gagal ${fPct}% (${t.unassistedSuccess + t.assistedSuccess}/${t.totalAttempts})`;
    ctx.font = '13px Inter, Arial, sans-serif';
    const sw = ctx.measureText(summary).width;

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(
      truncateText(ctx, `Task ${t.orderIndex}: ${t.title}`, Math.max(200, barW - sw - 24)),
      barX,
      y,
    );

    ctx.fillStyle = '#4B5563';
    ctx.font = '13px Inter, Arial, sans-serif';
    ctx.fillText(summary, width - 28 - sw, y);

    const by = y + 10;
    const bh = 16;
    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, by, barW, bh);

    let cx = barX;
    const uW = (t.unassistedSuccess / total) * barW;
    const aW = (t.assistedSuccess / total) * barW;
    const fW = (t.failedCount / total) * barW;

    if (uW > 0) {
      ctx.fillStyle = cUnassisted;
      ctx.fillRect(cx, by, uW, bh);
      cx += uW;
    }
    if (aW > 0) {
      ctx.fillStyle = cAssisted;
      ctx.fillRect(cx, by, aW, bh);
      cx += aW;
    }
    if (fW > 0) {
      ctx.fillStyle = cFailed;
      ctx.fillRect(cx, by, fW, bh);
      if (isAcademic) {
        ctx.strokeStyle = '#A1A1AA';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx, by, fW, bh);
      }
    }

    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderTaskDurationChartPng(
  tasks: TaskChartDatum[],
  variant: ChartVisualVariant = 'semantic',
): RenderedChartPng | null {
  if (tasks.length === 0) return null;
  const width = 960;
  const rowH = 56;
  const height = Math.max(180, 102 + tasks.length * rowH);
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const isAcademic = variant === 'academic';
  const cMean = isAcademic ? '#27272A' : '#0068FF';
  const cGeo = isAcademic ? '#A1A1AA' : '#93C5FD';
  const maxDur = Math.max(1, ...tasks.map((t) => t.avgDurationSec));

  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 19px Inter, Arial, sans-serif';
  ctx.fillText('Perbandingan Waktu Penyelesaian & Skor SEQ per Task', 28, 36);

  ctx.fillStyle = cMean;
  ctx.fillRect(width - 336, 24, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.font = '13px Inter, Arial, sans-serif';
  ctx.fillText('Mean (dtk)', width - 318, 35);
  ctx.fillStyle = cGeo;
  ctx.fillRect(width - 216, 24, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.fillText('Geometric Mean', width - 198, 35);

  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 54);
  ctx.lineTo(width - 28, 54);
  ctx.stroke();

  let y = 80;
  const barX = 28;
  const barW = width - 56;
  for (const t of tasks) {
    const geo = t.geometricMeanSec ?? t.medianDurationSec ?? null;
    const meta = `${t.avgDurationSec.toFixed(1).replace('.', ',')} dtk${
      geo !== null ? ` · Geo ${geo.toFixed(1).replace('.', ',')} dtk` : ''
    } · SEQ ${t.avgSeqScore !== null ? `${t.avgSeqScore.toFixed(1).replace('.', ',')}/7` : '-'}`;
    ctx.font = '13px Inter, Arial, sans-serif';
    const mw = ctx.measureText(meta).width;

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(
      truncateText(ctx, `Task ${t.orderIndex}: ${t.title}`, Math.max(200, barW - mw - 24)),
      barX,
      y,
    );

    ctx.fillStyle = '#4B5563';
    ctx.font = '13px Inter, Arial, sans-serif';
    ctx.fillText(meta, width - 28 - mw, y);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y + 10, barW, 11);
    ctx.fillStyle = cMean;
    ctx.fillRect(barX, y + 10, Math.min(barW, (t.avgDurationSec / maxDur) * barW), 11);

    if (geo !== null) {
      ctx.fillStyle = '#F3F4F6';
      ctx.fillRect(barX, y + 24, barW, 7);
      ctx.fillStyle = cGeo;
      ctx.fillRect(barX, y + 24, Math.min(barW, (geo / maxDur) * barW), 7);
    }

    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderSusDiagnosticsChartPng(
  diagnostics: SusItemDiagnostic[],
  variant: ChartVisualVariant = 'semantic',
): RenderedChartPng | null {
  if (diagnostics.length === 0) return null;
  const width = 960;
  const rowH = 34;
  const height = 100 + diagnostics.length * rowH;
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const isAcademic = variant === 'academic';

  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 19px Inter, Arial, sans-serif';
  ctx.fillText('Diagnostik Kontribusi per Butir SUS (Q1–Q10, Skala 0–4)', 28, 36);

  ctx.fillStyle = '#6B7280';
  ctx.font = '12px Inter, Arial, sans-serif';
  const note = 'Garis putus-putus = Ambang target 3,0';
  ctx.fillText(note, width - 28 - ctx.measureText(note).width, 35);

  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 54);
  ctx.lineTo(width - 28, 54);
  ctx.stroke();

  const barX = 104;
  const barW = width - 198;
  let y = 76;
  for (const d of diagnostics) {
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`${d.code} (${d.polarity === 'positive' ? '+' : '-'})`, 28, y + 14);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y, barW, 20);
    if (isAcademic) {
      ctx.fillStyle = d.isWeakest ? '#71717A' : '#18181B';
    } else {
      ctx.fillStyle = d.isWeakest ? '#E11D48' : d.avgConverted >= 3.0 ? '#059669' : '#F59E0B';
    }
    ctx.fillRect(barX, y, Math.max(0, Math.min(barW, (d.avgConverted / 4) * barW)), 20);

    // 3.0 threshold line
    const tx = barX + barW * 0.75;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, y - 2);
    ctx.lineTo(tx, y + 22);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = d.isWeakest && !isAcademic ? '#BE123C' : '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(d.avgConverted.toFixed(2).replace('.', ','), barX + barW + 14, y + 15);
    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderSusRulerChartPng(
  avgSusScore: number | null,
  variant: ChartVisualVariant = 'semantic',
): RenderedChartPng | null {
  const width = 960;
  const height = 264;
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const isAcademic = variant === 'academic';
  const left = 156;
  const chartW = width - 190;

  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 17px Inter, Arial, sans-serif';
  ctx.fillText('Skala Interpretasi Skor SUS (Bangor et al.)', 28, 30);

  // Acceptability bar
  ctx.font = 'bold 11px Inter, Arial, sans-serif';
  ctx.fillStyle = '#4B5563';
  ctx.fillText('ACCEPTABILITY', 28, 70);
  ctx.fillText('RANGES', 28, 83);

  const accSegments = isAcademic
    ? [
        { label: 'NOT ACCEPTABLE', min: 0, max: 50, bg: '#E4E4E7', fg: '#18181B' },
        { label: 'LOW', min: 50, max: 60, bg: '#27272A', fg: '#FFFFFF' },
        { label: 'HIGH', min: 60, max: 70, bg: '#71717A', fg: '#FFFFFF' },
        { label: 'ACCEPTABLE', min: 70, max: 100, bg: '#F4F4F5', fg: '#18181B' },
      ]
    : [
        { label: 'NOT ACCEPTABLE', min: 0, max: 50, bg: '#FEE2E2', fg: '#991B1B' },
        { label: 'MARGINAL', min: 50, max: 70, bg: '#FEF3C7', fg: '#92400E' },
        { label: 'ACCEPTABLE', min: 70, max: 100, bg: '#D1FAE5', fg: '#065F46' },
      ];
  for (const seg of accSegments) {
    const sx = left + (seg.min / 100) * chartW;
    const sw = ((seg.max - seg.min) / 100) * chartW;
    ctx.fillStyle = seg.bg;
    ctx.fillRect(sx, 54, sw, 32);
    ctx.strokeStyle = '#52525B';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx, 54, sw, 32);
    ctx.fillStyle = seg.fg;
    ctx.font = 'bold 11px Inter, Arial, sans-serif';
    const tw = ctx.measureText(seg.label).width;
    ctx.fillText(seg.label, sx + sw / 2 - tw / 2, 74);
  }

  // Grade scale (aligned to SUS_GRADE_RANGES: F, D, C, B, A)
  ctx.fillStyle = '#4B5563';
  ctx.font = 'bold 11px Inter, Arial, sans-serif';
  ctx.fillText('GRADE SCALE', 28, 120);
  const gradeOrder = [...SUS_GRADE_RANGES].reverse();
  const monoShades = ['#E4E4E7', '#D4D4D8', '#C4C4CA', '#B4B4BC', '#A1A1AA'];
  gradeOrder.forEach((gr, idx) => {
    const gx = left + (gr.min / 100) * chartW;
    const gw = ((gr.max - gr.min) / 100) * chartW;
    ctx.fillStyle = isAcademic ? monoShades[idx] : '#F9FAFB';
    ctx.fillRect(gx, 100, gw, 30);
    ctx.strokeStyle = '#52525B';
    ctx.lineWidth = 1;
    ctx.strokeRect(gx, 100, gw, 30);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    const tw = ctx.measureText(gr.grade).width;
    ctx.fillText(gr.grade, gx + gw / 2 - tw / 2, 120);
  });

  // Adjective scale (multi-line safe so labels never collide)
  ctx.fillStyle = '#4B5563';
  ctx.font = 'bold 11px Inter, Arial, sans-serif';
  ctx.fillText('ADJECTIVE', 28, 162);
  ctx.fillText('RATINGS', 28, 175);
  for (const adj of SUS_ADJECTIVE_RANGES) {
    const ax = left + (adj.min / 100) * chartW;
    const aw = ((adj.max - adj.min) / 100) * chartW;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ax, 144, aw, 38);
    ctx.strokeStyle = '#71717A';
    ctx.lineWidth = 1;
    ctx.strokeRect(ax, 144, aw, 38);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 10px Inter, Arial, sans-serif';
    if (adj.lines.length > 1) {
      const t1 = adj.lines[0];
      const t2 = adj.lines[1] ?? '';
      ctx.fillText(t1, ax + aw / 2 - ctx.measureText(t1).width / 2, 160);
      ctx.fillText(t2, ax + aw / 2 - ctx.measureText(t2).width / 2, 174);
    } else {
      const t1 = adj.lines[0];
      ctx.fillText(t1, ax + aw / 2 - ctx.measureText(t1).width / 2, 167);
    }
  }

  // Ruler ticks 0..100
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(left, 198);
  ctx.lineTo(left + chartW, 198);
  ctx.stroke();
  ctx.font = '12px Inter, Arial, sans-serif';
  ctx.fillStyle = '#374151';
  for (let tick = 0; tick <= 100; tick += 10) {
    const tx = left + (tick / 100) * chartW;
    ctx.beginPath();
    ctx.moveTo(tx, 193);
    ctx.lineTo(tx, 203);
    ctx.stroke();
    const s = String(tick);
    ctx.fillText(s, tx - ctx.measureText(s).width / 2, 220);
  }

  // Score marker pin
  if (avgSusScore !== null && Number.isFinite(avgSusScore)) {
    const clamped = Math.max(0, Math.min(100, avgSusScore));
    const mx = left + (clamped / 100) * chartW;
    const pinColor = isAcademic ? '#18181B' : '#0068FF';
    ctx.strokeStyle = pinColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(mx, 46);
    ctx.lineTo(mx, 200);
    ctx.stroke();

    ctx.fillStyle = pinColor;
    ctx.beginPath();
    ctx.arc(mx, 46, 5.5, 0, Math.PI * 2);
    ctx.fill();

    const pill = `Skor SUS: ${clamped.toFixed(1).replace('.', ',')}`;
    ctx.font = 'bold 13px Inter, Arial, sans-serif';
    const pw = ctx.measureText(pill).width + 20;
    const px = Math.max(left, Math.min(left + chartW - pw, mx - pw / 2));
    ctx.fillStyle = pinColor;
    ctx.fillRect(px, 230, pw, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(pill, px + 10, 246);
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderBeforeAfterChartPng(
  cmp: BeforeAfterComparisonResult,
): RenderedChartPng | null {
  if (cmp.tasks.length === 0) return null;
  const width = 960;
  const rowH = 58;
  const height = Math.max(190, 108 + cmp.tasks.length * rowH);
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  ctx.strokeStyle = '#D4D4D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 19px Inter, Arial, sans-serif';
  ctx.fillText('Perbandingan Keberhasilan per Task (Before vs After)', 28, 36);

  ctx.fillStyle = '#9CA3AF';
  ctx.fillRect(width - 280, 24, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.font = '13px Inter, Arial, sans-serif';
  ctx.fillText('Before', width - 262, 35);
  ctx.fillStyle = '#0068FF';
  ctx.fillRect(width - 180, 24, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.fillText('After', width - 162, 35);

  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 54);
  ctx.lineTo(width - 28, 54);
  ctx.stroke();

  let y = 80;
  const barX = 28;
  const barW = width - 56;
  for (const t of cmp.tasks) {
    const bVal = t.successRate.before ?? 0;
    const aVal = t.successRate.after ?? 0;
    const deltaStr =
      t.successRate.delta !== null
        ? ` (${t.successRate.delta > 0 ? '+' : ''}${t.successRate.delta.toFixed(1).replace('.', ',')}%)`
        : '';
    const summary = `${t.successRate.before !== null ? `${bVal.toFixed(1).replace('.', ',')}%` : '-'} → ${
      t.successRate.after !== null ? `${aVal.toFixed(1).replace('.', ',')}%` : '-'
    }${deltaStr}`;
    ctx.font = '13px Inter, Arial, sans-serif';
    const sw = ctx.measureText(summary).width;

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(
      truncateText(ctx, `Task ${t.orderIndex}: ${t.displayTitle}`, Math.max(200, barW - sw - 24)),
      barX,
      y,
    );

    ctx.fillStyle =
      t.successRate.direction === 'improved'
        ? '#047857'
        : t.successRate.direction === 'regressed'
          ? '#BE123C'
          : '#4B5563';
    ctx.font = 'bold 13px Inter, Arial, sans-serif';
    ctx.fillText(summary, width - 28 - sw, y);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y + 10, barW, 10);
    ctx.fillStyle = '#9CA3AF';
    ctx.fillRect(barX, y + 10, (Math.max(0, Math.min(100, bVal)) / 100) * barW, 10);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y + 24, barW, 12);
    ctx.fillStyle = '#0068FF';
    ctx.fillRect(barX, y + 24, (Math.max(0, Math.min(100, aVal)) / 100) * barW, 12);

    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export async function renderHeatmapVisualPng(
  visual: ReportTaskVisual,
): Promise<RenderedChartPng | null> {
  if (typeof document === 'undefined' || !visual.imageUrl) return null;
  try {
    const res = await fetch(visual.imageUrl, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = objUrl;
      });

      const maxW = 720;
      const maxH = 540;
      const ratio = Math.min(
        maxW / Math.max(1, img.naturalWidth),
        maxH / Math.max(1, img.naturalHeight),
        1,
      );
      const drawW = Math.max(120, Math.round(img.naturalWidth * ratio));
      const drawH = Math.max(100, Math.round(img.naturalHeight * ratio));
      const headerH = 44;
      const width = Math.max(420, drawW + 24);
      const height = drawH + headerH + 20;

      const pack = createCanvas(width, height);
      if (!pack) return null;
      const { canvas, ctx } = pack;

      // Top bar
      ctx.fillStyle = '#F9FAFB';
      ctx.fillRect(0, 0, width, headerH);
      ctx.strokeStyle = '#E5E7EB';
      ctx.beginPath();
      ctx.moveTo(0, headerH);
      ctx.lineTo(width, headerH);
      ctx.stroke();

      ctx.fillStyle = '#111827';
      ctx.font = 'bold 14px Inter, Arial, sans-serif';
      ctx.fillText(
        truncateText(
          ctx,
          `Task ${visual.orderIndex}: ${visual.title} — ${visual.surfaceLabel}`,
          width - 160,
        ),
        12,
        26,
      );
      const badge = `${visual.totalClicks} klik${visual.issueClicks > 0 ? ` (${visual.issueClicks} isu)` : ''}`;
      ctx.fillStyle = visual.issueClicks > 0 ? '#BE123C' : '#4B5563';
      ctx.font = 'bold 12px Inter, Arial, sans-serif';
      ctx.fillText(badge, width - 12 - ctx.measureText(badge).width, 26);

      const ox = Math.round((width - drawW) / 2);
      const oy = headerH + 10;
      ctx.drawImage(img, ox, oy, drawW, drawH);
      ctx.strokeStyle = '#D1D5DB';
      ctx.strokeRect(ox, oy, drawW, drawH);

      // Click overlays
      for (const pt of visual.points) {
        const px = ox + (Math.max(0, Math.min(100, pt.xPct)) / 100) * drawW;
        const py = oy + (Math.max(0, Math.min(100, pt.yPct)) / 100) * drawH;
        const isIssue = pt.isWrongClick || pt.isRageClick || pt.isDeadClick;
        ctx.beginPath();
        ctx.arc(px, py, isIssue ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isIssue ? 'rgba(225, 29, 72, 0.55)' : 'rgba(0, 104, 255, 0.45)';
        ctx.fill();
        ctx.lineWidth = isIssue ? 2 : 1;
        ctx.strokeStyle = isIssue ? 'rgba(190, 18, 60, 0.9)' : 'rgba(0, 104, 255, 0.85)';
        ctx.stroke();
      }

      const dataUrl = canvas.toDataURL('image/png');
      return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}
