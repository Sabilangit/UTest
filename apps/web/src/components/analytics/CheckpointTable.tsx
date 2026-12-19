import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../api/client.js';
import { MissionStatusBadge } from '../StatusBadge.js';
import { Button } from '../ui/index.js';

interface CheckpointReport {
  ended: number;
  tracked: number;
  partial: number;
  missing: number;
  active: number;
  stoppedBeforeFirst: number | null;
  steps: {
    id: string; label: string; reached: number; partialReached: number;
    unassisted: number; assisted: number; giveUp: number; dropOff: number; stoppedAfter: number | null;
  }[];
  evidence: {
    sessionId: string; participantCode: string; timestampMs: number; status: string;
    partial: boolean; replayAvailable: boolean; hintUsedAtMs: number | null;
  }[];
  hasMore: boolean;
}

export function CheckpointTable({
  studyId, missionId, filters, taskIndex,
}: { studyId: string; missionId: string; filters: string; taskIndex: number }) {
  const [selection, select] = useState<{ checkpointId: string; page: number } | null>(null);
  const params = new URLSearchParams(filters);
  if (selection) {
    params.set('checkpointId', selection.checkpointId);
    params.set('page', String(selection.page));
  }
  const query = useQuery({
    queryKey: ['checkpoints', studyId, missionId, filters, selection],
    queryFn: () => apiFetch<CheckpointReport>(`/api/studies/${studyId}/missions/${missionId}/checkpoints?${params}`),
  });
  const data = query.data;
  if (query.isLoading) return <div aria-label="Memuat langkah" className="h-16 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />;
  if (query.isError) return <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Muat ulang langkah</Button>;
  if (!data?.steps.length) return null;

  return (
    <section aria-label="Analisis langkah" className="space-y-3 rounded-lg border border-ios-sep bg-ios-surface shadow-[var(--ios-shadow-card)] p-5 text-sm">
      <h2 className="font-semibold">Analisis langkah</h2>
      <p className="text-xs text-ios-secondary tabular-nums">
        {data.tracked}/{data.ended} jejak lengkap · {data.partial} parsial · {data.missing} tanpa data · {data.active} aktif
      </p>
      {data.stoppedBeforeFirst !== null && <p className="text-xs tabular-nums">{data.stoppedBeforeFirst} berhenti sebelum langkah pertama</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left tabular-nums">
          <thead className="text-xs text-ios-secondary">
            <tr>{['Langkah', 'Tercapai', 'Mandiri', 'Dibantu', 'Menyerah', 'Keluar', 'Berhenti setelahnya', 'Parsial'].map(label =>
              <th key={label} scope="col" className="p-2 whitespace-nowrap">{label}</th>,
            )}</tr>
          </thead>
          <tbody>
            {data.steps.map(step => <tr key={step.id} className="border-t border-ios-sep">
              <th scope="row" className="p-2 font-medium">
                <Button size="sm" variant="ghost" aria-pressed={selection?.checkpointId === step.id}
                  onClick={() => select({ checkpointId: step.id, page: 0 })}>{step.label}</Button>
              </th>
              {[data.tracked ? `${step.reached}/${data.tracked}` : '—', step.unassisted, step.assisted,
                step.giveUp, step.dropOff, step.stoppedAfter ?? '—', step.partialReached].map((value, index) =>
                <td key={index} className="p-2">{value}</td>,
              )}
            </tr>)}
          </tbody>
        </table>
      </div>
      {selection && (
        <div className="space-y-2 border-t border-ios-sep pt-3">
          <h3 className="font-medium">Bukti langkah</h3>
          {data.evidence.length === 0 && <p className="text-ios-secondary">Belum ada sesi untuk langkah ini.</p>}
          <ul className="space-y-1">
            {data.evidence.map(item => {
              const evidenceParams = new URLSearchParams(filters);
              evidenceParams.set('missionId', missionId);
              evidenceParams.set('t', String(item.timestampMs));
              evidenceParams.set('task', String(taskIndex));
              evidenceParams.set('checkpoint', selection.checkpointId);
              return <li key={item.sessionId} className="flex flex-wrap items-center gap-2">
                <Link className="underline underline-offset-2"
                  to={`/studies/${studyId}/sessions/${item.sessionId}?${evidenceParams}`}>
                  {item.participantCode} · {item.replayAvailable ? 'Buka replay' : 'Lihat sesi'}
                </Link>
                <MissionStatusBadge status={item.status} />
                {item.partial && <span className="text-xs text-ios-secondary">Terakhir teramati</span>}
              </li>;
            })}
          </ul>
          <div className="flex gap-2">
            {selection.page > 0 && <Button size="sm" variant="secondary" onClick={() =>
              select({ ...selection, page: selection.page - 1 })}>Sebelumnya</Button>}
            {data.hasMore && <Button size="sm" variant="secondary" onClick={() =>
              select({ ...selection, page: selection.page + 1 })}>Berikutnya</Button>}
          </div>
        </div>
      )}
    </section>
  );
}
