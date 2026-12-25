import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Copy,
  Download,
  Info,
  LogOut,
  MousePointerClick,
  Play,
  Trash2,
  Trophy,
} from 'lucide-react';
import { apiFetch } from '../api/client.js';
import { copyTableToClipboard } from '../utils/copyTable.js';
import {
  MazeBlockIcon,
  MazeHeroMetricStrip,
  MazeStatTile,
} from './maze/index.js';
import { HintSourceBadge, MissionStatusBadge, SeqScoreBadge } from './StatusBadge.js';
import { useToast } from './ToastProvider.js';
import { Button, buttonClasses } from './ui/index.js';

export interface TaskTableData {
  missionId: string;
  orderIndex: number;
  title: string;
  issueSummary: {
    unassistedSuccessCount: number;
    manualHintCount: number;
    autoHintCount: number;
    wrongOrOffPathCount: number;
    rageOrDeadCount: number;
    failedCount: number;
    issueFlaggedCount: number;
  };
  maxDurationSec: number;
  quantitative: {
    resultId: string;
    sessionId: string;
    participantCode: string;
    status: string;
    durationSec: number;
    clickCount: number;
    wrongClickCount: number;
    offPathCount: number;
    rageClickCount: number;
    deadClickCount: number;
    usedHint: boolean;
    hintSource: string;
    successRatePct: number;
  }[];
  summary: {
    avgDurationSec: number;
    medianDurationSec?: number;
    geometricMeanDurationSec?: number | null;
    sdDurationSec?: number | null;
    avgSeqScore?: number | null;
    seqCount?: number;
    seqDistribution?: { score: number; count: number }[];
    successCiLowPct?: number | null;
    successCiHighPct?: number | null;
    avgClicks: number;
    wrongClickTotal: number;
    offPathTotal: number;
    rageClickTotal: number;
    deadClickTotal: number;
    successRatePct: number;
  };
  qualitative: {
    resultId: string;
    sessionId: string;
    participantCode: string;
    status: string;
    usedHint: boolean;
    hintSource: string;
    seqScore: number | null;
    feedbackText: string;
    feedbackTags?: string[];
    autoFlags: string[];
    usabilityIssue: string;
    researcherNote: string;
  }[];
  feedbackTagCounts?: { tag: string; count: number }[];
}

const HINT_LABEL: Record<string, string> = {
  none: 'Tidak',
  manual: 'Hint Manual',
  auto_strict_guard: 'Auto: Salah Klik',
  auto_friction: 'Auto: Friksi',
  auto_off_path: 'Auto: Nyasar',
};

type SortKey = 'participantCode' | 'durationSec' | 'clickCount' | 'wrongClickCount';

export interface DeleteSessionRequest {
  sessionId: string;
  participantCode: string;
  participantName?: string;
}

