import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Copy, Download, FileSpreadsheet, FileText } from 'lucide-react';
import type { SusInterpretation } from '@utest/shared';
import { apiFetch, type StudyListItem } from '../api/client.js';
import { Modal } from './Modal.js';
import { useToast } from './ToastProvider.js';
import { Button, Select, TabList, buttonClasses } from './ui/index.js';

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
  if (score === null) return 'bg-ios-fill-secondary text-ios-secondary border-ios-sep';
  if (score > 70) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
  }
  if (score >= 50) {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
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
      cls: 'bg-ios-fill-secondary text-ios-secondary border-ios-sep',
    };
  }
  const improved = higherIsBetter ? rounded > 0 : rounded < 0;
  const sign = rounded > 0 ? '+' : '';
  return {
    text: `${sign}${rounded.toFixed(1)}${unit}`,
    cls: improved
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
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
          a.avgSusScore !== null ? a.avgSusScore.toFixed(1) : '-',
          b.avgSusScore !== null ? b.avgSusScore.toFixed(1) : '-',
          a.avgSusScore !== null && b.avgSusScore !== null
            ? (b.avgSusScore - a.avgSusScore).toFixed(1)
            : '-',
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
          r.avgSusScore !== null ? r.avgSusScore.toFixed(1) : '-',
          r.susInterpretation?.grade ?? '-',
          r.susInterpretation?.acceptability ?? '-',
        ].join('\t'),
      ),
      [
        `Gabungan (${overall.studyCount} studi)`,
        `${overall.completedCount}/${overall.totalSessions}`,
        `${overall.overallCompletionRate}%`,
        overall.avgSusScore !== null ? overall.avgSusScore.toFixed(1) : '-',
        overall.susInterpretation?.grade ?? '-',
        overall.susInterpretation?.acceptability ?? '-',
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
  const pdfReportHref = hasSelection
    ? `/studies/combined-report?ids=${encodeURIComponent(idsParam)}`
    : undefined;

  const studyA = summaryQuery.data?.studies.find((s) => s.studyId === studyAId) ?? null;
  const studyB = summaryQuery.data?.studies.find((s) => s.studyId === studyBId) ?? null;

  return (
    <Modal open={open} title="Ringkasan & Ekspor Gabungan" onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="max-h-[75vh] overflow-y-auto space-y-4 pr-0.5">
        <TabList
          variant="segmented"
          idPrefix="combined-mode"
          ariaLabel="Mode ringkasan gabungan"
          value={mode}
          onChange={setMode}
          items={[
            { id: 'combine', label: 'Gabungkan' },
            { id: 'compare', label: 'Bandingkan (Before vs After)' },
          ]}
        />

        {mode === 'combine' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ios-ink tabular-nums">
                Pilih Studi ({selectedIds.length}/{studies.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(studies.slice(0, 20).map((s) => s.id))}
                  className="text-xs font-medium text-ios-ink hover:underline cursor-pointer"
                >
                  Pilih Semua
                </button>
                <span className="text-ios-sep-strong" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-medium text-ios-secondary hover:text-ios-ink cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto border border-ios-sep rounded-2xl divide-y divide-ios-sep bg-ios-surface">
              {studies.map((study) => {
                const checked = selectedIds.includes(study.id);
                return (
                  <label
                    key={study.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-ios-fill-secondary cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudy(study.id)}
                        className="h-3.5 w-3.5 rounded"
                      />
                      <span className="text-xs font-medium text-ios-ink truncate">
                        {study.title}
                      </span>
                    </span>
                    <span className="text-[11px] text-ios-secondary tabular-nums shrink-0">
                      {study.completedCount} resp · SUS{' '}
                      {study.avgSusScore !== null ? study.avgSusScore.toFixed(1) : '-'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-end bg-ios-fill-secondary border border-ios-sep rounded-2xl p-3">
            <div className="sm:col-span-5">
              <label htmlFor="compare-study-a" className="block text-[11px] font-medium text-ios-secondary mb-1">
                Studi A (Before)
              </label>
              <Select
                id="compare-study-a"
                controlSize="sm"
                value={studyAId}
                onChange={(e) => setStudyAId(e.target.value)}
                className="w-full"
              >
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-1 flex justify-center">
              <Button
                variant="secondary"
                size="icon"
                title="Tukar studi"
                aria-label="Tukar Studi A dan B"
                onClick={() => {
                  const prevA = studyAId;
                  setStudyAId(studyBId);
                  setStudyBId(prevA);
                }}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="compare-study-b" className="block text-[11px] font-medium text-ios-secondary mb-1">
                Studi B (After)
              </label>
              <Select
                id="compare-study-b"
                controlSize="sm"
                value={studyBId}
                onChange={(e) => setStudyBId(e.target.value)}
                className="w-full"
              >
                {studies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}

        {!hasSelection ? (
          <div className="border border-ios-sep rounded-2xl bg-ios-fill-secondary px-4 py-6 text-center text-xs text-ios-secondary">
            Pilih minimal 1 studi untuk melihat ringkasan.
          </div>
        ) : summaryQuery.isLoading ? (
          <div className="space-y-3" aria-hidden="true">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 bg-ios-fill rounded-xl animate-pulse" />
              ))}
            </div>
            <div className="h-36 bg-ios-fill rounded-2xl animate-pulse" />
          </div>
        ) : summaryQuery.isError ? (
          <div
            role="alert"
            className="border border-rose-200 dark:border-rose-500/30 rounded-xl bg-rose-50 dark:bg-rose-500/15 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
          >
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
                <div className="border border-ios-sep rounded-2xl p-3.5 bg-ios-surface space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-ios-secondary">
                    <span>Skor SUS</span>
                    {susDelta && (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${susDelta.cls}`}
                      >
                        {susDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-ios-ink tabular-nums">
                    {studyA.avgSusScore !== null ? studyA.avgSusScore.toFixed(1) : '-'} →{' '}
                    {studyB.avgSusScore !== null ? studyB.avgSusScore.toFixed(1) : '-'}
                  </div>
                </div>

                <div className="border border-ios-sep rounded-2xl p-3.5 bg-ios-surface space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-ios-secondary">
                    <span>Completion Rate</span>
                    {compDelta && (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${compDelta.cls}`}
                      >
                        {compDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-ios-ink tabular-nums">
                    {studyA.completionRate}% → {studyB.completionRate}%
                  </div>
                </div>

                <div className="border border-ios-sep rounded-2xl p-3.5 bg-ios-surface space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-ios-secondary">
                    <span>Rata-rata Durasi Task</span>
                    {durDelta && (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium tabular-nums ${durDelta.cls}`}
                      >
                        {durDelta.text}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-ios-ink tabular-nums">
                    {durA} dtk → {durB} dtk
                  </div>
                </div>

                <div className="border border-ios-sep rounded-2xl p-3.5 bg-ios-surface space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-ios-secondary">
                    <span>Responden Selesai</span>
                    <span className="px-2 py-0.5 rounded-full border border-ios-sep bg-ios-fill-secondary text-ios-ink text-[11px] font-medium tabular-nums">
                      {respDiff > 0 ? `+${respDiff}` : respDiff}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-ios-ink tabular-nums">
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
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3">
                <div className="text-[11px] text-ios-secondary">Studi</div>
                <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                  {summaryQuery.data.overall.studyCount}
                </div>
              </div>
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3">
                <div className="text-[11px] text-ios-secondary">Responden</div>
                <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                  {summaryQuery.data.overall.completedCount}/{summaryQuery.data.overall.totalSessions}
                </div>
              </div>
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3">
                <div className="text-[11px] text-ios-secondary">Completion</div>
                <div className="text-lg font-semibold text-ios-ink tabular-nums mt-0.5">
                  {summaryQuery.data.overall.overallCompletionRate}%
                </div>
              </div>
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3">
                <div className="text-[11px] text-ios-secondary">SUS Gabungan</div>
                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                  <span className="text-lg font-semibold text-ios-ink tabular-nums">
                    {summaryQuery.data.overall.avgSusScore !== null
                      ? summaryQuery.data.overall.avgSusScore.toFixed(1)
                      : '-'}
                  </span>
                  {summaryQuery.data.overall.susInterpretation && (
                    <span
                      className={`text-[11px] font-medium px-1.5 py-0.5 rounded-md border ${susBadgeClass(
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

            <div className="border border-ios-sep rounded-2xl overflow-x-auto bg-ios-surface">
              <table className="w-full text-xs text-left">
                <thead className="bg-ios-fill-secondary border-b border-ios-sep text-ios-secondary">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Studi</th>
                    <th className="px-3 py-2.5 font-medium text-right">Responden</th>
                    <th className="px-3 py-2.5 font-medium text-right">Completion</th>
                    <th className="px-3 py-2.5 font-medium text-right">SUS</th>
                    <th className="px-3.5 py-2.5 font-medium">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ios-sep">
                  {summaryQuery.data.studies.map((row) => (
                    <tr key={row.studyId} className="hover:bg-ios-fill-secondary">
                      <td className="px-3.5 py-2.5 font-medium text-ios-ink max-w-[220px] truncate">
                        {row.title}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ios-ink">
                        {row.completedCount}/{row.totalSessions}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ios-ink">
                        {row.completionRate}%
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border font-medium ${susBadgeClass(
                            row.avgSusScore,
                          )}`}
                        >
                          {row.avgSusScore !== null ? row.avgSusScore.toFixed(1) : '-'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-ios-secondary">
                        {row.susInterpretation
                          ? `${row.susInterpretation.grade} (${row.susInterpretation.acceptability})`
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-ios-fill-secondary border-t-2 border-ios-sep font-semibold text-ios-ink">
                  <tr>
                    <td className="px-3.5 py-2.5">
                      Gabungan ({summaryQuery.data.overall.studyCount} studi)
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {summaryQuery.data.overall.completedCount}/
                      {summaryQuery.data.overall.totalSessions}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {summaryQuery.data.overall.overallCompletionRate}%
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {summaryQuery.data.overall.avgSusScore !== null
                        ? summaryQuery.data.overall.avgSusScore.toFixed(1)
                        : '-'}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {summaryQuery.data.overall.susInterpretation
                        ? `${summaryQuery.data.overall.susInterpretation.grade} (${summaryQuery.data.overall.susInterpretation.acceptability})`
                        : '-'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        ) : null}
      </div>

      <div className="border-t border-ios-sep pt-3 flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={!summaryQuery.data}
          onClick={handleCopySummary}
        >
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          Salin Ringkasan
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={pdfReportHref ?? '/studies/combined-report'}
            onClick={(e) => {
              if (!hasSelection) e.preventDefault();
              else onClose();
            }}
            aria-disabled={!hasSelection}
            className={buttonClasses({
              variant: 'secondary',
              size: 'sm',
              className: !hasSelection ? 'opacity-45 pointer-events-none' : '',
            })}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            PDF Akademik Gabungan
          </Link>
          <a
            href={csvHref}
            onClick={(e) => {
              if (!hasSelection) e.preventDefault();
            }}
            aria-disabled={!hasSelection}
            className={buttonClasses({
              variant: 'secondary',
              size: 'sm',
              className: !hasSelection ? 'opacity-45 pointer-events-none' : '',
            })}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            CSV SUS
          </a>
          <a
            href={xlsxHref}
            onClick={(e) => {
              if (!hasSelection) e.preventDefault();
            }}
            aria-disabled={!hasSelection}
            className={buttonClasses({
              variant: 'primary',
              size: 'sm',
              className: !hasSelection ? 'opacity-45 pointer-events-none' : '',
            })}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            Export Excel (.xlsx)
          </a>
        </div>
      </div>
    </Modal>
  );
}
