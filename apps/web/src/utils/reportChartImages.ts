import {
  SUS_ADJECTIVE_RANGES,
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

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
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

export function renderTaskSuccessChartPng(tasks: TaskChartDatum[]): RenderedChartPng | null {
  if (tasks.length === 0) return null;
  const width = 960;
  const rowH = 54;
  const height = Math.max(180, 96 + tasks.length * rowH);
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  // Header & Legend
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Inter, Arial, sans-serif';
  ctx.fillText('Tingkat Keberhasilan per Task', 28, 36);

  const legendItems = [
    { label: 'Sukses Murni', color: '#059669' },
    { label: 'Sukses + Petunjuk', color: '#F59E0B' },
    { label: 'Gagal / Drop-off', color: '#E11D48' },
  ];
  let lx = width - 410;
  ctx.font = '14px Inter, Arial, sans-serif';
  for (const item of legendItems) {
    ctx.fillStyle = item.color;
    ctx.fillRect(lx, 23, 12, 12);
    ctx.fillStyle = '#4B5563';
    ctx.fillText(item.label, lx + 18, 34);
    lx += ctx.measureText(item.label).width + 38;
  }

  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(28, 52);
  ctx.lineTo(width - 28, 52);
  ctx.stroke();

  let y = 76;
  const barX = 28;
  const barW = width - 56;
  for (const t of tasks) {
    const total = Math.max(1, t.totalAttempts);
    const uPct = t.totalAttempts > 0 ? Math.round((t.unassistedSuccess / total) * 100) : 0;
    const aPct = t.totalAttempts > 0 ? Math.round((t.assistedSuccess / total) * 100) : 0;
    const fPct = t.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(truncateText(ctx, `Task ${t.orderIndex}: ${t.title}`, 520), barX, y);

    const summary = `Murni ${uPct}% · Hint ${aPct}% · Gagal ${fPct}% (${t.unassistedSuccess + t.assistedSuccess}/${t.totalAttempts})`;
    ctx.fillStyle = '#4B5563';
    ctx.font = '13px Inter, Arial, sans-serif';
    const sw = ctx.measureText(summary).width;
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
      ctx.fillStyle = '#059669';
      ctx.fillRect(cx, by, uW, bh);
      cx += uW;
    }
    if (aW > 0) {
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(cx, by, aW, bh);
      cx += aW;
    }
    if (fW > 0) {
      ctx.fillStyle = '#E11D48';
      ctx.fillRect(cx, by, fW, bh);
    }

    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderTaskDurationChartPng(tasks: TaskChartDatum[]): RenderedChartPng | null {
  if (tasks.length === 0) return null;
  const width = 960;
  const rowH = 54;
  const height = Math.max(180, 96 + tasks.length * rowH);
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const maxDur = Math.max(1, ...tasks.map((t) => t.avgDurationSec));

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Inter, Arial, sans-serif';
  ctx.fillText('Perbandingan Waktu Penyelesaian & Skor SEQ per Task', 28, 36);

  ctx.fillStyle = '#0068FF';
  ctx.fillRect(width - 330, 23, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.font = '14px Inter, Arial, sans-serif';
  ctx.fillText('Mean (dtk)', width - 312, 34);
  ctx.fillStyle = '#93C5FD';
  ctx.fillRect(width - 210, 23, 12, 12);
  ctx.fillStyle = '#4B5563';
  ctx.fillText('Geometric Mean', width - 192, 34);

  ctx.strokeStyle = '#E5E7EB';
  ctx.beginPath();
  ctx.moveTo(28, 52);
  ctx.lineTo(width - 28, 52);
  ctx.stroke();

  let y = 76;
  const barX = 28;
  const barW = width - 56;
  for (const t of tasks) {
    const geo = t.geometricMeanSec ?? t.medianDurationSec ?? null;
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(truncateText(ctx, `Task ${t.orderIndex}: ${t.title}`, 520), barX, y);

    const meta = `${t.avgDurationSec.toFixed(1).replace('.', ',')} dtk${
      geo !== null ? ` · Geo ${geo.toFixed(1).replace('.', ',')} dtk` : ''
    } · SEQ ${t.avgSeqScore !== null ? `${t.avgSeqScore.toFixed(1).replace('.', ',')}/7` : '-'}`;
    ctx.fillStyle = '#4B5563';
    ctx.font = '13px Inter, Arial, sans-serif';
    const mw = ctx.measureText(meta).width;
    ctx.fillText(meta, width - 28 - mw, y);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y + 9, barW, 11);
    ctx.fillStyle = '#0068FF';
    ctx.fillRect(barX, y + 9, Math.min(barW, (t.avgDurationSec / maxDur) * barW), 11);

    if (geo !== null) {
      ctx.fillStyle = '#F3F4F6';
      ctx.fillRect(barX, y + 23, barW, 7);
      ctx.fillStyle = '#93C5FD';
      ctx.fillRect(barX, y + 23, Math.min(barW, (geo / maxDur) * barW), 7);
    }

    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderSusDiagnosticsChartPng(
  diagnostics: SusItemDiagnostic[],
): RenderedChartPng | null {
  if (diagnostics.length === 0) return null;
  const width = 960;
  const rowH = 34;
  const height = 96 + diagnostics.length * rowH;
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Inter, Arial, sans-serif';
  ctx.fillText('Diagnostik Kontribusi per Butir SUS (Q1–Q10, Skala 0–4)', 28, 36);

  ctx.strokeStyle = '#E5E7EB';
  ctx.beginPath();
  ctx.moveTo(28, 52);
  ctx.lineTo(width - 28, 52);
  ctx.stroke();

  const barX = 98;
  const barW = width - 190;
  let y = 76;
  for (const d of diagnostics) {
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`${d.code} (${d.polarity === 'positive' ? '+' : '-'})`, 28, y + 14);

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(barX, y, barW, 20);
    ctx.fillStyle = d.isWeakest ? '#E11D48' : d.avgConverted >= 3.0 ? '#059669' : '#F59E0B';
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

    ctx.fillStyle = d.isWeakest ? '#BE123C' : '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    ctx.fillText(d.avgConverted.toFixed(2).replace('.', ','), barX + barW + 14, y + 15);
    y += rowH;
  }

  const dataUrl = canvas.toDataURL('image/png');
  return { bytes: dataUrlToBytes(dataUrl), width, height, dataUrl };
}

export function renderSusRulerChartPng(avgSusScore: number | null): RenderedChartPng | null {
  const width = 960;
  const height = 250;
  const pack = createCanvas(width, height);
  if (!pack) return null;
  const { canvas, ctx } = pack;

  const left = 160;
  const chartW = width - 195;

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 18px Inter, Arial, sans-serif';
  ctx.fillText('Skala Interpretasi Skor SUS (Bangor et al.)', 28, 32);

  // Acceptability bar
  ctx.font = 'bold 12px Inter, Arial, sans-serif';
  ctx.fillStyle = '#4B5563';
  ctx.fillText('ACCEPTABILITY', 28, 72);

  const accSegments = [
    { label: 'NOT ACCEPTABLE', min: 0, max: 50, bg: '#FEE2E2', fg: '#991B1B' },
    { label: 'MARGINAL', min: 50, max: 70, bg: '#FEF3C7', fg: '#92400E' },
    { label: 'ACCEPTABLE', min: 70, max: 100, bg: '#D1FAE5', fg: '#065F46' },
  ];
  for (const seg of accSegments) {
    const sx = left + (seg.min / 100) * chartW;
    const sw = ((seg.max - seg.min) / 100) * chartW;
    ctx.fillStyle = seg.bg;
    ctx.fillRect(sx, 50, sw, 32);
    ctx.strokeStyle = '#9CA3AF';
    ctx.strokeRect(sx, 50, sw, 32);
    ctx.fillStyle = seg.fg;
    ctx.font = 'bold 12px Inter, Arial, sans-serif';
    const tw = ctx.measureText(seg.label).width;
    ctx.fillText(seg.label, sx + sw / 2 - tw / 2, 70);
  }

  // Grade scale
  ctx.fillStyle = '#4B5563';
  ctx.font = 'bold 12px Inter, Arial, sans-serif';
  ctx.fillText('GRADE SCALE', 28, 118);
  const grades = [
    { g: 'F', min: 0, max: 25 },
    { g: 'D', min: 25, max: 51 },
    { g: 'C', min: 51, max: 68 },
    { g: 'B', min: 68, max: 80.3 },
    { g: 'A', min: 80.3, max: 100 },
  ];
  for (const gr of grades) {
    const gx = left + (gr.min / 100) * chartW;
    const gw = ((gr.max - gr.min) / 100) * chartW;
    ctx.fillStyle = '#F9FAFB';
    ctx.fillRect(gx, 96, gw, 30);
    ctx.strokeStyle = '#9CA3AF';
    ctx.strokeRect(gx, 96, gw, 30);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px Inter, Arial, sans-serif';
    const tw = ctx.measureText(gr.g).width;
    ctx.fillText(gr.g, gx + gw / 2 - tw / 2, 116);
  }

  // Adjective scale
  ctx.fillStyle = '#4B5563';
  ctx.font = 'bold 12px Inter, Arial, sans-serif';
  ctx.fillText('ADJECTIVE', 28, 164);
  for (const adj of SUS_ADJECTIVE_RANGES) {
    const ax = left + (adj.min / 100) * chartW;
    const aw = ((adj.max - adj.min) / 100) * chartW;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ax, 140, aw, 34);
    ctx.strokeStyle = '#9CA3AF';
    ctx.strokeRect(ax, 140, aw, 34);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 11px Inter, Arial, sans-serif';
    const txt = adj.lines.join(' ');
    const tw = ctx.measureText(txt).width;
    ctx.fillText(txt, ax + aw / 2 - tw / 2, 161);
  }

  // Ruler ticks 0..100
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(left, 192);
  ctx.lineTo(left + chartW, 192);
  ctx.stroke();
  ctx.font = '12px Inter, Arial, sans-serif';
  ctx.fillStyle = '#374151';
  for (let tick = 0; tick <= 100; tick += 10) {
    const tx = left + (tick / 100) * chartW;
    ctx.beginPath();
    ctx.moveTo(tx, 187);
    ctx.lineTo(tx, 197);
    ctx.stroke();
    const s = String(tick);
    ctx.fillText(s, tx - ctx.measureText(s).width / 2, 214);
  }

  // Score marker pin
  if (avgSusScore !== null && Number.isFinite(avgSusScore)) {
    const clamped = Math.max(0, Math.min(100, avgSusScore));
    const mx = left + (clamped / 100) * chartW;
    ctx.strokeStyle = '#0068FF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mx, 44);
    ctx.lineTo(mx, 194);
    ctx.stroke();

    ctx.fillStyle = '#0068FF';
    ctx.beginPath();
    ctx.arc(mx, 44, 6, 0, Math.PI * 2);
    ctx.fill();

    const pill = `Skor SUS: ${clamped.toFixed(1).replace('.', ',')}`;
    ctx.font = 'bold 13px Inter, Arial, sans-serif';
    const pw = ctx.measureText(pill).width + 18;
    const px = Math.max(left, Math.min(left + chartW - pw, mx - pw / 2));
    ctx.fillStyle = '#0068FF';
    ctx.fillRect(px, 222, pw, 22);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(pill, px + 9, 237);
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
      const ratio = Math.min(maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight), 1);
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
        truncateText(ctx, `Task ${visual.orderIndex}: ${visual.title} — ${visual.surfaceLabel}`, width - 160),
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
