import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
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
    id: string;
    label: string;
    reached: number;
    partialReached: number;
    unassisted: number;
    assisted: number;
    giveUp: number;
    dropOff: number;
    stoppedAfter: number | null;
    medianTimeFromStartMs?: number | null;
    medianDeltaFromPrevMs?: number | null;
  }[];
  evidence: {
    sessionId: string;
    participantCode: string;
    timestampMs: number;
    status: string;
    partial: boolean;
    replayAvailable: boolean;
    hintUsedAtMs: number | null;
  }[];
  hasMore: boolean;
}

function formatStepSec(ms?: number | null): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  return `${(ms / 1000).toFixed(1)} dtk`;
}

export function CheckpointTable({
  studyId,
  missionId,
  filters,
  taskIndex,
}: {
  studyId: string;
  missionId: string;
  filters: string;
  taskIndex: number;
}) {
  const [selection, select] = useState<{ checkpointId: string; page: number } | null>(null);
  const params = new URLSearchParams(filters);
  if (selection) {
    params.set('checkpointId', selection.checkpointId);
    params.set('page', String(selection.page));
  }
  const query = useQuery({
    queryKey: ['checkpoints', studyId, missionId, filters, selection],
    queryFn: () =>
      apiFetch<CheckpointReport>(
        `/api/studies/${studyId}/missions/${missionId}/checkpoints?${params}`,
      ),
  });
  const data = query.data;
  if (query.isLoading) {
    return (
      <div
        aria-label="Memuat langkah"
        className="h-16 animate-pulse rounded-xl bg-mz-tile border border-mz-border"
      />
    );
  }
  if (query.isError) {
    return (
      <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
        Muat ulang langkah
      </Button>
    );
  }
  if (!data?.steps.length) return null;

  const slowestDeltaMs = Math.max(
    0,
    ...data.steps.map((s) => s.medianDeltaFromPrevMs ?? 0),
  );

  return (
    <section
      aria-label="Analisis langkah"
      className="space-y-3 rounded-xl border border-mz-border bg-mz-surface p-5 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-mz-ink">Analisis Langkah (Checkpoints)</h2>
          <p className="text-xs text-mz-muted tabular-nums mt-0.5">
            {data.tracked}/{data.ended} jejak lengkap · {data.partial} parsial · {data.missing} tanpa data · {data.active} aktif
          </p>
        </div>
        {data.stoppedBeforeFirst !== null && data.stoppedBeforeFirst > 0 && (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 tabular-nums">
            {data.stoppedBeforeFirst} berhenti sebelum langkah 1
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left tabular-nums border-collapse">
          <thead className="text-[11px] uppercase tracking-wider text-mz-muted border-b border-mz-border">
            <tr>
              {[
                'Langkah',
                'Konversi Tercapai',
                'Median Waktu',
                'Mandiri',
                'Dibantu',
                'Menyerah',
                'Keluar',
                'Berhenti Stlh.',
                'Parsial',
              ].map((label) => (
                <th key={label} scope="col" className="p-2 font-semibold whitespace-nowrap">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.steps.map((step) => {
              const reachPct =
                data.tracked > 0 ? Math.round((step.reached / data.tracked) * 100) : 0;
              const isSlowest =
                slowestDeltaMs >= 3000 &&
                step.medianDeltaFromPrevMs !== null &&
                step.medianDeltaFromPrevMs !== undefined &&
                step.medianDeltaFromPrevMs === slowestDeltaMs;
              return (
                <tr key={step.id} className="border-t border-mz-border hover:bg-mz-tile/40">
                  <th scope="row" className="p-2 font-medium text-mz-ink">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-pressed={selection?.checkpointId === step.id}
                      onClick={() => select({ checkpointId: step.id, page: 0 })}
                    >
                      {step.label}
                    </Button>
                  </th>
                  <td className="p-2 min-w-[140px]">
                    {data.tracked > 0 ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-mz-ink">{reachPct}%</span>
                          <span className="text-mz-muted">
                            {step.reached}/{data.tracked}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-mz-tile overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              reachPct >= 75
                                ? 'bg-emerald-600 dark:bg-emerald-400'
                                : reachPct >= 45
                                  ? 'bg-amber-400'
                                  : 'bg-rose-500'
                            }`}
                            style={{ width: `${reachPct}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {step.medianTimeFromStartMs !== null &&
                    step.medianTimeFromStartMs !== undefined ? (
                      <div className="space-y-0.5">
                        <div className="inline-flex items-center gap-1 font-medium text-mz-ink">
                          <Clock className="w-3 h-3 text-mz-muted" aria-hidden="true" />
                          <span>{formatStepSec(step.medianTimeFromStartMs)}</span>
                        </div>
                        {step.medianDeltaFromPrevMs !== null &&
                          step.medianDeltaFromPrevMs !== undefined && (
                            <div
                              className={`text-[10.5px] ${
                                isSlowest
                                  ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                  : 'text-mz-muted'
                              }`}
                            >
                              Δ +{formatStepSec(step.medianDeltaFromPrevMs)}
                            </div>
                          )}
                      </div>
                    ) : (
                      <span className="text-mz-muted">—</span>
                    )}
                  </td>
                  <td className="p-2 text-emerald-700 dark:text-emerald-300 font-medium">
                    {step.unassisted}
                  </td>
                  <td className="p-2 text-amber-800 dark:text-amber-300">{step.assisted}</td>
                  <td className="p-2 text-rose-700 dark:text-rose-300">{step.giveUp}</td>
                  <td className="p-2 text-rose-700 dark:text-rose-300">{step.dropOff}</td>
                  <td className="p-2 font-medium">
                    {step.stoppedAfter !== null ? (
                      <span
                        className={
                          step.stoppedAfter > 0
                            ? 'text-rose-700 dark:text-rose-300 font-semibold'
                            : 'text-mz-muted'
                        }
                      >
                        {step.stoppedAfter}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="p-2 text-mz-muted">{step.partialReached}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selection && (
        <div className="space-y-2 border-t border-mz-border pt-3 text-xs">
          <h3 className="font-semibold text-mz-ink">Bukti langkah</h3>
          {data.evidence.length === 0 && (
            <p className="text-mz-muted">Belum ada sesi untuk langkah ini.</p>
          )}
          <ul className="space-y-1.5">
            {data.evidence.map((item) => {
              const evidenceParams = new URLSearchParams(filters);
              evidenceParams.set('missionId', missionId);
              evidenceParams.set('t', String(item.timestampMs));
              evidenceParams.set('task', String(taskIndex));
              evidenceParams.set('checkpoint', selection.checkpointId);
              return (
                <li key={item.sessionId} className="flex flex-wrap items-center gap-2">
                  <Link
                    className="font-medium text-mz-accent underline underline-offset-2"
                    to={`/studies/${studyId}/sessions/${item.sessionId}?${evidenceParams}`}
                  >
                    {item.participantCode} · {item.replayAvailable ? 'Buka replay' : 'Lihat sesi'}
                  </Link>
                  <MissionStatusBadge status={item.status} />
                  {item.partial && (
                    <span className="text-[11px] text-mz-muted">Terakhir teramati</span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2">
            {selection.page > 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => select({ ...selection, page: selection.page - 1 })}
              >
                Sebelumnya
              </Button>
            )}
            {data.hasMore && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => select({ ...selection, page: selection.page + 1 })}
              >
                Berikutnya
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
