import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, Copy, Download, FileSpreadsheet } from 'lucide-react';
import type { SusInterpretation } from '@utest/shared';
import { apiFetch, type StudyListItem } from '../api/client.js';
import { Modal } from './Modal.js';
import { useToast } from './ToastProvider.js';

interface CombinedReportModalProps {
  open: boolean;
  studies: StudyListItem[];
  onClose: () => void;
}

interface CombinedSummaryResponse {
  overall: {
    studyCount: number;
    totalSessions: number;
    completedCount: number;
    overallCompletionRate: number;
    susCount: number;
    avgSusScore: number | null;
    susInterpretation: SusInterpretation | null;
  };
  studies: {
    studyId: string;
    shortCode: string;
    title: string;
    baseUrl: string;
    taskCount: number;
    totalSessions: number;
    completedCount: number;
    completionRate: number;
    avgTaskDurationSec?: number;
    susCount: number;
    avgSusScore: number | null;
    susInterpretation: SusInterpretation | null;
  }[];
}

function susBadgeClass(score: number | null): string {
  if (score === null) return 'bg-zinc-100 text-zinc-600 border-zinc-200';
  if (score >= 68) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (score >= 50) return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

function formatDeltaBadge(
  delta: number | null,
  unit: string,
  higherIsBetter: boolean,
): { text: string; cls: string } | null {
  if (delta === null || !Number.isFinite(delta)) return null;
  const rounded = Math.round(delta * 10) / 10;
  if (rounded === 0) {
    return {
      text: `0${unit}`,
      cls: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    };
  }
  const improved = higherIsBetter ? rounded > 0 : rounded < 0;
  const sign = rounded > 0 ? '+' : '';
  return {
    text: `${sign}${rounded.toFixed(1)}${unit}`,
    cls: improved
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-rose-50 text-rose-700 border-rose-200',
  };
}

export function CombinedReportModal({ open, studies, onClose }: CombinedReportModalProps) {
  const { toast } = useToast();
  const [mode, setMode] = useState<'combine' | 'compare'>('combine');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [studyAId, setStudyAId] = useState('');
  const [studyBId, setStudyBId] = useState('');

  useEffect(() => {
    if (open) {
      setSelectedIds(studies.slice(0, 20).map((s) => s.id));
      setStudyAId(studies[0]?.id ?? '');
      setStudyBId(studies[1]?.id ?? studies[0]?.id ?? '');
    }
  }, [open, studies]);

  const activeIds =
    mode === 'compare'
      ? Array.from(new Set([studyAId, studyBId].filter(Boolean)))
      : selectedIds;
  const idsParam = activeIds.join(',');

  const summaryQuery = useQuery({
    queryKey: ['combined-summary', idsParam],
    queryFn: () =>
      apiFetch<CombinedSummaryResponse>(
        `/api/studies/combined/summary?ids=${encodeURIComponent(idsParam)}`,
      ),
    enabled: open && activeIds.length > 0,
  });

  const toggleStudy = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 20) {
        toast('Maksimal 20 studi dapat digabungkan sekaligus', 'error');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleCopySummary = async () => {
    if (!summaryQuery.data) return;
    if (mode === 'compare') {
      const a = summaryQuery.data.studies.find((s) => s.studyId === studyAId);
      const b = summaryQuery.data.studies.find((s) => s.studyId === studyBId);
      if (!a || !b) return;
      const lines = [
        ['Metrik', `${a.title} (Before)`, `${b.title} (After)`, 'Delta'].join('\t'),
        [
          'Skor SUS',
          a.avgSusScore !== null ? a.avgSusScore.toFixed(1) : '—',
          b.avgSusScore !== null ? b.avgSusScore.toFixed(1) : '—',
          a.avgSusScore !== null && b.avgSusScore !== null
            ? (b.avgSusScore - a.avgSusScore).toFixed(1)
            : '—',
        ].join('\t'),
        [
          'Completion Rate (%)',
          `${a.completionRate}%`,
          `${b.completionRate}%`,
          `${(b.completionRate - a.completionRate).toFixed(1)}%`,
        ].join('\t'),
        [
          'Rata-rata Durasi (dtk)',
          a.avgTaskDurationSec ?? 0,
          b.avgTaskDurationSec ?? 0,
          ((b.avgTaskDurationSec ?? 0) - (a.avgTaskDurationSec ?? 0)).toFixed(1),
        ].join('\t'),
        [
          'Responden Selesai',
          `${a.completedCount}/${a.totalSessions}`,
          `${b.completedCount}/${b.totalSessions}`,
          b.completedCount - a.completedCount,
        ].join('\t'),
      ];
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Perbandingan Before vs After disalin');
      return;
    }

    const { overall, studies: rows } = summaryQuery.data;
    const lines = [
      ['Studi', 'Responden', 'Completion (%)', 'Rata-rata SUS', 'Grade', 'Kategori'].join('\t'),
      ...rows.map((r) =>
        [
          r.title,
          `${r.completedCount}/${r.totalSessions}`,
          `${r.completionRate}%`,
          r.avgSusScore !== null ? r.avgSusScore.toFixed(1) : '—',
          r.susInterpretation?.grade ?? '—',
          r.susInterpretation?.acceptability ?? '—',
        ].join('\t'),
      ),
      [
        `Gabungan (${overall.studyCount} studi)`,
        `${overall.completedCount}/${overall.totalSessions}`,
        `${overall.overallCompletionRate}%`,
        overall.avgSusScore !== null ? overall.avgSusScore.toFixed(1) : '—',
        overall.susInterpretation?.grade ?? '—',
        overall.susInterpretation?.acceptability ?? '—',
      ].join('\t'),
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    toast('Ringkasan disalin');
  };

  const hasSelection = activeIds.length > 0;
  const xlsxHref = hasSelection
    ? `/api/studies/combined/export.xlsx?ids=${encodeURIComponent(idsParam)}`
    : undefined;
  const csvHref = hasSelection
    ? `/api/studies/combined/export.csv?ids=${encodeURIComponent(idsParam)}&type=sus_calc`
    : undefined;

  const studyA = summaryQuery.data?.studies.find((s) => s.studyId === studyAId) ?? null;
  const studyB = summaryQuery.data?.studies.find((s) => s.studyId === studyBId) ?? null;

  return (
    <Modal open={open} title="Ringkasan & Ekspor Gabungan" onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="max-h-[75vh] overflow-y-auto space-y-4 pr-0.5">
        <div className="inline-flex rounded-md border border-zinc-200 p-0.5 bg-zinc-50">
          <button
            type="button"
            aria-pressed={mode === 'combine'}
            onClick={() => setMode('combine')}
            className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
              mode === 'combine'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 hover:text-zinc-900 border border-transparent'
            }`}
          >
            Gabungkan
          </button>
          <button
            type="button"
            aria-pressed={mode === 'compare'}
            onClick={() => setMode('compare')}
            className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer transition-colors ${
              mode === 'compare'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 hover:text-zinc-900 border border-transparent'
            }`}
          >
            Bandingkan (Before vs After)
          </button>
        </div>

        {mode === 'combine' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-700 tabular-nums">
                Pilih Studi ({selectedIds.length}/{studies.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(studies.slice(0, 20).map((s) => s.id))}
                  className="text-xs font-medium text-zinc-700 hover:text-zinc-900 cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span className="text-zinc-300">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto border border-zinc-200 rounded-md divide-y divide-zinc-100">
              {studies.map((study) => {
                const checked = selectedIds.includes(study.id);
                return (
                  <label
                    key={study.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-zinc-50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudy(study.id)}
                        className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                      />
                      <span className="text-xs font-medium text-zinc-900 truncate">
                        {study.title}
                      </span>
                    </span>
                    <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {study.completedCount} resp · SUS{' '}
                      {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '—'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-end bg-zinc-50 border border-zinc-200 rounded-md p-3">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                Studi A (Before)
              </label>
              <select
                value={studyAId}
                onChange={(e) => setStudyAId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
              >
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-1 flex justify-center">
              <button
                type="button"
                title="Tukar studi"
                aria-label="Tukar Studi A dan B"
                onClick={() => {
                  const prevA = studyAId;
                  setStudyAId(studyBId);
                  setStudyBId(prevA);
                }}
                className="p-1.5 rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                Studi B (After)
              </label>
              <select
                value={studyBId}
                onChange={(e) => setStudyBId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
              >
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {!hasSelection ? (
          <div className="border border-zinc-200 rounded-md bg-zinc-50 px-4 py-6 text-center text-xs text-zinc-500">
            Pilih minimal 1 studi untuk melihat ringkasan.
          </div>
        ) : summaryQuery.isLoading ? (
          <div className="space-y-3" aria-hidden="true">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 bg-zinc-100 rounded-md animate-pulse" />
              ))}
            </div>
            <div className="h-36 bg-zinc-100 rounded-md animate-pulse" />
          </div>
        ) : summaryQuery.isError ? (
          <div className="border border-rose-200 rounded-md bg-rose-50 px-4 py-3 text-xs text-rose-700">
            Gagal memuat ringkasan gabungan.
          </div>
        ) : mode === 'compare' && studyA && studyB ? (
          (() => {
            const susDelta =
              studyA.avgSusScore !== null && studyB.avgSusScore !== null
                ? formatDeltaBadge(studyB.avgSusScore - studyA.avgSusScore, '', true)
                : null;
            const compDelta = formatDeltaBadge(
              studyB.completionRate - studyA.completionRate,
              '%',
              true,
            );
            const durA = studyA.avgTaskDurationSec ?? 0;
            const durB = studyB.avgTaskDurationSec ?? 0;
            const durDelta = formatDeltaBadge(durB - durA, ' dtk', false);
            const respDiff = studyB.completedCount - studyA.completedCount;

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-zinc-200 rounded-lg p-3.5 bg-white space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Skor SUS</span>
                    {susDelta && (
                      <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium tabular-nums ${susDelta.cls}`}>
                        {susDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {studyA.avgSusScore !== null ? studyA.avgSusScore.toFixed(1) : '—'} →{' '}
                    {studyB.avgSusScore !== null ? studyB.avgSusScore.toFixed(1) : '—'}
                  </div>
                </div>

                <div className="border border-zinc-200 rounded-lg p-3.5 bg-white space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Completion Rate</span>
                    {compDelta && (
                      <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium tabular-nums ${compDelta.cls}`}>
                        {compDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {studyA.completionRate}% → {studyB.completionRate}%
                  </div>
                </div>

                <div className="border border-zinc-200 rounded-lg p-3.5 bg-white space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Rata-rata Durasi Task</span>
                    {durDelta && (
                      <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium tabular-nums ${durDelta.cls}`}>
                        {durDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {durA} dtk → {durB} dtk
                  </div>
                </div>

                <div className="border border-zinc-200 rounded-lg p-3.5 bg-white space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Responden Selesai</span>
                    <span className="px-1.5 py-0.5 rounded border border-zinc-200 bg-zinc-50 text-zinc-700 text-[11px] font-medium tabular-nums">
                      {respDiff > 0 ? `+${respDiff}` : respDiff}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-zinc-900 tabular-nums">
                    {studyA.completedCount}/{studyA.totalSessions} → {studyB.completedCount}/
                    {studyB.totalSessions}
                  </div>
                </div>
              </div>
            );
          })()
        ) : summaryQuery.data ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3">
                <div className="text-[11px] text-zinc-500">Studi</div>
                <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {summaryQuery.data.overall.studyCount}
                </div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3">
                <div className="text-[11px] text-zinc-500">Responden</div>
                <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {summaryQuery.data.overall.completedCount}/{summaryQuery.data.overall.totalSessions}
                </div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3">
                <div className="text-[11px] text-zinc-500">Completion</div>
                <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
                  {summaryQuery.data.overall.overallCompletionRate}%
                </div>
              </div>
              <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3">
                <div className="text-[11px] text-zinc-500">SUS Gabungan</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-lg font-semibold text-zinc-900 tabular-nums">
                    {summaryQuery.data.overall.avgSusScore !== null
                      ? summaryQuery.data.overall.avgSusScore.toFixed(1)
                      : '—'}
                  </span>
                  {summaryQuery.data.overall.susInterpretation && (
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${susBadgeClass(
                        summaryQuery.data.overall.avgSusScore,
                      )}`}
                    >
                      {summaryQuery.data.overall.susInterpretation.grade} ·{' '}
                      {summaryQuery.data.overall.susInterpretation.acceptability}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="border border-zinc-200 rounded-md overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Studi</th>
                    <th className="px-3 py-2 font-medium text-right">Responden</th>
                    <th className="px-3 py-2 font-medium text-right">Completion</th>
                    <th className="px-3 py-2 font-medium text-right">SUS</th>
                    <th className="px-3 py-2 font-medium">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {summaryQuery.data.studies.map((row) => (
                    <tr key={row.studyId} className="hover:bg-zinc-50">
                      <td className="px-3 py-2 font-medium text-zinc-900 max-w-[220px] truncate">
                        {row.title}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-700">
                        {row.completedCount}/{row.totalSessions}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-700">
                        {row.completionRate}%
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded border font-medium ${susBadgeClass(
                            row.avgSusScore,
                          )}`}
                        >
                          {row.avgSusScore !== null ? row.avgSusScore.toFixed(1) : '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-zinc-600">
                        {row.susInterpretation
                          ? `${row.susInterpretation.grade} (${row.susInterpretation.acceptability})`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-zinc-50 border-t border-zinc-200 font-semibold text-zinc-900">
                  <tr>
                    <td className="px-3 py-2">
                      Gabungan ({summaryQuery.data.overall.studyCount} studi)
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {summaryQuery.data.overall.completedCount}/
                      {summaryQuery.data.overall.totalSessions}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {summaryQuery.data.overall.overallCompletionRate}%
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {summaryQuery.data.overall.avgSusScore !== null
                        ? summaryQuery.data.overall.avgSusScore.toFixed(1)
                        : '—'}
                    </td>
                    <td className="px-3 py-2">
                      {summaryQuery.data.overall.susInterpretation
                        ? `${summaryQuery.data.overall.susInterpretation.grade} (${summaryQuery.data.overall.susInterpretation.acceptability})`
                        : '—'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : null}
      </div>

      <div className="border-t border-zinc-100 pt-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={!summaryQuery.data}
          onClick={handleCopySummary}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          Salin Ringkasan
        </button>

        <div className="flex items-center gap-2">
          <a
            href={csvHref}
            onClick={(e) => {
              if (!hasSelection) e.preventDefault();
            }}
            aria-disabled={!hasSelection}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 ${
              !hasSelection ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            CSV SUS
          </a>
          <a
            href={xlsxHref}
            onClick={(e) => {
              if (!hasSelection) e.preventDefault();
            }}
            aria-disabled={!hasSelection}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 ${
              !hasSelection ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </a>
        </div>
      </div>
    </Modal>
  );
}
