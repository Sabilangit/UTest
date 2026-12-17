import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, Play } from 'lucide-react';
import { apiFetch } from '../api/client.js';
import { copyTableToClipboard } from '../utils/copyTable.js';
import { useToast } from './ToastProvider.js';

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
    autoFlags: string[];
    usabilityIssue: string;
    researcherNote: string;
  }[];
}

const HINT_LABEL: Record<string, string> = {
  none: 'Tidak',
  manual: 'Hint Manual',
  auto_strict_guard: 'Auto: Salah Klik',
  auto_friction: 'Auto: Friksi',
  auto_off_path: 'Auto: Nyasar',
};

export function TaskReportTables({
  studyId,
  tasks,
  initialTaskIdx = 0,
  onQualitativeUpdated,
}: {
  studyId: string;
  tasks: TaskTableData[];
  initialTaskIdx?: number;
  onQualitativeUpdated: () => void;
}) {
  const { toast } = useToast();
  const [selectedIdx, setSelectedIdx] = useState(initialTaskIdx);
  const [onlyIssues, setOnlyIssues] = useState(false);

  useEffect(() => {
    setSelectedIdx(initialTaskIdx);
  }, [initialTaskIdx]);

  if (tasks.length === 0) {
    return (
      <div className="bg-white border border-zinc-200 rounded-lg p-6 text-sm text-zinc-500 text-center">
        Belum ada task pada studi ini.
      </div>
    );
  }

  const task = tasks[selectedIdx] ?? tasks[0];
  const qualRows = onlyIssues
    ? task.qualitative.filter((q) => q.autoFlags.length > 0 || q.usabilityIssue.trim() !== '')
    : task.qualitative;

  const saveQualitative = async (
    resultId: string,
    payload: { usabilityIssue?: string; researcherNote?: string },
  ) => {
    try {
      await apiFetch(`/api/studies/${studyId}/mission-results/${resultId}/qualitative`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      toast('Catatan disimpan');
      onQualitativeUpdated();
    } catch {
      toast('Gagal menyimpan catatan', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Task Selector Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {tasks.map((t, idx) => {
          const active = idx === selectedIdx;
          const issues = t.issueSummary.issueFlaggedCount;
          return (
            <button
              key={t.missionId}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedIdx(idx)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                active
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <span>Task {t.orderIndex}</span>
              {issues > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                    active
                      ? 'bg-amber-400 text-zinc-950'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {issues} isu
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 6-stat Issue Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: 'Sukses Murni', val: task.issueSummary.unassistedSuccessCount, cls: 'text-emerald-700' },
          { label: 'Hint Manual', val: task.issueSummary.manualHintCount, cls: 'text-amber-700' },
          { label: 'Auto-Hint', val: task.issueSummary.autoHintCount, cls: 'text-amber-700' },
          { label: 'Salah Klik/Nyasar', val: task.issueSummary.wrongOrOffPathCount, cls: 'text-rose-700' },
          { label: 'Rage/Dead Click', val: task.issueSummary.rageOrDeadCount, cls: 'text-rose-700' },
          { label: 'Gagal', val: task.issueSummary.failedCount, cls: 'text-rose-700' },
        ].map((s) => (
          <div key={s.label} className="bg-white border border-zinc-200 rounded-lg px-3 py-2.5">
            <div className="text-[11px] text-zinc-500">{s.label}</div>
            <div className={`text-lg font-semibold tabular-nums mt-0.5 ${s.cls}`}>{s.val}</div>
          </div>
        ))}
      </div>

      {/* Quantitative Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Tabel Kuantitatif — Task {task.orderIndex}: {task.title}
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await copyTableToClipboard(
                  ['Responden', 'Waktu (dtk)', 'Klik', 'Salah Klik', 'Rage/Dead', 'Petunjuk', 'Status', 'Success Rate'],
                  task.quantitative.map((q) => [
                    q.participantCode,
                    q.durationSec,
                    q.clickCount,
                    q.wrongClickCount,
                    `${q.rageClickCount}/${q.deadClickCount}`,
                    HINT_LABEL[q.hintSource] ?? q.hintSource,
                    q.status,
                    `${q.successRatePct}%`,
                  ]),
                );
                toast('Tabel kuantitatif disalin');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              Salin Tabel
            </button>
            <a
              href={`/api/studies/${studyId}/export.csv?type=quantitative&missionId=${task.missionId}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
              <tr>
                <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2.5 font-medium">
                  Responden
                </th>
                <th className="px-3 py-2.5 font-medium text-right">Waktu (dtk)</th>
                <th className="px-3 py-2.5 font-medium text-right">Klik</th>
                <th className="px-3 py-2.5 font-medium text-right">Salah Klik</th>
                <th className="px-3 py-2.5 font-medium text-right">Rage / Dead</th>
                <th className="px-3 py-2.5 font-medium">Petunjuk</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium text-right">Success Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 tabular-nums">
              {task.quantitative.map((q) => {
                const barPct = Math.min(100, Math.round((q.durationSec / task.maxDurationSec) * 100));
                return (
                  <tr key={q.resultId} className="hover:bg-zinc-50/80 transition-colors">
                    <td className="sticky left-0 z-10 bg-white border-r border-zinc-200 px-3 py-2 font-semibold text-zinc-900">
                      {q.participantCode}
                    </td>
                    <td className="px-3 py-2 relative min-w-[110px] text-right">
                      <div
                        className="absolute inset-y-1 left-1 bg-zinc-100 rounded-sm pointer-events-none"
                        style={{ width: `calc(${barPct}% - 8px)` }}
                      />
                      <span className="relative z-10">{q.durationSec.toFixed(2)}</span>
                    </td>
                    <td className="px-3 py-2 text-right">{q.clickCount}</td>
                    <td className={`px-3 py-2 text-right ${q.wrongClickCount > 0 ? 'text-rose-700 font-semibold' : ''}`}>
                      {q.wrongClickCount}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {q.rageClickCount} / {q.deadClickCount}
                    </td>
                    <td className="px-3 py-2">{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                    <td className="px-3 py-2">{q.status}</td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                          q.successRatePct === 100
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {q.successRatePct}%
                      </span>
                    </td>
                  </tr>
                );
              })}
              {task.quantitative.length > 0 && (
                <tr className="bg-zinc-50 font-semibold text-zinc-900 border-t border-zinc-200">
                  <td className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2">
                    Rata-rata / Total
                  </td>
                  <td className="px-3 py-2 text-right">{task.summary.avgDurationSec.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right">{task.summary.avgClicks}</td>
                  <td className="px-3 py-2 text-right">{task.summary.wrongClickTotal}</td>
                  <td className="px-3 py-2 text-right">
                    {task.summary.rageClickTotal} / {task.summary.deadClickTotal}
                  </td>
                  <td className="px-3 py-2">—</td>
                  <td className="px-3 py-2">—</td>
                  <td className="px-3 py-2 text-right">{task.summary.successRatePct}%</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Qualitative & Task Issue Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Tabel Kualitatif & Task Issue — Task {task.orderIndex}
          </h3>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyIssues}
                onChange={(e) => setOnlyIssues(e.target.checked)}
                className="accent-zinc-900"
              />
              Hanya Bermasalah
            </label>
            <a
              href={`/api/studies/${studyId}/export.csv?type=qualitative&missionId=${task.missionId}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
              <tr>
                <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2.5 font-medium">
                  Responden
                </th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">SEQ</th>
                <th className="px-3 py-2.5 font-medium">Feedback Responden</th>
                <th className="px-3 py-2.5 font-medium min-w-[200px]">Task Issue</th>
                <th className="px-3 py-2.5 font-medium min-w-[200px]">Catatan Peneliti</th>
                <th className="px-3 py-2.5 font-medium">Replay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {qualRows.map((q) => (
                <tr key={q.resultId} className="align-top hover:bg-zinc-50/70">
                  <td className="sticky left-0 z-10 bg-white border-r border-zinc-200 px-3 py-2.5 font-semibold text-zinc-900 tabular-nums">
                    {q.participantCode}
                  </td>
                  <td className="px-3 py-2.5">{q.status}</td>
                  <td className="px-3 py-2.5 tabular-nums">{q.seqScore ?? '—'}</td>
                  <td className="px-3 py-2.5 text-zinc-700 max-w-xs">{q.feedbackText || '—'}</td>
                  <td className="px-3 py-2.5 space-y-1.5">
                    {q.autoFlags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {q.autoFlags.map((flag) => (
                          <span
                            key={flag}
                            className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-50 text-amber-800 border border-amber-200"
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      defaultValue={q.usabilityIssue}
                      onBlur={(e) => {
                        if (e.target.value !== q.usabilityIssue) {
                          void saveQualitative(q.resultId, { usabilityIssue: e.target.value });
                        }
                      }}
                      placeholder="Label isu..."
                      className="w-full px-2 py-1 text-xs border border-zinc-200 rounded bg-white focus:outline-none focus:border-zinc-900"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <textarea
                      rows={1}
                      defaultValue={q.researcherNote}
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
                      className="w-full px-2 py-1 text-xs border border-zinc-200 rounded bg-white resize-none focus:outline-none focus:border-zinc-900 transition-all"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <Link
                      to={`/studies/${studyId}/sessions/${q.sessionId}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    >
                      <Play className="w-3 h-3" />
                      Replay
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
