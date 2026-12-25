import { useMemo, useState } from 'react';
import { Copy, Download, Info, ShieldCheck, Trash2 } from 'lucide-react';
import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  computeSusAdvancedStats,
  computeSusItemDiagnostics,
  type ProfileFieldDef,
  type SurveyQuestionType,
  type SusInterpretation,
} from '@utest/shared';
import { copyTableToClipboard } from '../utils/copyTable.js';
import { CollapsibleSection } from './CollapsibleSection.js';
import { MazeBlockIcon, MazeStatTile } from './maze/index.js';
import { SessionStatusBadge, ViewportBadge } from './StatusBadge.js';
import { SusRatingRuler } from './SusRatingRuler.js';
import { SusRadialGauge } from './analytics/SusRadialGauge.js';
import type { DeleteSessionRequest } from './TaskReportTables.js';
import { useToast } from './ToastProvider.js';
import { Button, buttonClasses } from './ui/index.js';

export interface CustomSurveySummary {
  questionId: string;
  orderIndex: number;
  questionType: SurveyQuestionType;
  prompt: string;
  options: string[];
  responseCount: number;
  avgScale: number | null;
  distribution: { label: string; count: number; pct: number }[];
  responses: { sessionId: string; participantCode: string; answerValue: string }[];
}

export interface SusAndProfileProps {
  studyId: string;
  profileFields: ProfileFieldDef[];
  profiles: {
    sessionId: string;
    participantCode: string;
    participantName: string;
    viewportBucket: string;
    status: string;
    profile: Record<string, string>;
  }[];
  sus: {
    rawTable: {
      sessionId: string;
      participantCode: string;
      answers: number[];
    }[];
    calculationTable: {
      sessionId: string;
      participantCode: string;
      convertedScores: number[];
      rawSum: number;
      totalScore: number;
      grade: string;
      adjective: string;
      acceptability: string;
    }[];
    avgSusScore: number | null;
    interpretation: SusInterpretation | null;
  };
  customSurvey?: CustomSurveySummary[];
  segQuery?: string;
  onSelectRespondent?: (sessionId: string) => void;
  onRequestDeleteSession?: (target: DeleteSessionRequest) => void;
}

