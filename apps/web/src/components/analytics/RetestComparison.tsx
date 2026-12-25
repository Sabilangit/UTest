import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Sparkles } from 'lucide-react';
import type { ProportionSignificanceResult, RoundSummary } from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { Button } from '../ui/index.js';

type Round = RoundSummary & {
  devices: Record<string, number>;
  errorCount?: number;
  errorRatePct?: number | null;
  avgSeqScore?: number | null;
  avgSusScore?: number | null;
};

type Report =
  | null
  | { available: false }
  | {
      available: true;
      comparable: boolean;
      sourceChanged: boolean;
      sourceStudyId: string;
      sourceTitle: string;
      targetTitle: string;
      difference: number | null;
      significance?: ProportionSignificanceResult | null;
      before: Round;
      after: Round;
      conditions: {
        instruction: string;
        startUrl: string;
        successType: string;
        successValue: string;
        checkpoints: string[];
        hint: boolean;
        autoHint: boolean;
        policy: string;
      }[];
    };

const percent = (count: number, ended: number) =>
  ended ? `${((100 * count) / ended).toFixed(1)}%` : '—';

function DeltaBadge({
  delta,
  unit,
  higherIsBetter,
}: {
  delta: number | null;
  unit: string;
  higherIsBetter: boolean;
}) {
  if (delta === null || Math.abs(delta) < 0.05) {
    return <span className="text-mz-muted text-[11px]">—</span>;
  }
  const improved = higherIsBetter ? delta > 0 : delta < 0;
  const Icon = delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
        improved
          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
          : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      }`}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {delta > 0 ? '+' : ''}
      {delta.toFixed(1)}
      {unit}
    </span>
  );
}

export function RetestComparison({ studyId }: { studyId: string }) {
  const query = useQuery({
    queryKey: ['retest', studyId],
    queryFn: () => apiFetch<Report>(`/api/studies/${studyId}/retest`),
  });
  if (query.isError) {
    return (
      <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
        Muat perbandingan
      </Button>
    );
  }
  const report = query.data;
  if (!report) return null;
  if (!report.available) {
    return <p className="text-sm text-mz-muted">Pasangan uji ulang tidak tersedia.</p>;
  }

  const beforeUnassistedPct = report.before.ended
    ? (100 * report.before.unassisted) / report.before.ended
    : null;
  const afterUnassistedPct = report.after.ended
    ? (100 * report.after.unassisted) / report.after.ended
    : null;
  const beforeDurSec =
    report.before.medianDurationMs !== null ? report.before.medianDurationMs / 1000 : null;
  const afterDurSec =
    report.after.medianDurationMs !== null ? report.after.medianDurationMs / 1000 : null;

  const rows: {
    label: string;
    before: string | number;
    after: string | number;
    delta: number | null;
    unit: string;
    higherIsBetter: boolean;
  }[] = [
    {
      label: 'Percobaan berakhir',
      before: report.before.ended,
      after: report.after.ended,
      delta: null,
      unit: '',
      higherIsBetter: true,
    },
    {
      label: 'Sukses mandiri',
      before: percent(report.before.unassisted, report.before.ended),
      after: percent(report.after.unassisted, report.after.ended),
      delta:
        beforeUnassistedPct !== null && afterUnassistedPct !== null
          ? afterUnassistedPct - beforeUnassistedPct
          : null,
      unit: ' pp',
      higherIsBetter: true,
    },
    {
      label: 'Sukses dibantu',
      before: percent(report.before.assisted, report.before.ended),
      after: percent(report.after.assisted, report.after.ended),
      delta:
        report.before.ended && report.after.ended
          ? (100 * report.after.assisted) / report.after.ended -
            (100 * report.before.assisted) / report.before.ended
          : null,
      unit: ' pp',
      higherIsBetter: false,
    },
    {
      label: 'Error rate',
      before:
        report.before.errorRatePct !== null && report.before.errorRatePct !== undefined
          ? `${report.before.errorRatePct.toFixed(1)}%`
          : '—',
      after:
        report.after.errorRatePct !== null && report.after.errorRatePct !== undefined
          ? `${report.after.errorRatePct.toFixed(1)}%`
          : '—',
      delta:
        report.before.errorRatePct !== null &&
        report.before.errorRatePct !== undefined &&
        report.after.errorRatePct !== null &&
        report.after.errorRatePct !== undefined
          ? report.after.errorRatePct - report.before.errorRatePct
          : null,
      unit: ' pp',
      higherIsBetter: false,
    },
    {
      label: 'Median durasi sukses',
      before:
        beforeDurSec === null
          ? '—'
          : `${beforeDurSec.toFixed(1)} dtk (n=${report.before.durationCount})`,
      after:
        afterDurSec === null
          ? '—'
          : `${afterDurSec.toFixed(1)} dtk (n=${report.after.durationCount})`,
      delta:
        beforeDurSec !== null && afterDurSec !== null ? afterDurSec - beforeDurSec : null,
      unit: 's',
      higherIsBetter: false,
    },
    {
      label: 'Rata-rata SEQ (1–7)',
      before:
        report.before.avgSeqScore !== null && report.before.avgSeqScore !== undefined
          ? report.before.avgSeqScore.toFixed(1)
          : '—',
      after:
        report.after.avgSeqScore !== null && report.after.avgSeqScore !== undefined
          ? report.after.avgSeqScore.toFixed(1)
          : '—',
      delta:
        report.before.avgSeqScore !== null &&
        report.before.avgSeqScore !== undefined &&
        report.after.avgSeqScore !== null &&
        report.after.avgSeqScore !== undefined
          ? report.after.avgSeqScore - report.before.avgSeqScore
          : null,
      unit: '',
      higherIsBetter: true,
    },
    {
      label: 'Rata-rata SUS',
      before:
        report.before.avgSusScore !== null && report.before.avgSusScore !== undefined
          ? report.before.avgSusScore.toFixed(1)
          : '—',
      after:
        report.after.avgSusScore !== null && report.after.avgSusScore !== undefined
          ? report.after.avgSusScore.toFixed(1)
          : '—',
      delta:
        report.before.avgSusScore !== null &&
        report.before.avgSusScore !== undefined &&
        report.after.avgSusScore !== null &&
        report.after.avgSusScore !== undefined
          ? report.after.avgSusScore - report.before.avgSusScore
          : null,
      unit: '',
      higherIsBetter: true,
    },
    {
      label: 'Desktop / tablet / ponsel',
      before: `${report.before.devices.desktop} / ${report.before.devices.tablet} / ${report.before.devices.mobile}`,
      after: `${report.after.devices.desktop} / ${report.after.devices.tablet} / ${report.after.devices.mobile}`,
      delta: null,
      unit: '',
      higherIsBetter: true,
    },
  ];

  return (
    <section className="space-y-3 rounded-xl border border-mz-border bg-mz-surface p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-mz-ink">Hasil Uji Ulang (Before vs After)</h2>
          {report.significance && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold tabular-nums ${
                report.significance.significant
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                  : 'bg-mz-tile text-mz-muted border-mz-border'
              }`}
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              {report.significance.label}
            </span>
          )}
        </div>
        <Link
          to={`/studies/${report.sourceStudyId}/analytics?tab=issues`}
          className="text-xs text-mz-accent font-medium underline underline-offset-2"
        >
          Buka Studi Awal
        </Link>
      </div>

      <p className="text-xs text-mz-muted">
        {report.sourceTitle} → {report.targetTitle}
      </p>

      {!report.comparable && (
        <p className="text-xs px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300">
          {report.sourceChanged ? 'Konfigurasi studi awal berubah' : 'Skenario pengujian berubah — interpretasikan selisih secara hati-hati'}
        </p>
      )}

      {report.difference !== null && (
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium tabular-nums text-mz-ink">
          <span>Perubahan sukses mandiri:</span>
          <DeltaBadge delta={report.difference} unit=" poin persentase" higherIsBetter />
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left tabular-nums border-collapse">
          <thead className="text-[11px] uppercase tracking-wider text-mz-muted border-b border-mz-border">
            <tr>
              <th scope="col" className="py-2 pr-3 font-semibold">Metrik</th>
              <th scope="col" className="py-2 px-3 font-semibold">Awal</th>
              <th scope="col" className="py-2 px-3 font-semibold">Uji Ulang</th>
              <th scope="col" className="py-2 pl-3 font-semibold text-right">Selisih</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-mz-border">
                <th scope="row" className="py-2 pr-3 font-normal text-mz-ink">
                  {row.label}
                </th>
                <td className="py-2 px-3 text-mz-muted">{row.before}</td>
                <td className="py-2 px-3 font-medium text-mz-ink">{row.after}</td>
                <td className="py-2 pl-3 text-right">
                  <DeltaBadge
                    delta={row.delta}
                    unit={row.unit}
                    higherIsBetter={row.higherIsBetter}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="text-xs text-mz-muted">
        <summary className="cursor-pointer font-medium text-mz-ink">Kondisi pengujian</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {report.conditions.map((condition, index) => (
            <div
              key={index}
              className="space-y-1 break-words rounded-lg border border-mz-border bg-mz-canvas/50 p-3"
            >
              <h3 className="font-semibold text-mz-ink">{index === 0 ? 'Awal' : 'Uji ulang'}</h3>
              <p>{condition.instruction}</p>
              <p className="font-mono text-[11px]">
                {condition.startUrl} → {condition.successValue || condition.successType}
              </p>
              {condition.checkpoints.length > 0 && <p>{condition.checkpoints.join(' · ')}</p>}
              <p>
                Petunjuk {condition.hint ? 'aktif' : 'mati'} · Bantuan otomatis{' '}
                {condition.autoHint ? 'aktif' : 'mati'}
              </p>
              <p>Perangkat: {condition.policy}</p>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