export function TaskReportTables({
  studyId,
  tasks,
  initialTaskIdx = 0,
  targetType = 'web',
  hideTaskSelector = false,
  segQuery = '',
  studyIssues = [],
  onSelectRespondent,
  onQualitativeUpdated,
  onRequestDeleteSession,
  renderCheckpointReport,
  onSelectTask,
}: {
  studyId: string;
  tasks: TaskTableData[];
  initialTaskIdx?: number;
  targetType?: 'web' | 'prototype';
  hideTaskSelector?: boolean;
  segQuery?: string;
  studyIssues?: { id: string; title: string; severity: number }[];
  onSelectRespondent?: (sessionId: string) => void;
  renderCheckpointReport?: (missionId: string, index: number) => ReactNode;
  onSelectTask?: (index: number) => void;
  onQualitativeUpdated: () => void;
  onRequestDeleteSession?: (target: DeleteSessionRequest) => void;
}) {
  const { toast } = useToast();
  const [selectedIdx, setSelectedIdx] = useState(initialTaskIdx);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const extraQuery = segQuery.replace(/^\?/, '');
  const csvHref = (type: 'quantitative' | 'qualitative', missionId: string) =>
    `/api/studies/${studyId}/export.csv?type=${type}&missionId=${missionId}${extraQuery ? `&${extraQuery}` : ''}`;

  const existingIssueTitles = new Set(studyIssues.map((i) => i.title.trim().toLowerCase()));

  const promoteInlineIssue = async (
    resultId: string,
    missionId: string,
    title: string,
    participantCode: string,
    researcherNote: string,
  ) => {
    const clean = title.trim();
    if (!clean) return;
    setPromotingId(resultId);
    try {
      await apiFetch(`/api/studies/${studyId}/issues`, {
        method: 'POST',
        body: JSON.stringify({
          title: clean,
          description: researcherNote ? `${participantCode}: ${researcherNote}` : '',
          missionId,
          severity: 2,
          status: 'open',
          tag: '',
        }),
      });
      toast('Dipromosikan ke Sintesis Isu UX');
      onQualitativeUpdated();
    } catch {
      toast('Gagal mempromosikan isu', 'error');
    } finally {
      setPromotingId(null);
    }
  };

  useEffect(() => {
    setSelectedIdx(initialTaskIdx);
  }, [initialTaskIdx]);

  if (tasks.length === 0) {
    return (
      <div className="bg-ios-surface border border-ios-sep rounded-2xl p-6 text-sm text-ios-secondary text-center shadow-[var(--ios-shadow-card)]">
        Belum ada task pada studi ini.
      </div>
    );
  }

  const task = tasks[selectedIdx] ?? tasks[0];
  const qualRows = onlyIssues
    ? task.qualitative.filter((q) => q.autoFlags.length > 0 || q.usabilityIssue.trim() !== '')
    : task.qualitative;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      if (sortDir === 'asc') {
        setSortDir('desc');
      } else {
        setSortKey(null);
        setSortDir('asc');
      }
    } else {
      setSortKey(key);
      setSortDir(key === 'participantCode' ? 'asc' : 'desc');
    }
  };

  const sortedQuant = sortKey
    ? task.quantitative.slice().sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'participantCode') {
          cmp = a.participantCode.localeCompare(b.participantCode, undefined, { numeric: true });
        } else {
          cmp = a[sortKey] - b[sortKey];
        }
        return sortDir === 'asc' ? cmp : -cmp;
      })
    : task.quantitative;

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 text-ios-secondary" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-ios-ink" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 text-ios-ink" aria-hidden="true" />
    );
  };

  const getAriaSort = (key: SortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== key) return 'none';
    return sortDir === 'asc' ? 'ascending' : 'descending';
  };

  const saveQualitative = async (
    resultId: string,
    payload: { usabilityIssue?: string; researcherNote?: string },
  ) => {
    setSaveStatus('saving');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    try {
      await apiFetch(`/api/studies/${studyId}/mission-results/${resultId}/qualitative`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSaveStatus('saved');
      saveTimerRef.current = window.setTimeout(() => setSaveStatus('idle'), 2500);
      onQualitativeUpdated();
    } catch {
      setSaveStatus('idle');
      toast('Gagal menyimpan catatan', 'error');
    }
  };

  const totalAttempts = task.quantitative.length;
  const assistedCount = task.quantitative.filter((q) => q.status === 'success' && q.usedHint).length;
  const dropOffPct =
    totalAttempts > 0 ? Math.round((task.issueSummary.failedCount / totalAttempts) * 1000) / 10 : 0;
  const misclickAttempts = task.quantitative.filter(
    (q) =>
      q.wrongClickCount > 0 ||
      q.offPathCount > 0 ||
      q.rageClickCount > 0 ||
      q.deadClickCount > 0,
  ).length;
  const misclickRatePct =
    totalAttempts > 0 ? Math.round((misclickAttempts / totalAttempts) * 1000) / 10 : 0;

  return (
    <div className="space-y-5">
      {/* Task Selector Pills (shown only when not controlled by left rail) */}
      {!hideTaskSelector && (
        <div className="flex flex-wrap items-center gap-2">
          {tasks.map((t, idx) => {
            const active = idx === selectedIdx;
            const issues = t.issueSummary.issueFlaggedCount;
            return (
              <button
                key={t.missionId}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedIdx(idx);
                  onSelectTask?.(idx);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer transition-colors utest-pressable ${
                  active
                    ? 'bg-mz-accent text-white border-transparent'
                    : 'bg-mz-surface text-mz-ink border-mz-border hover:bg-mz-tile'
                }`}
              >
                <span>Task {t.orderIndex}</span>
                {issues > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                      active
                        ? 'bg-amber-400 text-zinc-950'
                        : 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                    }`}
                  >
                    {issues} isu
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Maze Block Result Header (16.png & 18.png) */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <MazeBlockIcon
              kind={targetType === 'prototype' ? 'prototype_task' : 'web_task'}
              size="lg"
            />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-mz-ink tracking-tight leading-snug">
                Task {task.orderIndex}: {task.title}
              </h2>
              <div className="text-xs text-mz-muted mt-0.5">
                {targetType === 'prototype' ? 'Figma Prototype' : 'Web Task'} · Goal Based
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 shrink-0">
            <MazeStatTile
              value={`${(task.summary.medianDurationSec ?? task.summary.avgDurationSec).toFixed(1)}s`}
              label={task.summary.medianDurationSec !== undefined ? 'Median dur.' : 'Avg. duration'}
            />
            {task.summary.avgSeqScore !== null && task.summary.avgSeqScore !== undefined && (
              <MazeStatTile
                value={`${task.summary.avgSeqScore.toFixed(1)}/7`}
                label="Avg. SEQ"
                tone={
                  task.summary.avgSeqScore >= 5.5
                    ? 'emerald'
                    : task.summary.avgSeqScore >= 4
                      ? 'amber'
                      : 'rose'
                }
              />
            )}
            <MazeStatTile value={totalAttempts} label="Responses" />
            <a
              href={csvHref('quantitative', task.missionId)}
              title="Unduh CSV kuantitatif task ini"
              aria-label="Unduh CSV kuantitatif task ini"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
            </a>
          </div>
        </div>

        {totalAttempts > 0 && totalAttempts < 5 && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-[11px] text-amber-900 dark:text-amber-200">
            <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              Sampel kecil (n = {totalAttempts}). Interval kepercayaan 95% masih lebar; prioritaskan bukti kualitatif &amp; replay.
            </span>
          </div>
        )}

        {/* Maze 3-Column Hero Metrics (18.png) */}
        <MazeHeroMetricStrip
          items={[
            {
              id: 'success',
              icon: Trophy,
              value: `${task.summary.successRatePct.toFixed(1)}%`,
              label: 'Success rate',
              sublabel:
                task.summary.successCiLowPct !== null &&
                task.summary.successCiLowPct !== undefined &&
                task.summary.successCiHighPct !== null &&
                task.summary.successCiHighPct !== undefined
                  ? `${task.issueSummary.unassistedSuccessCount} murni · ${assistedCount} hint · 95% CI ${task.summary.successCiLowPct}%–${task.summary.successCiHighPct}%`
                  : `${task.issueSummary.unassistedSuccessCount} murni · ${assistedCount} dengan hint`,
              tone:
                totalAttempts === 0
                  ? 'default'
                  : task.summary.successRatePct >= 80
                    ? 'emerald'
                    : task.summary.successRatePct >= 50
                      ? 'amber'
                      : 'rose',
            },
            {
              id: 'dropoff',
              icon: LogOut,
              value: `${dropOffPct.toFixed(1)}%`,
              label: 'Drop-off / Gagal',
              sublabel: `${task.issueSummary.failedCount} dari ${totalAttempts} percobaan`,
              tone: task.issueSummary.failedCount > 0 ? 'rose' : 'default',
            },
            {
              id: 'misclick',
              icon: MousePointerClick,
              value: `${misclickRatePct.toFixed(1)}%`,
              label: 'Misclick & friksi',
              sublabel: `${task.summary.wrongClickTotal} salah klik · ${task.summary.rageClickTotal + task.summary.deadClickTotal} rage/dead`,
              tone:
                misclickRatePct > 30
                  ? 'rose'
                  : misclickRatePct > 0
                    ? 'amber'
                    : 'default',
            },
          ]}
        />

        {/* Advanced Duration Stats + SEQ 1-7 Distribution */}
        {totalAttempts > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 text-xs">
            <div className="md:col-span-6 rounded-lg border border-mz-border bg-mz-tile/45 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <div>
                <div className="text-[10.5px] text-mz-muted">Distribusi Durasi Task</div>
                <div className="text-mz-ink font-semibold mt-0.5">
                  Median {(task.summary.medianDurationSec ?? task.summary.avgDurationSec).toFixed(1)} dtk
                  <span className="font-normal text-mz-muted">
                    {' '}
                    · Mean {task.summary.avgDurationSec.toFixed(1)} dtk
                  </span>
                </div>
              </div>
              <div className="text-[11px] text-mz-muted text-right">
                {task.summary.geometricMeanDurationSec !== null &&
                task.summary.geometricMeanDurationSec !== undefined ? (
                  <div>Geo. Mean: {task.summary.geometricMeanDurationSec.toFixed(1)} dtk</div>
                ) : null}
                {task.summary.sdDurationSec !== null &&
                task.summary.sdDurationSec !== undefined ? (
                  <div>SD: ±{task.summary.sdDurationSec.toFixed(1)} dtk</div>
                ) : null}
              </div>
            </div>

            {task.summary.seqDistribution && (task.summary.seqCount ?? 0) > 0 && (
              <div className="md:col-span-6 rounded-lg border border-mz-border bg-mz-tile/45 px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px] text-mz-muted tabular-nums">
                  <span>Distribusi SEQ (1 = Sulit · 7 = Mudah)</span>
                  <span className="font-semibold text-mz-ink">
                    Rata-rata {task.summary.avgSeqScore?.toFixed(1) ?? '—'} (n={task.summary.seqCount})
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1 items-end h-8">
                  {(() => {
                    const maxSeqCnt = Math.max(
                      1,
                      ...task.summary.seqDistribution!.map((d) => d.count),
                    );
                    return task.summary.seqDistribution!.map((d) => {
                      const hPct =
                        d.count > 0 ? Math.max(18, Math.round((d.count / maxSeqCnt) * 100)) : 8;
                      const barCls =
                        d.count === 0
                          ? 'bg-mz-border/60'
                          : d.score >= 6
                            ? 'bg-emerald-600 dark:bg-emerald-400'
                            : d.score >= 4
                              ? 'bg-amber-400'
                              : 'bg-rose-500';
                      return (
                        <div
                          key={d.score}
                          className="flex flex-col items-center gap-0.5 h-full justify-end"
                          title={`Skor ${d.score}: ${d.count} responden`}
                        >
                          <div className="w-full flex-1 flex items-end">
                            <div
                              className={`w-full rounded-t-xs ${barCls}`}
                              style={{ height: `${hPct}%` }}
                            />
                          </div>
                          <span className="text-[9px] text-mz-muted tabular-nums">{d.score}</span>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {renderCheckpointReport?.(task.missionId, tasks.indexOf(task))}

      {/* Hairline 6-stat Issue Summary Bar */}
      <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-mz-border">
        {[
          {
            label: 'Sukses Murni',
            val: task.issueSummary.unassistedSuccessCount,
            cls: 'text-emerald-700 dark:text-emerald-300',
          },
          {
            label: 'Hint Manual',
            val: task.issueSummary.manualHintCount,
            cls: 'text-amber-800 dark:text-amber-300',
          },
          {
            label: 'Auto-Hint',
            val: task.issueSummary.autoHintCount,
            cls: 'text-amber-800 dark:text-amber-300',
          },
          {
            label: 'Salah Klik/Nyasar',
            val: task.issueSummary.wrongOrOffPathCount,
            cls: 'text-rose-700 dark:text-rose-300',
          },
          {
            label: 'Rage/Dead Click',
            val: task.issueSummary.rageOrDeadCount,
            cls: 'text-rose-700 dark:text-rose-300',
          },
          {
            label: 'Gagal',
            val: task.issueSummary.failedCount,
            cls: 'text-rose-700 dark:text-rose-300',
          },
        ].map((s) => (
          <div key={s.label} className="px-3.5 py-3">
            <div className="text-[11px] text-mz-muted">{s.label}</div>
            <div
              className={`text-lg font-semibold tabular-nums mt-0.5 ${
                s.val > 0 ? s.cls : 'text-mz-muted'
              }`}
            >
              {s.val}
            </div>
          </div>
        ))}
      </div>

      {/* Quantitative Table (Maze Responses Table style - 16.png) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-mz-ink tracking-tight">Responses</h3>
            <p className="text-xs text-mz-muted">
              Data kuantitatif waktu, jumlah klik, dan tingkat keberhasilan per responden.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={async () => {
                await copyTableToClipboard(
                  [
                    'Responden',
                    'Waktu (dtk)',
                    'Klik',
                    'Salah Klik',
                    'Nyasar',
                    'Rage/Dead',
                    'Petunjuk',
                    'Status',
                    'Success Rate',
                  ],
                  sortedQuant.map((q) => [
                    q.participantCode,
                    q.durationSec,
                    q.clickCount,
                    q.wrongClickCount,
                    q.offPathCount,
                    `${q.rageClickCount}/${q.deadClickCount}`,
                    HINT_LABEL[q.hintSource] ?? q.hintSource,
                    q.status,
                    `${q.successRatePct}%`,
                  ]),
                );
                toast('Tabel kuantitatif disalin');
              }}
            >
              <Copy className="w-3 h-3" aria-hidden="true" />
              Salin Tabel
            </Button>
            <a
              href={csvHref('quantitative', task.missionId)}
              className={buttonClasses({ variant: 'secondary', size: 'xs' })}
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              CSV
            </a>
          </div>
        </div>

        <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
                <tr>
                  <th
                    aria-sort={getAriaSort('participantCode')}
                    className="sticky left-0 z-10 bg-mz-tile border-r border-mz-border px-3.5 py-3 font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('participantCode')}
                      className="inline-flex items-center gap-1 hover:text-mz-ink cursor-pointer uppercase"
                    >
                      Responden
                      {renderSortIcon('participantCode')}
                    </button>
                  </th>
                  <th
                    aria-sort={getAriaSort('durationSec')}
                    className="px-3.5 py-3 font-semibold text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('durationSec')}
                      className="inline-flex items-center justify-end gap-1 ml-auto hover:text-mz-ink cursor-pointer uppercase"
                    >
                      Waktu (dtk)
                      {renderSortIcon('durationSec')}
                    </button>
                  </th>
                  <th
                    aria-sort={getAriaSort('clickCount')}
                    className="px-3.5 py-3 font-semibold text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('clickCount')}
                      className="inline-flex items-center justify-end gap-1 ml-auto hover:text-mz-ink cursor-pointer uppercase"
                    >
                      Klik
                      {renderSortIcon('clickCount')}
                    </button>
                  </th>
                  <th
                    aria-sort={getAriaSort('wrongClickCount')}
                    className="px-3.5 py-3 font-semibold text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort('wrongClickCount')}
                      className="inline-flex items-center justify-end gap-1 ml-auto hover:text-mz-ink cursor-pointer uppercase"
                    >
                      Salah Klik
                      {renderSortIcon('wrongClickCount')}
                    </button>
                  </th>
                  <th className="px-3.5 py-3 font-semibold text-right">Nyasar</th>
                  <th className="px-3.5 py-3 font-semibold text-right">Rage / Dead</th>
                  <th className="px-3.5 py-3 font-semibold">Petunjuk</th>
                  <th className="px-3.5 py-3 font-semibold">Outcome</th>
                  <th className="px-3.5 py-3 font-semibold text-right">Success</th>
                  {onRequestDeleteSession && (
                    <th className="px-3.5 py-3 font-semibold text-right">Aksi</th>
                  )}
                </tr>
              </thead>
            <tbody className="divide-y divide-ios-sep tabular-nums">
              {sortedQuant.length === 0 ? (
                <tr>
                  <td
                    colSpan={onRequestDeleteSession ? 10 : 9}
                    className="px-4 py-6 text-center text-ios-secondary"
                  >
                    Belum ada data percobaan pada task ini.
                  </td>
                </tr>
              ) : (
                sortedQuant.map((q) => {
                  const barPct = Math.min(100, Math.round((q.durationSec / task.maxDurationSec) * 100));
                  return (
                    <tr key={q.resultId} className="group hover:bg-ios-fill-secondary transition-colors">
                      <td className="sticky left-0 z-10 bg-ios-surface group-hover:bg-ios-fill-secondary border-r border-ios-sep px-3 py-2.5 font-semibold text-ios-ink transition-colors">
                        {onSelectRespondent ? (
                          <button
                            type="button"
                            onClick={() => onSelectRespondent(q.sessionId)}
                            className="hover:text-mz-accent hover:underline cursor-pointer"
                          >
                            {q.participantCode}
                          </button>
                        ) : (
                          q.participantCode
                        )}
                      </td>
                      <td className="px-3 py-2.5 relative min-w-[110px] text-right">
                        <div
                          className="absolute inset-y-1.5 left-1 bg-ios-fill-secondary rounded-md pointer-events-none"
                          style={{ width: `calc(${barPct}% - 8px)` }}
                        />
                        <span className="relative z-10 text-ios-ink">{q.durationSec.toFixed(2)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-ios-ink">{q.clickCount}</td>
                      <td
                        className={`px-3 py-2.5 text-right ${
                          q.wrongClickCount > 0
                            ? 'text-rose-700 dark:text-rose-300 font-semibold'
                            : 'text-ios-secondary'
                        }`}
                      >
                        {q.wrongClickCount}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right ${
                          q.offPathCount > 0
                            ? 'text-amber-800 dark:text-amber-300 font-semibold'
                            : 'text-ios-secondary'
                        }`}
                      >
                        {q.offPathCount}
                      </td>
                      <td className="px-3 py-2.5 text-right text-ios-ink">
                        {q.rageClickCount} / {q.deadClickCount}
                      </td>
                      <td className="px-3 py-2.5">
                        <HintSourceBadge source={q.hintSource} />
                      </td>
                      <td className="px-3 py-2.5">
                        <MissionStatusBadge status={q.status} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                            q.successRatePct === 100
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                          }`}
                        >
                          {q.successRatePct}%
                        </span>
                      </td>
                      {onRequestDeleteSession && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onRequestDeleteSession({
                                sessionId: q.sessionId,
                                participantCode: q.participantCode,
                              })
                            }
                            aria-label={`Hapus sesi ${q.participantCode}`}
                            title={`Hapus sesi ${q.participantCode}`}
                            className="ios-touch-target inline-flex items-center justify-center p-1.5 rounded-lg border border-transparent text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
              {task.quantitative.length > 0 && (
                <tr className="bg-mz-tile font-semibold text-mz-ink border-t-2 border-mz-border">
                  <td className="sticky left-0 z-10 bg-mz-tile border-r border-mz-border px-3.5 py-2.5">
                    Rata-rata / Total
                  </td>
                  <td className="px-3.5 py-2.5 text-right">{task.summary.avgDurationSec.toFixed(2)}</td>
                  <td className="px-3.5 py-2.5 text-right">{task.summary.avgClicks}</td>
                  <td className="px-3.5 py-2.5 text-right">{task.summary.wrongClickTotal}</td>
                  <td className="px-3.5 py-2.5 text-right">{task.summary.offPathTotal}</td>
                  <td className="px-3.5 py-2.5 text-right">
                    {task.summary.rageClickTotal} / {task.summary.deadClickTotal}
                  </td>
                  <td className="px-3.5 py-2.5 text-mz-muted">-</td>
                  <td className="px-3.5 py-2.5 text-mz-muted">-</td>
                  <td className="px-3.5 py-2.5 text-right">{task.summary.successRatePct}%</td>
                  {onRequestDeleteSession && (
                    <td className="px-3.5 py-2.5 text-right text-mz-muted">-</td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      </div>

      {/* Qualitative & Task Issue Table */}
      <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-mz-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-semibold text-mz-ink">
              Kualitatif & Task Issue: Task {task.orderIndex}
            </h3>
            {saveStatus === 'saving' ? (
              <span className="text-[11px] text-mz-muted">Menyimpan...</span>
            ) : saveStatus === 'saved' ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                />
                Tersimpan
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-mz-ink cursor-pointer">
              <input
                type="checkbox"
                checked={onlyIssues}
                onChange={(e) => setOnlyIssues(e.target.checked)}
              />
              Hanya Bermasalah
            </label>
            <a
              href={csvHref('qualitative', task.missionId)}
              className={buttonClasses({ variant: 'secondary', size: 'xs' })}
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              CSV
            </a>
          </div>
        </div>

        {(task.feedbackTagCounts?.length ?? 0) > 0 && (
          <div className="px-4 py-2.5 border-b border-mz-border bg-mz-tile/60 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-mz-muted font-medium mr-1">Tag Cepat Responden:</span>
            {task.feedbackTagCounts!.map((item) => (
              <span
                key={item.tag}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-mz-border bg-mz-surface text-mz-ink"
              >
                <span>{item.tag}</span>
                <strong className="tabular-nums text-mz-muted">{item.count}</strong>
              </span>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-mz-tile text-mz-muted border-b border-mz-border text-[11px] uppercase tracking-wider">
              <tr>
                <th className="sticky left-0 z-10 bg-mz-tile border-r border-mz-border px-3.5 py-3 font-semibold">
                  Responden
                </th>
                <th className="px-3.5 py-3 font-semibold">Status</th>
                <th className="px-3.5 py-3 font-semibold text-center">SEQ</th>
                <th className="px-3.5 py-3 font-semibold">Feedback Responden</th>
                <th className="px-3.5 py-3 font-semibold min-w-[200px]">Task Issue</th>
                <th className="px-3.5 py-3 font-semibold min-w-[200px]">Catatan Peneliti</th>
                <th className="px-3.5 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ios-sep">
              {qualRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-ios-secondary">
                    {onlyIssues
                      ? 'Tidak ada baris bermasalah pada task ini.'
                      : 'Belum ada data kualitatif pada task ini.'}
                  </td>
                </tr>
              ) : (
                qualRows.map((q) => (
                  <tr key={q.resultId} className="group align-top hover:bg-ios-fill-secondary">
                    <td className="sticky left-0 z-10 bg-ios-surface group-hover:bg-ios-fill-secondary border-r border-ios-sep px-3 py-2.5 font-semibold text-ios-ink tabular-nums transition-colors">
                      {onSelectRespondent ? (
                        <button
                          type="button"
                          onClick={() => onSelectRespondent(q.sessionId)}
                          className="hover:text-mz-accent hover:underline cursor-pointer"
                        >
                          {q.participantCode}
                        </button>
                      ) : (
                        q.participantCode
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <MissionStatusBadge status={q.status} />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <SeqScoreBadge score={q.seqScore} />
                    </td>
                    <td className="px-3 py-2.5 text-ios-ink max-w-xs">
                      <div className="space-y-1">
                        {q.feedbackTags && q.feedbackTags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {q.feedbackTags.map((tag) => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 text-[11px] rounded-full bg-ios-fill-secondary border border-ios-sep text-ios-ink"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                        <div>{q.feedbackText || (q.feedbackTags?.length ? '' : '-')}</div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 space-y-1.5">
                      {q.autoFlags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {q.autoFlags.map((flag) => (
                            <span
                              key={flag}
                              className="px-1.5 py-0.5 text-[11px] font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                            >
                              {flag}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          list={`utest-study-issues-list-${task.missionId}`}
                          defaultValue={q.usabilityIssue}
                          aria-label={`Label isu untuk ${q.participantCode}`}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          onBlur={(e) => {
                            if (e.target.value !== q.usabilityIssue) {
                              void saveQualitative(q.resultId, { usabilityIssue: e.target.value });
                            }
                          }}
                          placeholder="Label isu..."
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-ios-sep rounded-lg bg-ios-surface text-ios-ink placeholder:text-ios-secondary/75 focus:outline-none focus:border-ios-ink"
                        />
                        {q.usabilityIssue.trim() !== '' &&
                          !existingIssueTitles.has(q.usabilityIssue.trim().toLowerCase()) && (
                            <button
                              type="button"
                              disabled={promotingId === q.resultId}
                              title="Promosikan ke papan Sintesis Isu UX"
                              onClick={() =>
                                void promoteInlineIssue(
                                  q.resultId,
                                  task.missionId,
                                  q.usabilityIssue,
                                  q.participantCode,
                                  q.researcherNote,
                                )
                              }
                              className="shrink-0 inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-mz-border bg-mz-tile text-[10.5px] font-medium text-mz-ink hover:bg-mz-surface cursor-pointer"
                            >
                              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                              Isu
                            </button>
                          )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <textarea
                        rows={1}
                        defaultValue={q.researcherNote}
                        aria-label={`Catatan peneliti untuk ${q.participantCode}`}
                        onFocus={(e) => {
                          e.currentTarget.rows = 3;
                        }}
                        onBlur={(e) => {
                          e.currentTarget.rows = 1;
                          if (e.target.value !== q.researcherNote) {
                            void saveQualitative(q.resultId, { researcherNote: e.target.value });
                          }
                        }}
                        placeholder="Catatan..."
                        className="w-full px-2.5 py-1.5 text-xs border border-ios-sep rounded-lg bg-ios-surface text-ios-ink placeholder:text-ios-secondary/75 resize-none focus:outline-none focus:border-ios-ink transition-[border-color,background-color] duration-150"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <Link
                          to={`/studies/${studyId}/sessions/${q.sessionId}?missionId=${task.missionId}`}
                          className={buttonClasses({ variant: 'secondary', size: 'xs' })}
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                          Replay
                        </Link>
                        {onRequestDeleteSession && (
                          <button
                            type="button"
                            onClick={() =>
                              onRequestDeleteSession({
                                sessionId: q.sessionId,
                                participantCode: q.participantCode,
                              })
                            }
                            aria-label={`Hapus sesi ${q.participantCode}`}
                            title={`Hapus sesi ${q.participantCode}`}
                            className="ios-touch-target inline-flex items-center justify-center p-1.5 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <datalist id={`utest-study-issues-list-${task.missionId}`}>
          {studyIssues.map((iss) => (
            <option key={iss.id} value={iss.title} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
