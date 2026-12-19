import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { RoundSummary } from '@utest/shared';
import { apiFetch } from '../../api/client.js';
import { Button } from '../ui/index.js';

type Round = RoundSummary & { devices: Record<string, number> };
type Report = null | { available: false } | {
  available: true;
  comparable: boolean;
  sourceChanged: boolean;
  sourceStudyId: string;
  sourceTitle: string;
  targetTitle: string;
  difference: number | null;
  before: Round;
  after: Round;
  conditions: {
    instruction: string; startUrl: string; successType: string; successValue: string;
    checkpoints: string[]; hint: boolean; autoHint: boolean; policy: string;
  }[];
};

const percent = (count: number, ended: number) => ended ? `${(100 * count / ended).toFixed(1)}%` : '—';

export function RetestComparison({ studyId }: { studyId: string }) {
  const query = useQuery({
    queryKey: ['retest', studyId],
    queryFn: () => apiFetch<Report>(`/api/studies/${studyId}/retest`),
  });
  if (query.isError) return <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Muat perbandingan</Button>;
  const report = query.data;
  if (!report) return null;
  if (!report.available) return <p className="text-sm text-ios-secondary">Pasangan uji ulang tidak tersedia.</p>;

  const metrics: { label: string; value: (round: Round) => string | number }[] = [
    { label: 'Percobaan berakhir', value: round => round.ended },
    { label: 'Sukses mandiri', value: round => percent(round.unassisted, round.ended) },
    { label: 'Sukses dibantu', value: round => percent(round.assisted, round.ended) },
    { label: 'Memakai petunjuk', value: round => percent(round.hintUsed, round.ended) },
    { label: 'Median durasi sukses', value: round => round.medianDurationMs === null
      ? '—' : `${(round.medianDurationMs / 1000).toFixed(1)} dtk (n=${round.durationCount})` },
    { label: 'Desktop / tablet / ponsel', value: round =>
      `${round.devices.desktop} / ${round.devices.tablet} / ${round.devices.mobile}` },
  ];
  return (
    <section className="space-y-3 rounded-lg border border-ios-sep bg-ios-surface shadow-[var(--ios-shadow-card)] p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Hasil uji ulang</h2>
        <Link to={`/studies/${report.sourceStudyId}/analytics?tab=issues`} className="text-xs underline">Studi awal</Link>
      </div>
      <p className="text-xs text-ios-secondary">{report.sourceTitle} → {report.targetTitle}</p>
      {!report.comparable && <p className="text-sm text-amber-700 dark:text-amber-400">
        {report.sourceChanged ? 'Konfigurasi studi awal berubah' : 'Skenario berubah'}
      </p>}
      {report.difference !== null && <p className="font-medium tabular-nums">
        Sukses mandiri {report.difference > 0 ? '+' : ''}{report.difference.toFixed(1)} poin persentase
      </p>}
      <table className="w-full text-left tabular-nums">
        <thead><tr><th scope="col">Metrik</th><th scope="col">Awal</th><th scope="col">Uji ulang</th></tr></thead>
        <tbody>{metrics.map(metric => <tr key={metric.label} className="border-t border-ios-sep">
          <th scope="row" className="py-2 font-normal">{metric.label}</th>
          <td>{metric.value(report.before)}</td><td>{metric.value(report.after)}</td>
        </tr>)}</tbody>
      </table>
      <details className="text-xs">
        <summary className="cursor-pointer font-medium">Kondisi pengujian</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {report.conditions.map((condition, index) => <div key={index} className="space-y-1 break-words">
            <h3 className="font-semibold">{index === 0 ? 'Awal' : 'Uji ulang'}</h3>
            <p>{condition.instruction}</p>
            <p>{condition.startUrl} → {condition.successValue || condition.successType}</p>
            {condition.checkpoints.length > 0 && <p>{condition.checkpoints.join(' · ')}</p>}
            <p>Petunjuk {condition.hint ? 'aktif' : 'mati'} · Bantuan otomatis {condition.autoHint ? 'aktif' : 'mati'}</p>
            <p>Perangkat {condition.policy}</p>
          </div>)}
        </div>
      </details>
    </section>
  );
}
