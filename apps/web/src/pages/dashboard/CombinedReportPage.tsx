import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_COMBINED_TABLE_OPTIONS,
  createCombinedOptionsFromPreset,
  mergeReportBundles,
  type CombinedTableOptions,
  type CombinedTablePreset,
  type MergeableReportBundle,
  type ParticipantLabelMode,
  type TableMergeMode,
  type TaskAlignmentMode,
} from '@utest/shared';
import { apiFetch, type AuthUser, type StudyListItem } from '../../api/client.js';
import { BeforeAfterComparisonPreview } from '../../components/BeforeAfterComparisonPreview.js';
import { CombinedAcademicReportPreview } from '../../components/CombinedAcademicReportPreview.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, ErrorState, Input, TabList, Textarea, buttonClasses } from '../../components/ui/index.js';
import {
  generateBeforeAfterPdf,
  generateCombinedAcademicReportPdf,
  triggerPdfDownload,
  type AcademicPdfSections,
} from '../../utils/academicPdf.js';
import {
  buildBeforeAfterDocxWithCharts,
  buildBeforeAfterMarkdown,
  buildCombinedAcademicMarkdown,
  buildCombinedReportDocxWithCharts,
  triggerFileDownload,
} from '../../utils/academicExport.js';
import {
  createDefaultAcademicMeta,
  loadAcademicMeta,
  saveAcademicMeta,
  type AcademicReportMeta,
} from '../../utils/academicReportMeta.js';

const COMBINED_META_KEY = 'combined';

type ToggleKey =
  | 'scenarios'
  | 'quantitative'
  | 'qualitative'
  | 'issues'
  | 'sus'
  | 'profiles'
  | 'metrics';

const TOGGLE_LABELS: { key: ToggleKey; label: string }[] = [
  { key: 'scenarios', label: 'Skenario' },
  { key: 'quantitative', label: 'Kuantitatif' },
  { key: 'qualitative', label: 'Kualitatif' },
  { key: 'issues', label: 'Temuan Isu' },
  { key: 'sus', label: 'SUS' },
  { key: 'profiles', label: 'Profil' },
  { key: 'metrics', label: 'Metrik' },
];