function susScoreTint(score: number): string {
  if (score > 70) {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  if (score >= 50) {
    return 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300';
  }
  return 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300';
}

export function SusReportTables({
  studyId,
  profileFields,
  profiles,
  sus,
  customSurvey = [],
  segQuery = '',
  onSelectRespondent,
  onRequestDeleteSession,
}: SusAndProfileProps) {
  const { toast } = useToast();
  const [showRaw, setShowRaw] = useState(true);
  const nameBySessionId = new Map(profiles.map((p) => [p.sessionId, p.participantName]));
  const convertedRows = useMemo(
    () => sus.calculationTable.map((c) => c.convertedScores),
    [sus.calculationTable],
  );
  const totalScores = useMemo(
    () => sus.calculationTable.map((c) => c.totalScore),
    [sus.calculationTable],
  );
  const susDiagnostics = computeSusItemDiagnostics(convertedRows);
  const susAdv = useMemo(
    () => computeSusAdvancedStats(convertedRows, totalScores),
    [convertedRows, totalScores],
  );
  const extraQuery = segQuery.replace(/^\?/, '');
  const csvHref = (type: 'sus_raw' | 'sus_calc' | 'profiles') =>
    `/api/studies/${studyId}/export.csv?type=${type}${extraQuery ? `&${extraQuery}` : ''}`;

  const avgRawPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (sus.rawTable.length === 0) return 0;
    const sum = sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return Math.round((sum / sus.rawTable.length) * 10) / 10;
  });

  const gradeBuckets = (['A', 'B', 'C', 'D', 'F'] as const).map((grade) => {
    const count = sus.calculationTable.filter((row) => row.grade === grade).length;
    const total = sus.calculationTable.length;
    return {
      grade,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
      barCls:
        grade === 'A' || grade === 'B'
          ? 'bg-emerald-600 dark:bg-emerald-400'
          : grade === 'C' || grade === 'D'
            ? 'bg-amber-400'
            : 'bg-rose-500',
    };
  });
  const maxGradeCount = Math.max(1, ...gradeBuckets.map((b) => b.count));

  return (
    <div className="space-y-5">
      {/* SUS Score Card + Benchmark Scale (Maze Block Header style) */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <MazeBlockIcon kind="survey" size="lg" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-mz-ink tracking-tight leading-snug">
                SUS & Profil Responden
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                {sus.interpretation ? (
                  <>
                    <span className="px-2 py-0.5 rounded-full border border-mz-border bg-mz-tile font-medium text-mz-ink">
                      Grade {sus.interpretation.grade}
                    </span>
                    <span className="px-2 py-0.5 rounded-full border border-mz-border bg-mz-tile font-medium text-mz-ink">
                      {sus.interpretation.adjective}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border font-medium ${
                        sus.interpretation.acceptability === 'Acceptable'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                          : sus.interpretation.acceptability === 'Marginal'
                            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      }`}
                    >
                      {sus.interpretation.acceptability}
                    </span>
                  </>
                ) : (
                  <span className="text-mz-muted">System Usability Scale (10 Butir Baku)</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 shrink-0">
            <MazeStatTile
              value={sus.avgSusScore !== null ? sus.avgSusScore.toFixed(1) : '—'}
              label="Avg. SUS"
              tone={
                sus.avgSusScore === null
                  ? 'default'
                  : sus.avgSusScore > 70
                    ? 'emerald'
                    : sus.avgSusScore >= 50
                      ? 'amber'
                      : 'rose'
              }
            />
            <MazeStatTile value={sus.rawTable.length} label="Responses" />
          </div>
        </div>

        {/* Visual SUS Summary: Radial Gauge + Grade Distribution Histogram */}
        {sus.calculationTable.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
            <div className="md:col-span-5 rounded-xl border border-mz-border bg-mz-tile/45 p-4 flex items-center justify-center">
              <SusRadialGauge
                score={sus.avgSusScore}
                interpretation={sus.interpretation}
                size="md"
              />
            </div>

            <div className="md:col-span-7 rounded-xl border border-mz-border bg-mz-tile/45 p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-mz-ink">
                  Distribusi Grade Responden (Bangor A–F)
                </span>
                <span className="text-[11px] text-mz-muted tabular-nums">
                  {sus.calculationTable.length} responden
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2.5 items-end h-28 pt-2">
                {gradeBuckets.map((b) => {
                  const barHeightPct =
                    b.count > 0 ? Math.max(12, Math.round((b.count / maxGradeCount) * 100)) : 4;
                  return (
                    <div
                      key={b.grade}
                      className="flex flex-col items-center gap-1.5 h-full justify-end"
                      title={`Grade ${b.grade}: ${b.count} responden (${b.pct}%)`}
                    >
                      <span className="text-[11px] font-semibold text-mz-ink tabular-nums">
                        {b.count}
                      </span>
                      <div className="w-full max-w-[44px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-lg transition-[height] duration-300 ${
                            b.count > 0 ? b.barCls : 'bg-mz-border/60'
                          }`}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      </div>
                      <div className="text-center leading-tight">
                        <div className="text-xs font-bold text-mz-ink">{b.grade}</div>
                        <div className="text-[10px] text-mz-muted tabular-nums">{b.pct}%</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Benchmark Scale 0-100 (3-tier Bangor ruler aligned to sus.ts) */}
        <div className="pt-2">
          <SusRatingRuler score={sus.avgSusScore} variant="semantic" />
        </div>

        {/* Live Advanced SUS Statistics (Sauro-Lewis CGS, Subscales, 95% CI & Cronbach's Alpha) */}
        {sus.calculationTable.length > 0 && (
          <div className="space-y-3 pt-1">
            {sus.calculationTable.length < 5 && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-[11px] text-amber-900 dark:text-amber-200">
                <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Sampel SUS masih kecil (n = {sus.calculationTable.length}). Interval kepercayaan 95% dan reliabilitas Cronbach&apos;s Alpha lebih akurat mulai n ≥ 5.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs tabular-nums">
              <div className="rounded-xl border border-mz-border bg-mz-tile/45 p-3 space-y-0.5">
                <div className="text-[11px] text-mz-muted">Sauro-Lewis CGS</div>
                <div className="text-base font-bold text-mz-ink">
                  {susAdv.cgs ? `Grade ${susAdv.cgs.grade}` : '—'}
                </div>
                <div className="text-[11px] text-mz-muted">
                  {susAdv.cgs ? `Persentil ~${susAdv.cgs.approxPercentile}% (${susAdv.cgs.percentileRange})` : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-mz-border bg-mz-tile/45 p-3 space-y-0.5">
                <div className="text-[11px] text-mz-muted">95% CI &amp; Sebaran</div>
                <div className="text-base font-bold text-mz-ink">
                  {susAdv.ci95ClampedLow !== null && susAdv.ci95ClampedHigh !== null
                    ? `${susAdv.ci95ClampedLow} – ${susAdv.ci95ClampedHigh}`
                    : `Median ${susAdv.descriptive.median}`}
                </div>
                <div className="text-[11px] text-mz-muted">
                  Median {susAdv.descriptive.median} · SD {susAdv.descriptive.sd}
                </div>
              </div>

              <div className="rounded-xl border border-mz-border bg-mz-tile/45 p-3 space-y-0.5">
                <div className="text-[11px] text-mz-muted">Delta vs Benchmark 68</div>
                <div
                  className={`text-base font-bold ${
                    susAdv.benchmark68Delta !== null && susAdv.benchmark68Delta >= 0
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {susAdv.benchmark68Delta !== null
                    ? `${susAdv.benchmark68Delta >= 0 ? '+' : ''}${susAdv.benchmark68Delta}`
                    : '—'}
                </div>
                <div className="text-[11px] text-mz-muted">
                  {susAdv.aboveBenchmark68 ? 'Di atas rata-rata industri' : 'Di bawah rata-rata industri'}
                </div>
              </div>

              <div
                title={susAdv.cronbachAlpha.note}
                className="rounded-xl border border-mz-border bg-mz-tile/45 p-3 space-y-0.5"
              >
                <div className="text-[11px] text-mz-muted inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  Cronbach&apos;s Alpha
                </div>
                <div className="text-base font-bold text-mz-ink">
                  {susAdv.cronbachAlpha.alpha !== null ? `α = ${susAdv.cronbachAlpha.alpha.toFixed(2)}` : '—'}
                </div>
                <div
                  className={`text-[11px] ${
                    susAdv.cronbachAlpha.alpha === null
                      ? 'text-mz-muted'
                      : susAdv.cronbachAlpha.isReliable
                        ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                        : 'text-amber-700 dark:text-amber-300 font-medium'
                  }`}
                >
                  {susAdv.cronbachAlpha.interpretation}
                </div>
              </div>
            </div>

            {/* Lewis & Sauro 2-Factor Subscales */}
            {(susAdv.usabilitySubscale !== null || susAdv.learnabilitySubscale !== null) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-mz-border bg-mz-tile/35 p-3.5 text-xs tabular-nums">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-mz-ink">Sub-skala Usability (8 butir)</span>
                    <span className="font-bold text-mz-ink">
                      {susAdv.usabilitySubscale !== null ? susAdv.usabilitySubscale.toFixed(1) : '—'} / 100
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-mz-tile overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        (susAdv.usabilitySubscale ?? 0) > 70
                          ? 'bg-emerald-600 dark:bg-emerald-400'
                          : (susAdv.usabilitySubscale ?? 0) >= 50
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, susAdv.usabilitySubscale ?? 0))}%` }}
                    />
                  </div>
                  <div className="text-[10.5px] text-mz-muted">Q1, Q2, Q3, Q5, Q6, Q7, Q8, Q9</div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-mz-ink">Sub-skala Learnability (2 butir)</span>
                    <span className="font-bold text-mz-ink">
                      {susAdv.learnabilitySubscale !== null ? susAdv.learnabilitySubscale.toFixed(1) : '—'} / 100
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-mz-tile overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        (susAdv.learnabilitySubscale ?? 0) > 70
                          ? 'bg-emerald-600 dark:bg-emerald-400'
                          : (susAdv.learnabilitySubscale ?? 0) >= 50
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, susAdv.learnabilitySubscale ?? 0))}%` }}
                    />
                  </div>
                  <div className="text-[10.5px] text-mz-muted">Q4 &amp; Q10 (kemudahan dipelajari awal)</div>
                </div>
              </div>
            )}
          </div>
        )}

        <CollapsibleSection title="Referensi Skala Likert, Butir SUS & Grade" badge="Acuan">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-ios-ink">Skala Likert</div>
              <table className="w-full border border-ios-sep border-collapse tabular-nums">
                <thead className="bg-ios-fill-secondary">
                  <tr>
                    <th className="border border-ios-sep px-2.5 py-1 text-left">Skor</th>
                    <th className="border border-ios-sep px-2.5 py-1 text-left">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {SUS_LIKERT_SCALE.map((item) => (
                    <tr key={item.score}>
                      <td className="border border-ios-sep px-2.5 py-1 font-medium">{item.score}</td>
                      <td className="border border-ios-sep px-2.5 py-1">{item.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-ios-ink">Rentang Grade SUS (Bangor et al.)</div>
              <table className="w-full border border-ios-sep border-collapse tabular-nums">
                <thead className="bg-ios-fill-secondary">
                  <tr>
                    <th className="border border-ios-sep px-2.5 py-1 text-left">Grade</th>
                    <th className="border border-ios-sep px-2.5 py-1 text-left">Rentang Skor</th>
                  </tr>
                </thead>
                <tbody>
                  {SUS_GRADE_RANGES.map((g) => (
                    <tr key={g.grade}>
                      <td className="border border-ios-sep px-2.5 py-1 font-semibold">{g.grade}</td>
                      <td className="border border-ios-sep px-2.5 py-1">{g.rangeLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="mt-4 space-y-1.5 text-xs">
            <div className="font-semibold text-ios-ink">
              Daftar 10 Pernyataan SUS (Ganjil: x - 1, Genap: 5 - x, Total × 2,5)
            </div>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-ios-secondary">
              {SUS_QUESTIONS_ID.map((q) => (
                <li key={q.code}>
                  <strong className="font-mono text-ios-ink">{q.code}</strong>{' '}
                  {q.polarity === 'negative' ? '(R) ' : ''}
                  {q.text}
                </li>
              ))}
            </ul>
          </div>
        </CollapsibleSection>
      </div>

      {/* Per-Item SUS Diagnostics (Q1-Q10) */}
      {sus.calculationTable.length > 0 && (
        <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-mz-ink">
                Diagnostik per Butir SUS (Q1–Q10)
              </h3>
              <p className="text-[11px] text-mz-muted mt-0.5">
                Garis putus menandai target sehat ≥ 3.0 / 4.0 · Butir terlemah ditandai otomatis.
              </p>
            </div>
            <span className="text-[11px] text-mz-muted tabular-nums">
              Skala terkonversi 0.0 – 4.0
            </span>
          </div>

          <div className="space-y-2.5">
            {susDiagnostics.map((item) => {
              const barCls =
                item.avgConverted >= 3.0
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : item.avgConverted >= 2.0
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
              return (
                <div
                  key={item.code}
                  className={`space-y-1.5 text-xs rounded-lg px-2.5 py-2 border ${
                    item.isWeakest
                      ? 'bg-rose-50/45 dark:bg-rose-500/5 border-rose-200/80 dark:border-rose-500/25'
                      : 'border-transparent'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-mz-ink shrink-0">
                        {item.code}
                      </span>
                      <span
                        title={
                          item.polarity === 'positive'
                            ? 'Pernyataan positif'
                            : 'Pernyataan negatif'
                        }
                        className="px-1.5 py-0.5 rounded-md text-[11px] font-mono border border-mz-border bg-mz-tile text-mz-muted shrink-0"
                      >
                        {item.polarity === 'positive' ? '+' : '-'}
                      </span>
                      <span className="text-mz-ink truncate">{item.text}</span>
                      {item.isWeakest && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 shrink-0">
                          Prioritas Perbaikan
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-mz-ink tabular-nums shrink-0">
                      {item.avgConverted.toFixed(1)} / 4.0
                    </span>
                  </div>
                  <div className="relative h-2 w-full bg-mz-tile rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${barCls}`}
                      style={{ width: `${item.scorePct}%` }}
                    />
                    <span
                      aria-hidden="true"
                      title="Target sehat: 3.0 / 4.0"
                      className="absolute top-0 bottom-0 left-[75%] border-l border-dashed border-mz-ink/40"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Raw SUS Table */}
      <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
        <div className="px-4 py-3 border-b border-ios-sep flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ios-ink">Tabel Skor Mentah SUS (Q1-Q10)</h3>
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="xs" onClick={() => setShowRaw((v) => !v)}>
              {showRaw ? 'Sembunyikan Q1-Q10' : 'Lihat Q1-Q10'}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={async () => {
                await copyTableToClipboard(
                  ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
                  sus.rawTable.map((r) => [r.participantCode, ...r.answers]),
                );
                toast('Tabel skor mentah SUS disalin');
              }}
            >
              <Copy className="w-3 h-3" aria-hidden="true" />
              Salin Tabel
            </Button>
            <a
              href={csvHref('sus_raw')}
              className={buttonClasses({ variant: 'secondary', size: 'xs' })}
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              CSV
            </a>
          </div>
        </div>

        {showRaw && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="sticky left-0 z-10 bg-mz-tile border-r border-mz-border px-3 py-2.5 font-semibold">
                    Responden
                  </th>
                  {Array.from({ length: 10 }, (_, i) => (
                    <th key={i} className="px-3 py-2.5 text-center font-semibold">
                      Q{i + 1}
                    </th>
                  ))}
                  {onRequestDeleteSession && (
                    <th className="px-3 py-2.5 font-semibold text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-ios-sep">
                {sus.rawTable.length === 0 ? (
                  <tr>
                    <td
                      colSpan={onRequestDeleteSession ? 12 : 11}
                      className="px-4 py-6 text-center text-ios-secondary"
                    >
                      Belum ada jawaban SUS dari responden.
                    </td>
                  </tr>
                ) : (
                  sus.rawTable.map((r) => (
                    <tr key={r.sessionId} className="group hover:bg-ios-fill-secondary">
                      <td className="sticky left-0 z-10 bg-ios-surface group-hover:bg-ios-fill-secondary border-r border-ios-sep px-3 py-2 font-semibold text-ios-ink transition-colors">
                        {onSelectRespondent ? (
                          <button
                            type="button"
                            onClick={() => onSelectRespondent(r.sessionId)}
                            className="hover:text-mz-accent hover:underline cursor-pointer"
                          >
                            {r.participantCode}
                          </button>
                        ) : (
                          r.participantCode
                        )}
                      </td>
                      {r.answers.map((ans, idx) => (
                        <td key={idx} className="px-3 py-2 text-center text-ios-ink">
                          {ans}
                        </td>
                      ))}
                      {onRequestDeleteSession && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onRequestDeleteSession({
                                sessionId: r.sessionId,
                                participantCode: r.participantCode,
                                participantName: nameBySessionId.get(r.sessionId),
                              })
                            }
                            aria-label={`Hapus sesi ${r.participantCode}`}
                            title={`Hapus sesi ${r.participantCode}`}
                            className="ios-touch-target inline-flex items-center justify-center p-1.5 rounded-lg border border-transparent text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
                {sus.rawTable.length > 0 && (
                  <tr className="bg-ios-fill-secondary font-semibold border-t-2 border-ios-sep text-ios-ink">
                    <td className="sticky left-0 z-10 bg-ios-surface border-r border-ios-sep px-3 py-2">
                      Rata-rata
                    </td>
                    {avgRawPerQ.map((avg, idx) => (
                      <td key={idx} className="px-3 py-2 text-center">
                        {avg}
                      </td>
                    ))}
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2 text-right text-ios-secondary">-</td>
                    )}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SUS Calculation Table */}
      <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
        <div className="px-4 py-3 border-b border-ios-sep flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ios-ink">Tabel Perhitungan SUS</h3>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={async () => {
                await copyTableToClipboard(
                  [
                    'Responden',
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
                    'Jumlah',
                    'Skor SUS',
                    'Kategori',
                  ],
                  sus.calculationTable.map((c) => [
                    c.participantCode,
                    ...c.convertedScores,
                    c.rawSum,
                    c.totalScore,
                    c.acceptability,
                  ]),
                );
                toast('Tabel perhitungan SUS disalin');
              }}
            >
              <Copy className="w-3 h-3" aria-hidden="true" />
              Salin Tabel
            </Button>
            <a
              href={csvHref('sus_calc')}
              className={buttonClasses({ variant: 'secondary', size: 'xs' })}
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse tabular-nums">
            <thead className="bg-ios-fill-secondary text-ios-secondary border-b border-ios-sep">
              <tr>
                <th className="sticky left-0 z-10 bg-ios-surface border-r border-ios-sep px-3 py-2 font-medium">
                  Responden
                </th>
                {Array.from({ length: 10 }, (_, i) => (
                  <th key={i} className="px-2.5 py-2 text-center font-medium">
                    C{i + 1}
                  </th>
                ))}
                <th className="px-3 py-2 text-center font-medium">Jumlah</th>
                <th className="px-3 py-2 text-center font-medium">Skor x2.5</th>
                <th className="px-3 py-2 font-medium">Kategori</th>
                {onRequestDeleteSession && (
                  <th className="px-3 py-2 font-medium text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-ios-sep">
              {sus.calculationTable.length === 0 ? (
                <tr>
                  <td
                    colSpan={onRequestDeleteSession ? 15 : 14}
                    className="px-4 py-6 text-center text-ios-secondary"
                  >
                    Belum ada perhitungan SUS.
                  </td>
                </tr>
              ) : (
                sus.calculationTable.map((c) => (
                  <tr key={c.sessionId} className="group hover:bg-ios-fill-secondary">
                    <td className="sticky left-0 z-10 bg-ios-surface group-hover:bg-ios-fill-secondary border-r border-ios-sep px-3 py-2 font-semibold text-ios-ink transition-colors">
                      {onSelectRespondent ? (
                        <button
                          type="button"
                          onClick={() => onSelectRespondent(c.sessionId)}
                          className="hover:text-mz-accent hover:underline cursor-pointer"
                        >
                          {c.participantCode}
                        </button>
                      ) : (
                        c.participantCode
                      )}
                    </td>
                    {c.convertedScores.map((val, idx) => (
                      <td key={idx} className="px-2.5 py-2 text-center text-ios-secondary">
                        {val}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center font-medium text-ios-ink">{c.rawSum}</td>
                    <td className={`px-3 py-2 text-center font-semibold ${susScoreTint(c.totalScore)}`}>
                      {c.totalScore.toFixed(1)}
                    </td>
                    <td className="px-3 py-2 text-ios-ink">{c.acceptability}</td>
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteSession({
                              sessionId: c.sessionId,
                              participantCode: c.participantCode,
                              participantName: nameBySessionId.get(c.sessionId),
                            })
                          }
                          aria-label={`Hapus sesi ${c.participantCode}`}
                          title={`Hapus sesi ${c.participantCode}`}
                          className="ios-touch-target inline-flex items-center justify-center p-1.5 rounded-lg border border-transparent text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
              {sus.calculationTable.length > 0 && sus.avgSusScore !== null && (
                <tr className="bg-ios-fill-secondary font-semibold border-t-2 border-ios-sep text-ios-ink">
                  <td className="sticky left-0 z-10 bg-ios-surface border-r border-ios-sep px-3 py-2">
                    Rata-rata
                  </td>
                  <td colSpan={10} className="px-3 py-2 text-ios-secondary">
                    -
                  </td>
                  <td className="px-3 py-2 text-center">
                    {(sus.avgSusScore / 2.5).toFixed(1)}
                  </td>
                  <td className={`px-3 py-2 text-center ${susScoreTint(sus.avgSusScore)}`}>
                    {sus.avgSusScore.toFixed(1)}
                  </td>
                  <td className="px-3 py-2">{sus.interpretation?.acceptability ?? '-'}</td>
                  {onRequestDeleteSession && (
                    <td className="px-3 py-2 text-right text-ios-secondary">-</td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Profile Table */}
      <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
        <div className="px-4 py-3 border-b border-ios-sep flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ios-ink">Tabel Profil Responden</h3>
          <a
            href={csvHref('profiles')}
            className={buttonClasses({ variant: 'secondary', size: 'xs' })}
          >
            <Download className="w-3 h-3" aria-hidden="true" />
            CSV
          </a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Responden</th>
                <th className="px-3 py-2.5 font-semibold">Nama</th>
                <th className="px-3 py-2.5 font-semibold">Perangkat</th>
                {profileFields.map((f) => (
                  <th key={f.id} className="px-3 py-2.5 font-semibold">
                    {f.label}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-semibold">Status</th>
                {onRequestDeleteSession && (
                  <th className="px-3 py-2.5 font-semibold text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-ios-sep">
              {profiles.length === 0 ? (
                <tr>
                  <td
                    colSpan={4 + profileFields.length + (onRequestDeleteSession ? 1 : 0)}
                    className="px-4 py-6 text-center text-ios-secondary"
                  >
                    Belum ada profil responden tercatat.
                  </td>
                </tr>
              ) : (
                profiles.map((p) => (
                  <tr key={p.sessionId} className="hover:bg-ios-fill-secondary">
                    <td className="px-3 py-2.5 font-semibold text-ios-ink tabular-nums">
                      {onSelectRespondent ? (
                        <button
                          type="button"
                          onClick={() => onSelectRespondent(p.sessionId)}
                          className="hover:text-mz-accent hover:underline cursor-pointer"
                        >
                          {p.participantCode}
                        </button>
                      ) : (
                        p.participantCode
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-ios-ink">{p.participantName}</td>
                    <td className="px-3 py-2.5">
                      <ViewportBadge bucket={p.viewportBucket} />
                    </td>
                    {profileFields.map((f) => (
                      <td key={f.id} className="px-3 py-2.5 text-ios-ink">
                        {p.profile[f.id] ?? '-'}
                      </td>
                    ))}
                    <td className="px-3 py-2.5">
                      <SessionStatusBadge status={p.status} />
                    </td>
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteSession({
                              sessionId: p.sessionId,
                              participantCode: p.participantCode,
                              participantName: p.participantName,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-ios-sep text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom Post-Survey Results */}
      {customSurvey.length > 0 && (
        <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ios-ink">
              Hasil Pertanyaan Tambahan ({customSurvey.length})
            </h3>
          </div>

          <div className="space-y-4 divide-y divide-ios-sep">
            {customSurvey.map((q, idx) => (
              <div key={q.questionId} className={idx > 0 ? 'pt-4 space-y-2.5' : 'space-y-2.5'}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-ios-ink">
                      {idx + 1}. {q.prompt}
                    </div>
                    <div className="text-[11px] text-ios-secondary tabular-nums">
                      {q.responseCount} jawaban
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {q.questionType === 'scale_5' && q.avgScale !== null && (
                      <span className="px-2.5 py-0.5 rounded-full border border-ios-sep bg-ios-fill-secondary text-xs font-semibold text-ios-ink tabular-nums">
                        Rata-rata {q.avgScale.toFixed(1)} / 5
                      </span>
                    )}
                    {q.questionType === 'open_text' && q.responses.length > 0 && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            q.responses
                              .map((r) => `${r.participantCode}: ${r.answerValue}`)
                              .join('\n'),
                          );
                          toast('Jawaban esai disalin');
                        }}
                      >
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        Salin Semua
                      </Button>
                    )}
                  </div>
                </div>

                {q.questionType === 'open_text' ? (
                  q.responses.length === 0 ? (
                    <div className="text-xs text-ios-secondary">Belum ada jawaban teks.</div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.responses.map((r) => (
                        <div
                          key={r.sessionId}
                          className="border border-ios-sep rounded-xl px-3 py-2 bg-ios-fill-secondary text-xs space-y-1"
                        >
                          <div className="text-[11px] font-semibold text-ios-secondary tabular-nums">
                            {r.participantCode}
                          </div>
                          <p className="text-ios-ink leading-relaxed">{r.answerValue}</p>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="space-y-1.5">
                    {q.distribution.map((d) => (
                      <div key={d.label} className="flex items-center gap-3 text-xs tabular-nums">
                        <span className="w-32 truncate text-ios-ink font-medium">
                          {q.questionType === 'scale_5' ? `Skor ${d.label}` : d.label}
                        </span>
                        <div className="flex-1 h-2 bg-ios-fill rounded-full overflow-hidden">
                          <div
                            className="h-2 bg-ios-primary rounded-full"
                            style={{ width: `${d.pct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right text-ios-secondary">
                          {d.count} ({d.pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
