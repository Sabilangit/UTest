import {
  UTEST_ATTRIBUTION,
  buildExecutiveDigest,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
  computeUsabilityMetrics,
  getSusInterpretation,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import type { TaskChartDatum } from '../components/ReportCharts.js';
import {
  fmtDec,
  type AcademicReportMeta,
  type PrintAnalyticsData,
  type PrintReportData,
  type ReportTaskVisual,
} from './academicReportMeta.js';
import {
  renderHeatmapVisualPng,
  renderSusDiagnosticsChartPng,
  renderSusRulerChartPng,
  renderTaskDurationChartPng,
  renderTaskSuccessChartPng,
} from './reportChartImages.js';

function esc(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTaskChartData(data: PrintReportData, digest: ReturnType<typeof buildExecutiveDigest>): TaskChartDatum[] {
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

export async function buildStandaloneSlideDeckHtml(input: {
  data: PrintReportData;
  analytics?: PrintAnalyticsData['analytics'];
  meta: AcademicReportMeta;
  visuals?: ReportTaskVisual[];
}): Promise<string> {
  const { data, analytics, meta, visuals = [] } = input;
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

  const susConverted = data.sus.calculationTable.map((c) => c.convertedScores);
  const susTotals = data.sus.calculationTable.map((c) => c.totalScore);
  const susAdv = computeSusAdvancedStats(susConverted, susTotals);
  const susDiag = computeSusItemDiagnostics(susConverted);
  const digest = buildExecutiveDigest({
    studyTitle: data.study.title,
    participantCount: data.profiles.length,
    metrics,
    tasks: data.tasks,
    susConvertedRows: susConverted,
    avgSusScore: data.sus.avgSusScore,
    issues: data.issues ?? [],
  });

  const taskChartData = buildTaskChartData(data, digest);
  const successChart = renderTaskSuccessChartPng(taskChartData);
  const durationChart = renderTaskDurationChartPng(taskChartData);
  const susRulerChart = data.sus.avgSusScore !== null ? renderSusRulerChartPng(data.sus.avgSusScore) : null;
  const susDiagChart = susDiag.length > 0 && susConverted.length > 0 ? renderSusDiagnosticsChartPng(susDiag) : null;

  const heatmapSlides: { visual: ReportTaskVisual; dataUrl: string }[] = [];
  if (meta.includeHeatmapThumbnails !== false && visuals.length > 0) {
    for (const v of visuals.slice(0, 6)) {
      const rendered = await renderHeatmapVisualPng(v);
      if (rendered) {
        heatmapSlides.push({ visual: v, dataUrl: rendered.dataUrl });
      }
    }
  }

  const verdictColor =
    digest.verdict.status === 'healthy'
      ? '#059669'
      : digest.verdict.status === 'warning'
        ? '#D97706'
        : '#E11D48';
  const verdictBg =
    digest.verdict.status === 'healthy'
      ? '#ECFDF5'
      : digest.verdict.status === 'warning'
        ? '#FFFBEB'
        : '#FFF1F2';

  const ownerLabel = (meta.groupName || meta.institutionLines.split('\n')[0] || '').trim();
  const coverCredit = ownerLabel
    ? `${ownerLabel} · ${UTEST_ATTRIBUTION.footerText}`
    : UTEST_ATTRIBUTION.footerText;
  const slideCreditHtml = `<div class="slide-credit">${esc(UTEST_ATTRIBUTION.footerText)}</div>`;

  const slides: string[] = [];

  // Slide 1: Cover
  slides.push(`
    <section class="slide slide-cover">
      <div class="cover-top">
        <span class="pill-blue">UTEST · USABILITY REPORT DECK</span>
        <span class="muted">${esc(meta.reportDate || new Date().toLocaleDateString('id-ID'))}</span>
      </div>
      <div class="cover-body">
        ${meta.logoDataUrl ? `<img src="${esc(meta.logoDataUrl)}" alt="Logo" class="cover-logo" />` : ''}
        <h1>${esc(data.study.title)}</h1>
        <p class="subtitle">${esc(
          data.study.description?.trim() ||
            `Evaluasi Usability Testing (${data.study.targetType === 'prototype' ? 'Prototype Interaktif' : 'Website Live'}) dan System Usability Scale (SUS)`,
        )}</p>
        <div class="cover-stats">
          <div class="cstat"><div class="cstat-val">${data.profiles.length}</div><div class="cstat-lbl">Responden</div></div>
          <div class="cstat"><div class="cstat-val">${metrics.taskCount}</div><div class="cstat-lbl">Task Skenario</div></div>
          <div class="cstat"><div class="cstat-val">${fmtDec(metrics.learnabilityPct, 1)}%</div><div class="cstat-lbl">Learnability</div></div>
          <div class="cstat"><div class="cstat-val">${data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '—'}</div><div class="cstat-lbl">Skor SUS</div></div>
        </div>
      </div>
      <div class="cover-foot">
        <span>${esc(coverCredit)}</span>
        <span class="screen-only">Gunakan tombol ← / → untuk berpindah slide · Ctrl+P untuk PDF 16:9</span>
      </div>
    </section>
  `);

  // Slide 2: Executive Verdict & Top Findings
  slides.push(`
    <section class="slide">
      <div class="slide-head">
        <div>
          <div class="eyebrow">01 · RINGKASAN EKSEKUTIF</div>
          <h2>Kesimpulan Utama &amp; Metrik Inti</h2>
        </div>
        <span class="verdict-pill" style="background:${verdictBg};color:${verdictColor};border-color:${verdictColor}40">${esc(digest.verdict.badge)}</span>
      </div>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-lbl">Learnability (Success)</div>
          <div class="kpi-val">${fmtDec(metrics.learnabilityPct, 1)}%</div>
          <div class="kpi-sub">95% CI: ${fmtDec(digest.completionCI.lowPct, 1)}% – ${fmtDec(digest.completionCI.highPct, 1)}%</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Efficiency (Waktu)</div>
          <div class="kpi-val">${fmtDec(metrics.efficiencyAvgSec, 1)} dtk</div>
          <div class="kpi-sub">Rata-rata dari ${metrics.attemptedTaskCount} task</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Error Rate</div>
          <div class="kpi-val" style="color:${metrics.errorRatePct > 25 ? '#E11D48' : '#111827'}">${fmtDec(metrics.errorRatePct, 1)}%</div>
          <div class="kpi-sub">${metrics.totalWrongClicks} salah klik · ${metrics.totalRageClicks} rage</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Satisfaction (SUS)</div>
          <div class="kpi-val" style="color:#0068FF">${data.sus.avgSusScore !== null ? fmtDec(data.sus.avgSusScore, 1) : '—'}</div>
          <div class="kpi-sub">${susAdv.cgs ? `CGS ${susAdv.cgs.grade} · Persentil ~${susAdv.cgs.approxPercentile}%` : 'Belum tersedia'}</div>
        </div>
      </div>
      <div class="verdict-box">
        <div class="verdict-title">${esc(digest.verdict.headline)}</div>
        <p>${esc(digest.verdict.summary)}</p>
      </div>
      <div class="findings-list">
        ${digest.topFindings.map((f) => `<div class="finding-item"><span class="dot"></span><span>${esc(f)}</span></div>`).join('')}
      </div>
    </section>
  `);

  // Slide 3: Task Completion Chart
  if (successChart) {
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">02 · PERFORMA TASK</div>
            <h2>Keberhasilan Penyelesaian per Skenario</h2>
          </div>
          <span class="pill-muted">${metrics.totalSuccesses}/${metrics.totalOpportunities} percobaan sukses</span>
        </div>
        <div class="chart-frame">
          <img src="${successChart.dataUrl}" alt="Grafik Keberhasilan Task" />
        </div>
      </section>
    `);
  }

  // Slide 4: Duration & SEQ Chart
  if (durationChart) {
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">03 · EFISIENSI &amp; KEMUDAHAN</div>
            <h2>Waktu Penyelesaian (Mean vs Geometric Mean) &amp; SEQ</h2>
          </div>
          <span class="pill-muted">Skala SEQ 1 (Sangat Sulit) – 7 (Sangat Mudah)</span>
        </div>
        <div class="chart-frame">
          <img src="${durationChart.dataUrl}" alt="Grafik Waktu dan SEQ" />
        </div>
      </section>
    `);
  }

  // Slide 5: Visual Heatmaps (2 per slide)
  for (let i = 0; i < heatmapSlides.length; i += 2) {
    const pair = heatmapSlides.slice(i, i + 2);
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">04 · BUKTI VISUAL HEATMAP</div>
            <h2>Pola Klik &amp; Titik Friksi pada Layar</h2>
          </div>
          <span class="pill-muted">Biru = Klik normal · Merah = Salah / Rage / Dead click</span>
        </div>
        <div class="heatmap-grid ${pair.length === 1 ? 'single' : ''}">
          ${pair
            .map(
              (item) => `
              <div class="heatmap-box">
                <img src="${item.dataUrl}" alt="${esc(item.visual.surfaceLabel)}" />
              </div>`,
            )
            .join('')}
        </div>
      </section>
    `);
  }

  // Slide 6: SUS Overview & Benchmark
  if (data.sus.avgSusScore !== null) {
    const interp = getSusInterpretation(data.sus.avgSusScore);
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">05 · SYSTEM USABILITY SCALE (SUS)</div>
            <h2>Kepuasan Pengguna, Sub-Skala &amp; Reliabilitas</h2>
          </div>
          <span class="pill-blue">Skor ${fmtDec(data.sus.avgSusScore, 1)} · ${esc(interp.acceptability)} (Grade ${interp.grade})</span>
        </div>
        ${susRulerChart ? `<div class="chart-frame compact"><img src="${susRulerChart.dataUrl}" alt="SUS Rating Scale" /></div>` : ''}
        <div class="kpi-grid compact">
          <div class="kpi-card">
            <div class="kpi-lbl">95% CI (Student-t)</div>
            <div class="kpi-val sm">${
              susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
                ? `${fmtDec(susAdv.ci95ClampedLow, 1)} – ${fmtDec(susAdv.ci95ClampedHigh, 1)}`
                : 'n < 2'
            }</div>
            <div class="kpi-sub">Median ${fmtDec(susAdv.descriptive.median, 1)} · SD ±${fmtDec(susAdv.descriptive.sd, 1)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lbl">Sub-Skala Usability</div>
            <div class="kpi-val sm">${susAdv.usabilitySubscale !== null ? fmtDec(susAdv.usabilitySubscale, 1) : '—'}</div>
            <div class="kpi-sub">8 butir (Lewis &amp; Sauro)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lbl">Sub-Skala Learnability</div>
            <div class="kpi-val sm">${susAdv.learnabilitySubscale !== null ? fmtDec(susAdv.learnabilitySubscale, 1) : '—'}</div>
            <div class="kpi-sub">2 butir (Q4 &amp; Q10)</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lbl">Cronbach's Alpha (α)</div>
            <div class="kpi-val sm">${susAdv.cronbachAlpha.alpha !== null ? fmtDec(susAdv.cronbachAlpha.alpha, 3) : 'n < 3'}</div>
            <div class="kpi-sub">${esc(susAdv.cronbachAlpha.interpretation)}</div>
          </div>
        </div>
      </section>
    `);
  }

  // Slide 7: SUS Q1-Q10 Diagnostics Chart
  if (susDiagChart) {
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">06 · DIAGNOSTIK PER BUTIR SUS</div>
            <h2>Pernyataan yang Paling Memengaruhi Kepuasan</h2>
          </div>
          <span class="pill-muted">Ambang target >= 3,0 dari skala 4,0</span>
        </div>
        <div class="chart-frame">
          <img src="${susDiagChart.dataUrl}" alt="Diagnostik Butir SUS" />
        </div>
      </section>
    `);
  }

  // Slide 8: Action Priority Matrix
  if (digest.actionMatrix.length > 0) {
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">07 · MATRIKS PRIORITAS PERBAIKAN</div>
            <h2>Rekomendasi Aksi &amp; Area Tindak Lanjut</h2>
          </div>
          <span class="pill-muted">${digest.actionMatrix.length} rekomendasi teridentifikasi</span>
        </div>
        <table class="action-table">
          <thead>
            <tr>
              <th style="width:120px">Prioritas</th>
              <th>Temuan &amp; Rekomendasi</th>
              <th style="width:90px">Task</th>
              <th style="width:140px">Area / PIC</th>
            </tr>
          </thead>
          <tbody>
            ${digest.actionMatrix
              .slice(0, 7)
              .map((item) => {
                const badgeCls =
                  item.bucket === 'critical_blocker'
                    ? 'sev-crit'
                    : item.bucket === 'high_priority'
                      ? 'sev-high'
                      : 'sev-win';
                return `
                  <tr>
                    <td><span class="sev-badge ${badgeCls}">${esc(item.severityLabel)}</span></td>
                    <td>
                      <div class="act-title">${esc(item.title)}</div>
                      <div class="act-desc">${esc(item.detail)}</div>
                    </td>
                    <td>${esc(item.taskRef)}</td>
                    <td><span class="owner-pill">${esc(item.suggestedOwner)}</span></td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>
    `);
  }

  // Slide 9: Highlight Quotes
  if (digest.quotes.length > 0) {
    slides.push(`
      <section class="slide">
        <div class="slide-head">
          <div>
            <div class="eyebrow">08 · SUARA RESPONDEN</div>
            <h2>Kutipan Utama dari Sesi Pengujian</h2>
          </div>
          <span class="pill-muted">Umpan balik langsung pasca-tugas</span>
        </div>
        <div class="quotes-grid">
          ${digest.quotes
            .slice(0, 6)
            .map(
              (q) => `
              <div class="quote-card quote-${q.sentiment}">
                <p class="quote-text">"${esc(q.text)}"</p>
                <div class="quote-meta">
                  <strong>${esc(q.participantCode)}</strong> · ${esc(q.taskLabel)}
                  ${q.seqScore !== null ? ` · SEQ ${q.seqScore}/7` : ''}
                </div>
              </div>`,
            )
            .join('')}
        </div>
      </section>
    `);
  }

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Slide Presentasi — ${esc(data.study.title)}</title>
<style>
  :root {
    --bg: #F7F8FA;
    --surface: #FFFFFF;
    --border: #E6EAF0;
    --ink: #111827;
    --muted: #64748B;
    --accent: #0068FF;
    --accent-soft: #EBF3FF;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #0F172A;
    color: var(--ink);
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 20px 20px 72px;
  }
  .deck {
    width: 100%;
    max-width: 1200px;
  }
  .slide {
    display: none;
    position: relative;
    background: var(--surface);
    border-radius: 18px;
    aspect-ratio: 16 / 9;
    padding: 40px 48px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
    flex-direction: column;
    gap: 20px;
    overflow: hidden;
  }
  .slide-credit {
    position: absolute;
    bottom: 14px;
    left: 48px;
    right: 48px;
    font-size: 10px;
    color: #94A3B8;
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }
  .slide.active { display: flex; }
  .slide-cover {
    background: radial-gradient(circle at 90% 10%, #EBF3FF 0%, #FFFFFF 55%);
    justify-content: space-between;
  }
  .cover-top, .cover-foot, .slide-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .cover-logo { max-height: 56px; margin-bottom: 14px; object-fit: contain; }
  .cover-body h1 { font-size: 40px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.12; margin-bottom: 12px; }
  .subtitle { font-size: 17px; color: var(--muted); max-width: 780px; line-height: 1.5; }
  .cover-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 28px; }
  .cstat { background: var(--bg); border: 1px solid var(--border); border-radius: 14px; padding: 16px 20px; }
  .cstat-val { font-size: 28px; font-weight: 800; color: var(--ink); font-variant-numeric: tabular-nums; }
  .cstat-lbl { font-size: 12px; color: var(--muted); margin-top: 4px; text-transform: uppercase; letter-spacing: 0.04em; }
  .cover-foot { font-size: 12px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 14px; }
  .eyebrow { font-size: 11px; font-weight: 700; color: var(--accent); letter-spacing: 0.08em; margin-bottom: 4px; }
  h2 { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
  .pill-blue { background: var(--accent-soft); color: var(--accent); font-size: 12px; font-weight: 700; padding: 6px 12px; border-radius: 999px; }
  .pill-muted { background: var(--bg); border: 1px solid var(--border); color: var(--muted); font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 999px; }
  .verdict-pill { border: 1px solid; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 999px; }
  .muted { color: var(--muted); font-size: 13px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .kpi-card { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .kpi-lbl { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; }
  .kpi-val { font-size: 26px; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi-val.sm { font-size: 20px; }
  .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 4px; font-variant-numeric: tabular-nums; }
  .verdict-box { background: #F8FAFC; border-left: 4px solid var(--accent); border-radius: 10px; padding: 14px 18px; }
  .verdict-title { font-size: 15px; font-weight: 700; margin-bottom: 4px; }
  .verdict-box p { font-size: 13px; color: #334155; line-height: 1.5; }
  .findings-list { display: flex; flex-direction: column; gap: 8px; }
  .finding-item { display: flex; align-items: flex-start; gap: 10px; font-size: 13px; line-height: 1.45; color: #1E293B; }
  .finding-item .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); margin-top: 6px; flex-shrink: 0; }
  .chart-frame { flex: 1; display: flex; align-items: center; justify-content: center; background: var(--bg); border: 1px solid var(--border); border-radius: 14px; padding: 14px; overflow: hidden; }
  .chart-frame.compact { max-height: 270px; }
  .chart-frame img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .heatmap-grid { flex: 1; display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; overflow: hidden; }
  .heatmap-grid.single { grid-template-columns: 1fr; }
  .heatmap-box { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; padding: 10px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .heatmap-box img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .action-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .action-table th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: var(--bg); padding: 9px 12px; border-bottom: 1px solid var(--border); }
  .action-table td { padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .act-title { font-weight: 700; color: var(--ink); }
  .act-desc { font-size: 11.5px; color: var(--muted); margin-top: 2px; line-height: 1.4; }
  .sev-badge { display: inline-block; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 6px; white-space: nowrap; }
  .sev-crit { background: #FFE4E6; color: #BE123C; }
  .sev-high { background: #FEF3C7; color: #B45309; }
  .sev-win { background: #ECFDF5; color: #047857; }
  .owner-pill { display: inline-block; font-size: 11px; font-weight: 600; background: var(--bg); border: 1px solid var(--border); padding: 3px 8px; border-radius: 6px; color: #334155; }
  .quotes-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; flex: 1; align-content: start; }
  .quote-card { background: var(--bg); border: 1px solid var(--border); border-left: 4px solid var(--muted); border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
  .quote-friction { border-left-color: #E11D48; }
  .quote-positive { border-left-color: #059669; }
  .quote-text { font-size: 13px; line-height: 1.5; color: var(--ink); font-style: italic; }
  .quote-meta { font-size: 11px; color: var(--muted); }
  .controls {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(15, 23, 42, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(8px);
    padding: 8px 14px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    gap: 12px;
    color: #F8FAFC;
    font-size: 13px;
  }
  .controls button {
    background: rgba(255, 255, 255, 0.12);
    border: none;
    color: #FFFFFF;
    padding: 6px 12px;
    border-radius: 999px;
    cursor: pointer;
    font-weight: 600;
    font-size: 12px;
  }
  .controls button:hover { background: #0068FF; }
  @media print {
    @page { size: 13.333in 7.5in; margin: 0; }
    body { background: #FFFFFF; padding: 0; display: block; }
    .deck { max-width: none; }
    .slide { display: flex !important; border-radius: 0; box-shadow: none; width: 13.333in; height: 7.5in; page-break-after: always; break-after: page; }
    .controls, .screen-only { display: none !important; }
  }
</style>
</head>
<body>
  <div class="deck" id="deck">
    ${slides.map((s, idx) => (idx === 0 ? s : s.replace('</section>', `${slideCreditHtml}\n    </section>`))).join('\n')}
  </div>
  <div class="controls">
    <button type="button" id="prevBtn">← Sebelumnya</button>
    <span id="counter">1 / ${slides.length}</span>
    <button type="button" id="nextBtn">Selanjutnya →</button>
    <button type="button" id="printBtn">Cetak / PDF 16:9</button>
  </div>
  <script>
    (function(){
      var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
      var idx = 0;
      var counter = document.getElementById('counter');
      function show(n) {
        idx = Math.max(0, Math.min(slides.length - 1, n));
        slides.forEach(function(s, i){ s.classList.toggle('active', i === idx); });
        counter.textContent = (idx + 1) + ' / ' + slides.length;
      }
      document.getElementById('prevBtn').onclick = function(){ show(idx - 1); };
      document.getElementById('nextBtn').onclick = function(){ show(idx + 1); };
      document.getElementById('printBtn').onclick = function(){ window.print(); };
      document.addEventListener('keydown', function(e){
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); show(idx + 1); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(idx - 1); }
        else if (e.key === 'Home') { show(0); }
        else if (e.key === 'End') { show(slides.length - 1); }
      });
      show(0);
    })();
  </script>
</body>
</html>`;
}