export function CombinedReportPage({ user: _user }: { user: AuthUser }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const initialIdsFromUrl = useMemo(() => {
    const raw = searchParams.get('ids') || '';
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).slice(0, 20);
  }, []);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialIdsFromUrl);
  const [aliasesById, setAliasesById] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<CombinedTableOptions>(DEFAULT_COMBINED_TABLE_OPTIONS);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [metaOpen, setMetaOpen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [viewMode, setViewMode] = useState<'merged' | 'compare'>(
    searchParams.get('mode') === 'compare' ? 'compare' : 'merged',
  );
  const [baselineId, setBaselineId] = useState('');
  const [followupId, setFollowupId] = useState('');

  const [sections, setSections] = useState<AcademicPdfSections>({
    narrative: true,
    scenarios: true,
    quantitative: true,
    qualitative: true,
    issues: true,
    sus: true,
    susDiagnostics: true,
    customSurvey: false,
    profiles: true,
  });

  const [meta, setMeta] = useState<AcademicReportMeta>(() =>
    loadAcademicMeta(COMBINED_META_KEY, 'Gabungan Multi-Studi'),
  );

  const studiesQuery = useQuery({
    queryKey: ['studies'],
    queryFn: () => apiFetch<{ studies: StudyListItem[] }>('/api/studies'),
  });

  // Auto-select first 2 studies if URL didn't provide ?ids=...
  useEffect(() => {
    if (selectedIds.length === 0 && studiesQuery.data?.studies.length) {
      const defaults = studiesQuery.data.studies.slice(0, 2).map((s) => s.id);
      setSelectedIds(defaults);
    }
  }, [selectedIds.length, studiesQuery.data]);

  // Keep URL ?ids= in sync
  useEffect(() => {
    if (selectedIds.length === 0) return;
    const next = selectedIds.join(',');
    if (searchParams.get('ids') !== next) {
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set('ids', next);
          return p;
        },
        { replace: true },
      );
    }
  }, [selectedIds, searchParams, setSearchParams]);

  // Persist cover metadata
  useEffect(() => {
    saveAcademicMeta(COMBINED_META_KEY, meta);
  }, [meta]);

  const idsParam = selectedIds.join(',');
  const reportsQuery = useQuery({
    queryKey: ['combined-reports', idsParam],
    queryFn: () =>
      apiFetch<{ bundles: MergeableReportBundle[] }>(
        `/api/studies/combined/reports?ids=${encodeURIComponent(idsParam)}`,
      ),
    enabled: selectedIds.length > 0,
  });

  const merged = useMemo(() => {
    const bundles = reportsQuery.data?.bundles ?? [];
    if (bundles.length === 0) return null;
    const aliases = bundles.map((b, idx) => aliasesById[b.study.id]?.trim() || `S${idx + 1}`);
    return mergeReportBundles(bundles, aliases, options);
  }, [reportsQuery.data, aliasesById, options]);

  const toggleStudy = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 20) {
        toast('Maksimal 20 studi dapat digabungkan', 'error');
        return prev;
      }
      return [...prev, id];
    });
  };

  const moveStudy = (id: string, delta: -1 | 1) => {
    setSelectedIds((prev) => {
      const idx = prev.indexOf(id);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const applyPreset = (preset: CombinedTablePreset) => {
    if (preset === 'custom') {
      setOptions((prev) => ({ ...prev, preset: 'custom' }));
      setRulesOpen(true);
      return;
    }
    setOptions((prev) =>
      createCombinedOptionsFromPreset(preset, {
        participantLabelMode: prev.participantLabelMode,
        taskAlignment: prev.taskAlignment,
      }),
    );
  };

  const setGroupMode = (key: ToggleKey, mode: TableMergeMode) => {
    setOptions((prev) => ({ ...prev, preset: 'custom', [key]: mode }));
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast('Ukuran logo maksimal 2 MB', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setMeta((prev) => ({ ...prev, logoDataUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const bundles = reportsQuery.data?.bundles ?? [];
  const compareBaseline =
    bundles.find((b) => b.study.id === baselineId) ?? bundles[0] ?? null;
  const compareFollowup =
    bundles.find((b) => b.study.id === followupId) ?? bundles[1] ?? bundles[0] ?? null;
  const isCompareActive = viewMode === 'compare' && bundles.length >= 2 && Boolean(compareBaseline && compareFollowup);

  const handleDownloadPdf = async () => {
    if (!merged) return;
    setDownloadingPdf(true);
    try {
      if (isCompareActive && compareBaseline && compareFollowup) {
        const blob = await generateBeforeAfterPdf({
          baseline: compareBaseline,
          followup: compareFollowup,
          reportDate: meta.reportDate,
        });
        triggerPdfDownload(blob, 'utest-komparasi-before-vs-after.pdf');
        toast('PDF Komparasi Before vs After berhasil diunduh');
        return;
      }
      const blob = await generateCombinedAcademicReportPdf({ merged, meta, sections });
      const modeSlug =
        options.preset === 'separated_by_study'
          ? 'pisah'
          : options.preset === 'merged_all'
            ? 'gabung'
            : 'kustom';
      triggerPdfDownload(blob, `utest-laporan-gabungan-${merged.sources.length}-studi-${modeSlug}.pdf`);
      toast('PDF gabungan berhasil diunduh');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat PDF gabungan', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadDocx = async () => {
    if (!merged) return;
    setDownloadingDocx(true);
    try {
      if (isCompareActive && compareBaseline && compareFollowup) {
        const blob = buildBeforeAfterDocxWithCharts({
          baseline: compareBaseline,
          followup: compareFollowup,
          reportDate: meta.reportDate,
        });
        triggerFileDownload(blob, 'utest-komparasi-before-vs-after.docx');
        toast('File Word (.docx) Before vs After berhasil diunduh');
        return;
      }
      const blob = await buildCombinedReportDocxWithCharts({ merged, meta, sections });
      triggerFileDownload(blob, `utest-laporan-gabungan-${merged.sources.length}-studi.docx`);
      toast('File Word (.docx) gabungan + grafik berhasil diunduh');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal membuat file Word gabungan', 'error');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const handleDownloadMarkdown = () => {
    if (!merged) return;
    if (isCompareActive && compareBaseline && compareFollowup) {
      const md = buildBeforeAfterMarkdown({
        baseline: compareBaseline,
        followup: compareFollowup,
        reportDate: meta.reportDate,
      });
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      triggerFileDownload(blob, 'utest-komparasi-before-vs-after.md');
      toast('File Markdown (.md) Before vs After berhasil diunduh');
      return;
    }
    const md = buildCombinedAcademicMarkdown({ merged, meta, sections });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerFileDownload(blob, `utest-laporan-gabungan-${merged.sources.length}-studi.md`);
    toast('File Markdown (.md) gabungan berhasil diunduh');
  };

  const allStudies = studiesQuery.data?.studies ?? [];
  const studyMap = new Map(allStudies.map((s) => [s.id, s]));
  const orderedSelected = selectedIds
    .map((id) => studyMap.get(id))
    .filter((s): s is StudyListItem => Boolean(s));

  const xlsxHref =
    selectedIds.length > 0
      ? `/api/studies/combined/export.xlsx?ids=${encodeURIComponent(idsParam)}`
      : undefined;
  const csvHref =
    selectedIds.length > 0
      ? `/api/studies/combined/export.csv?ids=${encodeURIComponent(idsParam)}&type=sus_calc`
      : undefined;

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas print:bg-white text-mz-ink">
      {/* Maze Report Sticky Toolbar (non-print) */}
      <header className="print:hidden sticky top-0 z-30 bg-mz-surface border-b border-mz-border">
        <div className="max-w-6xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/studies"
              aria-label="Kembali ke daftar studi"
              title="Kembali ke Daftar Studi"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>
            <div className="flex items-center gap-1.5 text-sm min-w-0">
              <Link to="/studies" className="hidden sm:inline text-mz-muted hover:text-mz-ink">
                Studi
              </Link>
              <span aria-hidden="true" className="hidden sm:inline text-mz-muted/60">
                /
              </span>
              <h1 className="font-semibold text-mz-ink truncate">Laporan Gabungan</h1>
            </div>
            {selectedIds.length > 0 && (
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-mz-accent-soft text-mz-accent tabular-nums shrink-0">
                {selectedIds.length} studi
              </span>
            )}
            {selectedIds.length >= 2 && (
              <div
                role="group"
                aria-label="Mode laporan multi-studi"
                className="inline-flex rounded-lg border border-mz-border bg-mz-tile p-0.5 text-xs"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === 'merged'}
                  onClick={() => setViewMode('merged')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    viewMode === 'merged'
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  Gabungan
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'compare'}
                  onClick={() => setViewMode('compare')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    viewMode === 'compare'
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  Before vs After
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!isCompareActive && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setMetaOpen((v) => !v)}
                >
                  Sampul &amp; Bab
                  {metaOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setRulesOpen((v) => !v)}
                >
                  Aturan Tabel
                  {rulesOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </Button>
              </>
            )}
            <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile" />
            <Button
              variant="secondary"
              size="sm"
              disabled={!merged || downloadingDocx}
              onClick={() => void handleDownloadDocx()}
            >
              {downloadingDocx ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Word
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!merged}
              onClick={() => window.print()}
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Cetak PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!merged || downloadingPdf}
              onClick={() => void handleDownloadPdf()}
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Unduh PDF
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-4 print:p-0 print:max-w-none">
        {/* Control Panels (hidden on print) */}
        <div className="print:hidden space-y-3">
          {/* Preset + Warnings (Merged mode) */}
          {!isCompareActive && (
            <div className="bg-mz-surface border border-mz-border rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-medium text-zinc-600 dark:text-ios-secondary">
                  Mode Tabel
                </span>
                <TabList
                  variant="segmented"
                  idPrefix="combined-preset"
                  ariaLabel="Preset mode tabel gabungan"
                  value={options.preset}
                  onChange={applyPreset}
                  items={[
                    { id: 'merged_all', label: 'Gabung Semua' },
                    { id: 'separated_by_study', label: 'Pisah per Studi' },
                    { id: 'custom', label: 'Kustom' },
                  ]}
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                {(
                  [
                    ['narrative', 'Narasi'],
                    ['scenarios', 'Skenario'],
                    ['quantitative', 'Kuantitatif'],
                    ['qualitative', 'Kualitatif'],
                    ['issues', 'Temuan Isu'],
                    ['sus', 'SUS'],
                    ['susDiagnostics', 'Diagnostik Q1–Q10'],
                    ['profiles', 'Profil'],
                  ] as [keyof AcademicPdfSections, string][]
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(sections[key])}
                      onChange={(e) =>
                        setSections((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      className="h-3.5 w-3.5 rounded accent-zinc-900"
                    />
                    <span className="text-zinc-700 dark:text-ios-ink">{label}</span>
                  </label>
                ))}
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={meta.includeStatistics !== false}
                    onChange={(e) =>
                      setMeta((prev) => ({ ...prev, includeStatistics: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded accent-zinc-900"
                  />
                  <span className="text-zinc-700 dark:text-ios-ink">Statistik &amp; 95% CI</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={meta.includeReferences !== false}
                    onChange={(e) =>
                      setMeta((prev) => ({ ...prev, includeReferences: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded accent-zinc-900"
                  />
                  <span className="text-zinc-700 dark:text-ios-ink">Daftar Pustaka</span>
                </label>
              </div>
            </div>
          )}

          {merged && merged.warnings.length > 0 && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
              <div className="space-y-0.5">
                {merged.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {/* Collapsible: Sumber Studi & Urutan */}
          <div className="bg-white dark:bg-ios-surface border border-zinc-200 dark:border-ios-sep rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setSourcesOpen((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium hover:bg-zinc-50 dark:hover:bg-ios-fill-secondary cursor-pointer"
            >
              <span className="flex items-center gap-2">
                Sumber Studi &amp; Urutan
                <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-ios-fill-secondary text-zinc-600 dark:text-ios-secondary tabular-nums">
                  {selectedIds.length}/{allStudies.length}
                </span>
              </span>
              {sourcesOpen ? (
                <ChevronUp className="w-4 h-4 text-zinc-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-zinc-500" aria-hidden="true" />
              )}
            </button>

            {sourcesOpen && (
              <div className="border-t border-zinc-200 dark:border-ios-sep p-3.5 space-y-3">
                {orderedSelected.length > 0 && (
                  <div className="space-y-1.5">
                    {orderedSelected.map((s, idx) => (
                      <div
                        key={s.id}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-ios-sep bg-zinc-50 dark:bg-ios-fill-secondary"
                      >
                        <input
                          type="text"
                          value={aliasesById[s.id] ?? `S${idx + 1}`}
                          onChange={(e) =>
                            setAliasesById((prev) => ({ ...prev, [s.id]: e.target.value }))
                          }
                          aria-label={`Alias untuk ${s.title}`}
                          maxLength={8}
                          className="w-14 h-7 px-2 rounded-lg border border-zinc-200 dark:border-ios-sep bg-white dark:bg-ios-surface text-xs font-semibold text-center tabular-nums"
                        />
                        <span className="text-xs font-medium truncate flex-1">{s.title}</span>
                        <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                          {s.completedCount} resp · SUS{' '}
                          {s.avgSusScore !== null ? s.avgSusScore.toFixed(1) : '-'}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={idx === 0}
                            aria-label="Naikkan urutan"
                            onClick={() => moveStudy(s.id, -1)}
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={idx === orderedSelected.length - 1}
                            aria-label="Turunkan urutan"
                            onClick={() => moveStudy(s.id, 1)}
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="max-h-36 overflow-y-auto border border-zinc-200 dark:border-ios-sep rounded-xl divide-y divide-zinc-200 dark:divide-ios-sep">
                  {allStudies.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-zinc-50 dark:hover:bg-ios-fill-secondary cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleStudy(s.id)}
                          className="h-3.5 w-3.5 rounded accent-zinc-900"
                        />
                        <span className="truncate">{s.title}</span>
                      </span>
                      <span className="text-[11px] text-zinc-500 tabular-nums shrink-0">
                        {s.completedCount} resp
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Collapsible: Aturan Tabel */}
          {!isCompareActive && rulesOpen && (
            <div className="bg-white dark:bg-ios-surface border border-zinc-200 dark:border-ios-sep rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-zinc-600 dark:text-ios-secondary block">
                    Penomoran Responden
                  </span>
                  <TabList
                    variant="segmented"
                    idPrefix="participant-mode"
                    ariaLabel="Penomoran responden"
                    value={options.participantLabelMode}
                    onChange={(v: ParticipantLabelMode) =>
                      setOptions((prev) => ({ ...prev, participantLabelMode: v }))
                    }
                    items={[
                      { id: 'prefixed', label: 'S1-R1' },
                      { id: 'renumber', label: 'R1..RN' },
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-zinc-600 dark:text-ios-secondary block">
                    Perataan Task
                  </span>
                  <TabList
                    variant="segmented"
                    idPrefix="task-align"
                    ariaLabel="Perataan task"
                    value={options.taskAlignment}
                    onChange={(v: TaskAlignmentMode) =>
                      setOptions((prev) => ({ ...prev, taskAlignment: v }))
                    }
                    items={[
                      { id: 'sequential', label: 'Berurutan' },
                      { id: 'parallel', label: 'Paralel' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-zinc-200 dark:border-ios-sep">
                {TOGGLE_LABELS.map(({ key, label }) => (
                  <div key={key} className="space-y-1">
                    <span className="text-[11px] font-medium text-zinc-600 dark:text-ios-secondary block">
                      {label}
                    </span>
                    <div className="inline-flex rounded-lg border border-zinc-200 dark:border-ios-sep overflow-hidden text-[11px]">
                      <button
                        type="button"
                        onClick={() => setGroupMode(key, 'merged')}
                        className={`px-2.5 py-1 cursor-pointer ${
                          options[key] === 'merged'
                            ? 'bg-zinc-900 text-white font-medium'
                            : 'bg-white dark:bg-ios-surface text-zinc-600 dark:text-ios-secondary'
                        }`}
                      >
                        Gabung
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupMode(key, 'separated')}
                        className={`px-2.5 py-1 cursor-pointer border-l border-zinc-200 dark:border-ios-sep ${
                          options[key] === 'separated'
                            ? 'bg-zinc-900 text-white font-medium'
                            : 'bg-white dark:bg-ios-surface text-zinc-600 dark:text-ios-secondary'
                        }`}
                      >
                        Pisah
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Collapsible: Sampul & Bab */}
          {!isCompareActive && metaOpen && (
            <div className="bg-white dark:bg-ios-surface border border-zinc-200 dark:border-ios-sep rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold">Pengaturan Sampul, Margin &amp; Bab Gabungan</span>
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-zinc-500">Margin PDF/Word:</span>
                    <select
                      aria-label="Preset margin halaman gabungan"
                      value={meta.marginPreset ?? 'standard'}
                      onChange={(e) =>
                        setMeta((p) => ({
                          ...p,
                          marginPreset: e.target.value === 'kampus_4433' ? 'kampus_4433' : 'standard',
                        }))
                      }
                      className="px-2 py-1 text-[11px] rounded-md border border-mz-border bg-mz-surface text-mz-ink"
                    >
                      <option value="standard">Standar A4 (2 cm)</option>
                      <option value="kampus_4433">Kampus / Skripsi (4-4-3-3 cm)</option>
                    </select>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setMeta(createDefaultAcademicMeta('Gabungan Multi-Studi'))
                    }
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-zinc-600">Judul Laporan</span>
                  <Textarea
                    rows={2}
                    value={meta.reportTitle}
                    onChange={(e) => setMeta((p) => ({ ...p, reportTitle: e.target.value }))}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-zinc-600">Nama Kelompok</span>
                  <Input
                    value={meta.groupName}
                    onChange={(e) => setMeta((p) => ({ ...p, groupName: e.target.value }))}
                    placeholder="Tim Evaluasi UX"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-zinc-600">Tanggal</span>
                  <Input
                    value={meta.reportDate}
                    onChange={(e) => setMeta((p) => ({ ...p, reportDate: e.target.value }))}
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-zinc-600">Penulis (Nama | NIM)</span>
                  <Textarea
                    rows={3}
                    value={meta.authorsText}
                    onChange={(e) => setMeta((p) => ({ ...p, authorsText: e.target.value }))}
                    placeholder="Andi Nugroho | 230101001"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-zinc-600">Instansi (1 baris per judul)</span>
                  <Textarea
                    rows={3}
                    value={meta.institutionLines}
                    onChange={(e) => setMeta((p) => ({ ...p, institutionLines: e.target.value }))}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="font-medium text-zinc-600">Label Pembimbing</span>
                    <Input
                      value={meta.supervisorLabel}
                      onChange={(e) => setMeta((p) => ({ ...p, supervisorLabel: e.target.value }))}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-zinc-600">Dosen / Pembimbing</span>
                    <Input
                      value={meta.supervisorName}
                      onChange={(e) => setMeta((p) => ({ ...p, supervisorName: e.target.value }))}
                    />
                  </label>
                </div>
                <div className="space-y-1">
                  <span className="font-medium text-zinc-600 block">Logo Sampul</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="block w-full text-xs text-zinc-600"
                    />
                    {meta.logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setMeta((p) => ({ ...p, logoDataUrl: '' }))}
                        className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-600">Latar Belakang (kosong = otomatis)</span>
                  <Textarea
                    rows={2}
                    value={meta.backgroundText}
                    placeholder="Otomatis dari data studi..."
                    onChange={(e) => setMeta((p) => ({ ...p, backgroundText: e.target.value }))}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-600">Pendahuluan (kosong = otomatis)</span>
                  <Textarea
                    rows={2}
                    value={meta.introductionText}
                    placeholder="Otomatis dari data studi..."
                    onChange={(e) => setMeta((p) => ({ ...p, introductionText: e.target.value }))}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-600">Penutup (kosong = otomatis)</span>
                  <Textarea
                    rows={2}
                    value={meta.conclusionText}
                    placeholder="Otomatis dari metrik aktual..."
                    onChange={(e) => setMeta((p) => ({ ...p, conclusionText: e.target.value }))}
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Preview State */}
        {selectedIds.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center space-y-2">
            <FileText className="w-8 h-8 mx-auto text-zinc-400" aria-hidden="true" />
            <p className="text-sm text-zinc-600">Pilih minimal 1 studi untuk pratinjau laporan.</p>
          </div>
        ) : reportsQuery.isLoading ? (
          <div className="space-y-3" aria-hidden="true">
            <div className="h-64 rounded-2xl bg-zinc-200/70 animate-pulse" />
            <div className="h-48 rounded-2xl bg-zinc-200/70 animate-pulse" />
          </div>
        ) : reportsQuery.isError ? (
          <ErrorState
            title="Gagal memuat laporan gabungan"
            message="Periksa koneksi atau pastikan seluruh studi masih tersedia."
            onRetry={() => void reportsQuery.refetch()}
          />
        ) : viewMode === 'compare' && (reportsQuery.data?.bundles.length ?? 0) >= 2 ? (
          <BeforeAfterComparisonPreview
            bundles={reportsQuery.data!.bundles}
            baselineId={baselineId || reportsQuery.data!.bundles[0].study.id}
            followupId={followupId || reportsQuery.data!.bundles[1].study.id}
            onSelectBaseline={setBaselineId}
            onSelectFollowup={setFollowupId}
            onSwap={() => {
              const curBase = baselineId || reportsQuery.data!.bundles[0].study.id;
              const curFollow = followupId || reportsQuery.data!.bundles[1].study.id;
              setBaselineId(curFollow);
              setFollowupId(curBase);
            }}
          />
        ) : merged ? (
          <CombinedAcademicReportPreview merged={merged} meta={meta} sections={sections} />
        ) : null}

        {/* Bottom Export Bar */}
        {merged && (
          <div className="print:hidden bg-white dark:bg-ios-surface border border-zinc-200 dark:border-ios-sep rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-600 dark:text-ios-secondary tabular-nums">
              {merged.sources.length} studi · {merged.totalParticipants} responden ·{' '}
              {merged.totalOpportunities} percobaan task
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={handleDownloadMarkdown}>
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Markdown (.md)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={downloadingDocx}
                onClick={() => void handleDownloadDocx()}
              >
                {downloadingDocx ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Word (.docx)
              </Button>
              <a
                href={csvHref}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                CSV SUS
              </a>
              <a
                href={xlsxHref}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                Export Excel (.xlsx)
              </a>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Cetak / Simpan PDF
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Unduh PDF (.pdf)
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
