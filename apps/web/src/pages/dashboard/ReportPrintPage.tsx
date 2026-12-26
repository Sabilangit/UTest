import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Loader2,
  Pencil,
  Presentation,
  Printer,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  UTEST_ATTRIBUTION,
  computeSusItemDiagnostics,
  computeUsabilityMetrics,
  formatMissionObjective,
  getNielsenSeverityMeta,
  type PersistedReportMeta,
  type TaskScenarioRow,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { AcademicReportPreview } from '../../components/AcademicReportPreview.js';
import { ExecutiveReportPreview } from '../../components/ExecutiveReportPreview.js';
import { HeatmapVisualCard } from '../../components/ReportCharts.js';
import { ReportShareModal, type ReportShareState } from '../../components/ReportShareModal.js';
import { formatMissionStatusText } from '../../components/StatusBadge.js';
import { SusRatingRuler } from '../../components/SusRatingRuler.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, ErrorState, Input, Textarea, buttonClasses } from '../../components/ui/index.js';
import {
  generateStudyReportPdf,
  triggerPdfDownload,
  type AcademicPdfSections,
} from '../../utils/academicPdf.js';
import {
  buildSingleAcademicMarkdown,
  buildSingleReportDocxWithCharts,
  triggerFileDownload,
} from '../../utils/academicExport.js';
import { buildStandaloneSlideDeckHtml } from '../../utils/slideDeckExport.js';
import {
  HINT_LABEL,
  createDefaultAcademicMeta,
  fmtDec,
  formatOffsetMs,
  loadAcademicMeta,
  saveAcademicMeta,
  type AcademicReportMeta,
  type PrintAnalyticsData,
  type PrintReportData,
  type ReportFormatMode,
  type ReportTaskVisual,
} from '../../utils/academicReportMeta.js';

function susTintSummary(score: number): string {
  if (score > 70) return 'bg-emerald-50 text-emerald-800';
  if (score >= 50) return 'bg-amber-50 text-amber-800';
  return 'bg-rose-50 text-rose-800';
}

export function ReportPrintPage({ user: _user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const rawFormat = searchParams.get('format');
  const format: ReportFormatMode =
    rawFormat === 'executive'
      ? 'executive'
      : rawFormat === 'summary'
        ? 'summary'
        : 'academic';

  const setFormat = (next: ReportFormatMode) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('format', next);
        return p;
      },
      { replace: true },
    );
  };

  const [sections, setSections] = useState<AcademicPdfSections & { funnel: boolean; crossTabs: boolean }>({
    narrative: true,
    scenarios: true,
    funnel: true,
    quantitative: true,
    qualitative: true,
    issues: true,
    sus: true,
    susDiagnostics: true,
    customSurvey: true,
    profiles: true,
    crossTabs: true,
  });
  const [metaOpen, setMetaOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareState, setShareState] = useState<ReportShareState | null>(null);
  const [meta, setMeta] = useState<AcademicReportMeta>(() => createDefaultAcademicMeta(''));
  const [metaInitializedFor, setMetaInitializedFor] = useState('');
  const [metaSyncStatus, setMetaSyncStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const skipNextServerSaveRef = useRef(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [downloadingSlides, setDownloadingSlides] = useState(false);

  const viewportParam = searchParams.get('viewport') ?? '';
  const profileFieldParam = searchParams.get('profileField') ?? '';
  const profileValueParam = searchParams.get('profileValue') ?? '';
  const profileFiltersParam = searchParams.get('profileFilters') ?? '';
  const inviteSourceParam = searchParams.get('inviteSource') ?? '';
  const sessionStatusParam = searchParams.get('sessionStatus') ?? '';
  const dateFromParam = searchParams.get('dateFrom') ?? '';
  const dateToParam = searchParams.get('dateTo') ?? '';
  const autoDownloadParam = searchParams.get('download') ?? '';
  const autoSlideTriggeredRef = useRef(false);

  const segParams = new URLSearchParams();
  if (viewportParam === 'desktop' || viewportParam === 'mobile' || viewportParam === 'tablet') {
    segParams.set('viewport', viewportParam);
  }
  if (profileFieldParam && profileValueParam) {
    segParams.set('profileField', profileFieldParam);
    segParams.set('profileValue', profileValueParam);
  }
  if (profileFiltersParam) {
    segParams.set('profileFilters', profileFiltersParam);
  }
  if (
    inviteSourceParam === 'direct' ||
    inviteSourceParam === 'whatsapp' ||
    inviteSourceParam === 'qr' ||
    inviteSourceParam === 'unknown'
  ) {
    segParams.set('inviteSource', inviteSourceParam);
  }
  if (
    sessionStatusParam === 'completed' ||
    sessionStatusParam === 'in_progress' ||
    sessionStatusParam === 'abandoned'
  ) {
    segParams.set('sessionStatus', sessionStatusParam);
  }
  if (dateFromParam) segParams.set('dateFrom', dateFromParam);
  if (dateToParam) segParams.set('dateTo', dateToParam);
  const segQuery = segParams.toString() ? `?${segParams.toString()}` : '';
  const hasSegFilter = Boolean(segQuery);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['report-tables', studyId, segQuery],
    queryFn: () => apiFetch<PrintReportData>(`/api/studies/${studyId}/reports/tables${segQuery}`),
    enabled: Boolean(studyId),
  });

  const analyticsQuery = useQuery({
    queryKey: ['analytics', studyId, segQuery],
    queryFn: () => apiFetch<PrintAnalyticsData>(`/api/studies/${studyId}/analytics${segQuery}`),
    enabled: Boolean(studyId),
  });

  const reportSettingsQuery = useQuery({
    queryKey: ['report-settings', studyId],
    queryFn: () =>
      apiFetch<{ reportMeta: PersistedReportMeta | null; share: ReportShareState }>(
        `/api/studies/${studyId}/report-settings`,
      ),
    enabled: Boolean(studyId),
  });

  const visualsQuery = useQuery({
    queryKey: ['report-visuals', studyId],
    queryFn: () =>
      apiFetch<{ visuals: ReportTaskVisual[] }>(`/api/studies/${studyId}/reports/visuals`),
    enabled: Boolean(studyId),
  });

  useEffect(() => {
    if (reportSettingsQuery.data?.share) {
      setShareState(reportSettingsQuery.data.share);
    }
  }, [reportSettingsQuery.data?.share]);

  useEffect(() => {
    if (!data?.study.id) return;
    if (reportSettingsQuery.isLoading) return;
    if (metaInitializedFor === data.study.id) return;

    const localMeta = loadAcademicMeta(data.study.id, data.study.title);
    const serverMeta = reportSettingsQuery.data?.reportMeta;
    const merged: AcademicReportMeta = serverMeta
      ? {
          ...localMeta,
          ...serverMeta,
          reportTitle: serverMeta.reportTitle || localMeta.reportTitle,
          reportDate: serverMeta.reportDate || localMeta.reportDate,
          taskObjectives:
            serverMeta.taskObjectives && typeof serverMeta.taskObjectives === 'object'
              ? serverMeta.taskObjectives
              : localMeta.taskObjectives,
        }
      : localMeta;
    skipNextServerSaveRef.current = true;
    setMeta(merged);
    setMetaInitializedFor(data.study.id);
  }, [
    data?.study.id,
    data?.study.title,
    metaInitializedFor,
    reportSettingsQuery.isLoading,
    reportSettingsQuery.data?.reportMeta,
  ]);

  useEffect(() => {
    if (!metaInitializedFor || metaInitializedFor !== studyId) return;
    saveAcademicMeta(studyId, meta);
    if (skipNextServerSaveRef.current) {
      skipNextServerSaveRef.current = false;
      return;
    }
    setMetaSyncStatus('saving');
    const timer = window.setTimeout(() => {
      apiFetch(`/api/studies/${studyId}/report-settings`, {
        method: 'PUT',
        body: JSON.stringify(meta),
      })
        .then(() => setMetaSyncStatus('saved'))
        .catch(() => setMetaSyncStatus('idle'));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [meta, metaInitializedFor, studyId]);

  useEffect(() => {
    if (
      autoDownloadParam !== 'slides' ||
      autoSlideTriggeredRef.current ||
      !data ||
      analyticsQuery.isLoading ||
      visualsQuery.isLoading
    ) {
      return;
    }
    autoSlideTriggeredRef.current = true;
    const slug =
      data.study.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48) || 'utest';
    setDownloadingSlides(true);
    void buildStandaloneSlideDeckHtml({
      data,
      analytics: analyticsQuery.data?.analytics,
      meta,
      visuals: visualsQuery.data?.visuals ?? [],
    })
      .then((html) => {
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        triggerFileDownload(blob, `slide-presentasi-${slug}.html`);
        toast('Deck Slide 16:9 berhasil diunduh');
      })
      .catch(() => {
        toast('Gagal membuat deck presentasi slide', 'error');
      })
      .finally(() => {
        setDownloadingSlides(false);
        setSearchParams(
          (prev) => {
            const p = new URLSearchParams(prev);
            p.delete('download');
            return p;
          },
          { replace: true },
        );
      });
  }, [
    autoDownloadParam,
    data,
    analyticsQuery.isLoading,
    analyticsQuery.data?.analytics,
    visualsQuery.isLoading,
    visualsQuery.data?.visuals,
    meta,
    toast,
    setSearchParams,
  ]);

  if (isError) {
    return (
      <div className="min-h-dvh bg-ios-bg max-w-lg mx-auto px-4 py-16">
        <ErrorState
          title="Gagal memuat laporan cetak"
          message="Data laporan tidak dapat diambil dari server."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="min-h-dvh bg-ios-bg p-8 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-64 animate-pulse bg-ios-fill rounded-lg" />
        <div className="h-40 w-full animate-pulse bg-ios-fill rounded-2xl" />
      </div>
    );
  }

  const analytics = analyticsQuery.data?.analytics;

  const usabilityMetrics: UsabilityMetricsSummary =
    data.usabilityMetrics ??
    analytics?.usabilityMetrics ??
    computeUsabilityMetrics(
      data.tasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.quantitative.length,
        unassistedSuccessCount: t.issueSummary.unassistedSuccessCount,
        assistedSuccessCount: t.quantitative.filter((q) => q.status === 'success' && q.usedHint)
          .length,
        giveUpCount: t.quantitative.filter((q) => q.status === 'give_up').length,
        dropOffCount: t.quantitative.filter((q) => q.status === 'drop_off').length,
        avgDurationSec: t.summary.avgDurationSec,
        errorAttemptCount: t.quantitative.filter(
          (q) =>
            q.status === 'give_up' ||
            q.status === 'drop_off' ||
            q.wrongClickCount > 0 ||
            q.offPathCount > 0 ||
            q.rageClickCount > 0 ||
            q.deadClickCount >= 2,
        ).length,
        wrongClickTotal: t.summary.wrongClickTotal,
        offPathTotal: t.summary.offPathTotal,
        rageClickTotal: t.summary.rageClickTotal,
        deadClickTotal: t.summary.deadClickTotal,
      })),
    );

  const scenarios: TaskScenarioRow[] = (
    data.taskScenarios && data.taskScenarios.length > 0
      ? data.taskScenarios
      : data.tasks.map((t) => ({
          missionId: t.missionId,
          orderIndex: t.orderIndex,
          title: t.title,
          contextText: '',
          instruction: '-',
          hintText: '',
          startUrl: '/',
          successType: 'manual' as const,
          successValue: '',
          checkpointCount: 0,
          objectiveText: formatMissionObjective({
            startUrl: '/',
            successType: 'manual',
            successValue: '',
          }),
        }))
  ).map((sc) => ({
    ...sc,
    objectiveText: meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText,
  }));

  const susDiagnostics = computeSusItemDiagnostics(
    data.sus.calculationTable.map((c) => c.convertedScores),
  );
  const avgRawPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (data.sus.rawTable.length === 0) return '0,0';
    const sum = data.sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return fmtDec(sum / data.sus.rawTable.length, 1);
  });
  const customSurvey = data.customSurvey ?? [];
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const toggleSection = (key: keyof typeof sections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast('Pilih file gambar PNG atau JPG', 'error');
      return;
    }
    if (file.size > 1_000_000) {
      toast('Ukuran logo maksimal 1 MB', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMeta((prev) => ({ ...prev, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const activeSegmentParts: string[] = [];
  if (viewportParam) activeSegmentParts.push(`Perangkat: ${viewportParam}`);
  if (inviteSourceParam) activeSegmentParts.push(`Sumber: ${inviteSourceParam}`);
  if (sessionStatusParam) activeSegmentParts.push(`Status: ${sessionStatusParam}`);
  if (dateFromParam || dateToParam) {
    activeSegmentParts.push(`Tanggal: ${dateFromParam || '…'} – ${dateToParam || '…'}`);
  }
  if (profileFieldParam && profileValueParam) {
    const pfLabel =
      data.study.profileFields.find((f) => f.id === profileFieldParam)?.label ?? profileFieldParam;
    activeSegmentParts.push(`${pfLabel}: ${profileValueParam}`);
  }
  if (profileFiltersParam) {
    try {
      const parsed = JSON.parse(profileFiltersParam);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim()) {
            const pfLabel = data.study.profileFields.find((f) => f.id === k)?.label ?? k;
            activeSegmentParts.push(`${pfLabel}: ${v}`);
          }
        }
      }
    } catch {
      // ignore malformed param
    }
  }
  const activeSegmentLabel = activeSegmentParts.join(' · ');

  const clearSegmentFilter = () => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete('viewport');
        p.delete('profileField');
        p.delete('profileValue');
        p.delete('profileFilters');
        p.delete('inviteSource');
        p.delete('sessionStatus');
        p.delete('dateFrom');
        p.delete('dateTo');
        return p;
      },
      { replace: true },
    );
  };

  const fileSlug =
    data.study.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'utest';

  const visuals = visualsQuery.data?.visuals ?? [];
  const formatSuffix = format === 'executive' ? 'eksekutif' : format === 'summary' ? 'ringkas' : 'akademik';

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const blob = await generateStudyReportPdf({
        format,
        data,
        analytics,
        meta,
        sections,
        visuals,
      });
      triggerPdfDownload(blob, `laporan-${formatSuffix}-${fileSlug}.pdf`);
      toast(`File PDF (${formatSuffix}) berhasil diunduh`);
    } catch {
      toast('Gagal membuat file PDF', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadDocx = async () => {
    setDownloadingDocx(true);
    try {
      const blob = await buildSingleReportDocxWithCharts({
        format,
        data,
        analytics,
        meta,
        sections,
        visuals,
        activeSegmentLabel: activeSegmentLabel || undefined,
      });
      triggerFileDownload(blob, `laporan-${formatSuffix}-${fileSlug}.docx`);
      toast(`File Word (.docx ${formatSuffix} + grafik) berhasil diunduh`);
    } catch {
      toast('Gagal membuat file Word', 'error');
    } finally {
      setDownloadingDocx(false);
    }
  };

  const handleDownloadMarkdown = () => {
    try {
      const md = buildSingleAcademicMarkdown({
        format,
        data,
        analytics,
        meta,
        sections,
        activeSegmentLabel: activeSegmentLabel || undefined,
      });
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      triggerFileDownload(blob, `laporan-${formatSuffix}-${fileSlug}.md`);
      toast(`File Markdown (.md ${formatSuffix}) berhasil diunduh`);
    } catch {
      toast('Gagal membuat file Markdown', 'error');
    }
  };

  const handleDownloadSlides = async () => {
    setDownloadingSlides(true);
    try {
      const html = await buildStandaloneSlideDeckHtml({
        data,
        analytics,
        meta,
        visuals,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      triggerFileDownload(blob, `slide-presentasi-${fileSlug}.html`);
      toast('Deck Slide 16:9 berhasil diunduh (buka di browser untuk presentasi / PDF 16:9)');
    } catch {
      toast('Gagal membuat deck presentasi slide', 'error');
    } finally {
      setDownloadingSlides(false);
    }
  };

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => setShareOpen(true)}
        className={buttonClasses({ variant: 'secondary', size: 'sm' })}
      >
        <span className="relative inline-flex items-center">
          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
          {shareState?.enabled && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 absolute -top-0.5 -right-0.5" />
          )}
        </span>
        Bagikan
      </button>
      <button
        type="button"
        disabled={downloadingSlides}
        onClick={() => void handleDownloadSlides()}
        className={buttonClasses({ variant: 'secondary', size: 'sm' })}
      >
        {downloadingSlides ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Presentation className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        Slide 16:9
      </button>
      <button
        type="button"
        onClick={handleDownloadMarkdown}
        className={buttonClasses({ variant: 'secondary', size: 'sm' })}
      >
        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
        .md
      </button>
      <button
        type="button"
        disabled={downloadingDocx}
        onClick={() => void handleDownloadDocx()}
        className={buttonClasses({ variant: 'secondary', size: 'sm' })}
      >
        {downloadingDocx ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        Word
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        className={buttonClasses({ variant: 'secondary', size: 'sm' })}
      >
        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
        Cetak
      </button>
      <Button
        variant="primary"
        size="sm"
        loading={downloadingPdf}
        disabled={downloadingPdf}
        onClick={() => void handleDownloadPdf()}
      >
        {!downloadingPdf && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
        {downloadingPdf ? 'Menyiapkan...' : 'Unduh PDF'}
      </Button>
    </div>
  );

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas print:bg-white pb-12 print:pb-0">
      {/* Non-print Maze Report Top Bar (17.png & 18.png) */}
      <div className="print:hidden bg-mz-surface border-b border-mz-border sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <Link
              to={`/studies/${studyId}/analytics`}
              aria-label="Kembali ke analitik"
              title="Kembali ke Analitik"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </Link>

            <div className="flex items-center gap-1.5 text-sm min-w-0">
              <span className="text-mz-muted truncate max-w-[160px] sm:max-w-[220px]">
                {data.study.title}
              </span>
              <span aria-hidden="true" className="text-mz-muted/60">
                /
              </span>
              <span className="font-semibold text-mz-ink shrink-0">Report</span>
            </div>

            <div
              role="group"
              aria-label="Format laporan"
              className="inline-flex rounded-lg border border-mz-border bg-mz-tile p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={format === 'executive'}
                onClick={() => setFormat('executive')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  format === 'executive'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Eksekutif
              </button>
              <button
                type="button"
                aria-pressed={format === 'academic'}
                onClick={() => setFormat('academic')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  format === 'academic'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <FileText className="w-3 h-3" aria-hidden="true" />
                Akademik
              </button>
              <button
                type="button"
                aria-pressed={format === 'summary'}
                onClick={() => setFormat('summary')}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  format === 'summary'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                Ringkas
              </button>
            </div>

            {format === 'academic' && (
              <button
                type="button"
                aria-expanded={metaOpen}
                onClick={() => setMetaOpen((v) => !v)}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                Sampul &amp; Bab
                {metaOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span
              title={
                metaSyncStatus === 'saving'
                  ? 'Menyimpan pengaturan laporan ke server...'
                  : 'Pengaturan laporan tersinkron'
              }
              className="hidden lg:inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400"
            >
              {metaSyncStatus === 'saving' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-mz-muted" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
            <Link
              to={`/studies/${studyId}/edit`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-mz-accent/35 bg-mz-surface hover:bg-mz-accent-soft/50 text-xs font-medium text-mz-accent transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Edit</span>
            </Link>
            <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile" />
            <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-mz-border" />
            {actionButtons}
          </div>
        </div>

        {/* Section Filter & Cover Config Strip */}
        <div className="border-t border-mz-border/80 bg-mz-canvas/70">
          <div className="max-w-6xl mx-auto px-4 py-2 space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-mz-muted">
              {hasSegFilter && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-mz-accent text-white font-medium">
                  <span>Segmen: {activeSegmentLabel}</span>
                  <button
                    type="button"
                    onClick={clearSegmentFilter}
                    className="underline hover:opacity-80 cursor-pointer"
                  >
                    Reset
                  </button>
                </span>
              )}
              {(
                format === 'executive'
                  ? ([
                      { key: 'sus', label: 'SUS & Benchmark' },
                      { key: 'susDiagnostics', label: 'Diagnostik Q1–Q10' },
                    ] as const)
                  : ([
                      { key: 'narrative', label: 'Narasi' },
                      { key: 'scenarios', label: 'Skenario' },
                      ...(format === 'summary' ? [{ key: 'funnel' as const, label: 'Funnel' }] : []),
                      { key: 'quantitative', label: 'Kuantitatif' },
                      { key: 'qualitative', label: 'Kualitatif' },
                      { key: 'issues', label: 'Temuan Isu' },
                      { key: 'sus', label: 'SUS Lengkap' },
                      { key: 'susDiagnostics', label: 'Diagnostik Q1–Q10' },
                      { key: 'customSurvey', label: 'Survei' },
                      { key: 'profiles', label: 'Profil' },
                      ...((data.crossTabs?.length ?? 0) > 0
                        ? [{ key: 'crossTabs' as const, label: 'Cross-Tab Segmen' }]
                        : []),
                    ] as const)
              ).map((item) => (
                <label key={item.key} className="inline-flex items-center gap-1 cursor-pointer hover:text-mz-ink">
                  <input
                    type="checkbox"
                    checked={sections[item.key]}
                    onChange={() => toggleSection(item.key)}
                  />
                  {item.label}
                </label>
              ))}
              <label className="inline-flex items-center gap-1 cursor-pointer hover:text-mz-ink">
                <input
                  type="checkbox"
                  checked={meta.includeHeatmapThumbnails !== false}
                  onChange={() =>
                    setMeta((prev) => ({
                      ...prev,
                      includeHeatmapThumbnails: prev.includeHeatmapThumbnails === false,
                    }))
                  }
                />
                Heatmap Visual
              </label>
              {format === 'academic' && (
                <>
                  <label className="inline-flex items-center gap-1 cursor-pointer hover:text-mz-ink">
                    <input
                      type="checkbox"
                      checked={meta.includeStatistics !== false}
                      onChange={() =>
                        setMeta((prev) => ({
                          ...prev,
                          includeStatistics: prev.includeStatistics === false,
                        }))
                      }
                    />
                    Statistik &amp; 95% CI
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer hover:text-mz-ink">
                    <input
                      type="checkbox"
                      checked={meta.includeReferences !== false}
                      onChange={() =>
                        setMeta((prev) => ({
                          ...prev,
                          includeReferences: prev.includeReferences === false,
                        }))
                      }
                    />
                    Daftar Pustaka (APA 7th)
                  </label>
                </>
              )}
            </div>

            {format === 'academic' && metaOpen && (
              <div className="bg-mz-surface border border-mz-border rounded-xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ios-ink">Pengaturan Sampul, Margin &amp; Bab Akademik</span>
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-ios-secondary">Margin PDF/Word:</span>
                    <select
                      aria-label="Preset margin halaman"
                      value={meta.marginPreset ?? 'standard'}
                      onChange={(e) =>
                        setMeta({
                          ...meta,
                          marginPreset: e.target.value === 'kampus_4433' ? 'kampus_4433' : 'standard',
                        })
                      }
                      className="px-2 py-1 text-[11px] rounded-md border border-mz-border bg-mz-surface text-mz-ink"
                    >
                      <option value="standard">Standar A4 (2 cm)</option>
                      <option value="kampus_4433">Kampus / Skripsi (4-4-3-3 cm)</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMeta(createDefaultAcademicMeta(data.study.title))}
                    className="inline-flex items-center gap-1 text-[11px] text-ios-secondary hover:text-ios-ink cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Reset Default
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">Judul Sampul</label>
                  <Textarea
                    rows={2}
                    value={meta.reportTitle}
                    onChange={(e) => setMeta({ ...meta, reportTitle: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">
                    Instansi (1 baris per tingkat)
                  </label>
                  <Textarea
                    rows={2}
                    value={meta.institutionLines}
                    placeholder={'PROGRAM STUDI ...\nFAKULTAS ...\nUNIVERSITAS ...'}
                    onChange={(e) => setMeta({ ...meta, institutionLines: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">Nama Kelompok / Tim</label>
                  <Input
                    value={meta.groupName}
                    placeholder="Contoh: Kelompok 4"
                    onChange={(e) => setMeta({ ...meta, groupName: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="font-medium text-ios-ink block">Label Pembimbing</label>
                    <Input
                      value={meta.supervisorLabel}
                      onChange={(e) => setMeta({ ...meta, supervisorLabel: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium text-ios-ink block">Nama Pembimbing</label>
                    <Input
                      value={meta.supervisorName}
                      placeholder="Opsional"
                      onChange={(e) => setMeta({ ...meta, supervisorName: e.target.value })}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">
                    Daftar Penyusun (Nama | NIM)
                  </label>
                  <Textarea
                    rows={3}
                    value={meta.authorsText}
                    placeholder={'Aditya Febrian | 240104040129\nSalsabila Azkia | 240104040133'}
                    onChange={(e) => setMeta({ ...meta, authorsText: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <label className="font-medium text-ios-ink block">Logo Sampul (Opsional)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="text-[11px] file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border file:border-ios-sep file:bg-ios-fill-secondary file:text-ios-ink cursor-pointer"
                    />
                    {meta.logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setMeta({ ...meta, logoDataUrl: '' })}
                        className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Hapus
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium text-ios-ink block">Tanggal Laporan</label>
                    <Input
                      value={meta.reportDate}
                      onChange={(e) => setMeta({ ...meta, reportDate: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">
                    Latar Belakang (kosong = otomatis)
                  </label>
                  <Textarea
                    rows={2}
                    value={meta.backgroundText}
                    placeholder="Otomatis dari data studi..."
                    onChange={(e) => setMeta({ ...meta, backgroundText: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">
                    Pendahuluan (kosong = otomatis)
                  </label>
                  <Textarea
                    rows={2}
                    value={meta.introductionText}
                    placeholder="Otomatis dari data studi..."
                    onChange={(e) => setMeta({ ...meta, introductionText: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-ios-ink block">
                    Penutup (kosong = otomatis)
                  </label>
                  <Textarea
                    rows={2}
                    value={meta.conclusionText}
                    placeholder="Otomatis dari metrik aktual..."
                    onChange={(e) => setMeta({ ...meta, conclusionText: e.target.value })}
                  />
                </div>
              </div>

              {scenarios.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="font-medium text-ios-ink">
                    Tujuan Pengujian Utama per Task (kosong = otomatis)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {scenarios.map((sc) => (
                      <div key={sc.missionId} className="space-y-0.5">
                        <label className="text-[11px] text-ios-secondary">
                          Task {sc.orderIndex}: {sc.title}
                        </label>
                        <Input
                          controlSize="sm"
                          value={meta.taskObjectives[sc.missionId] ?? ''}
                          placeholder={sc.objectiveText}
                          onChange={(e) =>
                            setMeta({
                              ...meta,
                              taskObjectives: {
                                ...meta.taskObjectives,
                                [sc.missionId]: e.target.value,
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Document Content */}
      <main id="main-content" className="max-w-4xl mx-auto px-4 print:px-0 my-6 print:my-0">
        {format === 'executive' ? (
          <article
            className="utest-print-paper bg-white text-zinc-900 p-6 sm:p-8 print:p-0 border border-zinc-200 rounded-2xl print:rounded-none print:border-none shadow-sm print:shadow-none"
            style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            <ExecutiveReportPreview
              data={data}
              metrics={usabilityMetrics}
              meta={meta}
              sections={sections}
              visuals={visuals}
              printDate={printDate}
            />
          </article>
        ) : format === 'academic' ? (
          <AcademicReportPreview
            data={data}
            meta={meta}
            metrics={usabilityMetrics}
            scenarios={scenarios}
            sections={sections}
            visuals={visuals}
          />
        ) : (
          <article
            className="utest-print-paper bg-white text-zinc-900 p-8 print:p-0 space-y-8 border border-zinc-200 rounded-2xl print:rounded-none print:border-none shadow-sm print:shadow-none"
            style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            <header className="border-b border-zinc-200 pb-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs text-zinc-500 uppercase tracking-wider">
                    Laporan Evaluasi Usability: UTest (
                    {data.study.targetType === 'prototype' ? 'Prototype Figma' : 'Website Live'})
                  </div>
                  <h1 className="text-2xl font-semibold text-zinc-900 mt-1">{data.study.title}</h1>
                  {data.study.targetType !== 'prototype' && (
                    <div className="text-xs font-mono text-zinc-500 mt-1">{data.study.baseUrl}</div>
                  )}
                </div>
                <div className="text-xs text-zinc-500 tabular-nums">Dicetak: {printDate}</div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="border border-zinc-200 rounded-md px-3 py-2">
                  <div className="text-[11px] text-zinc-500">Learnability</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {usabilityMetrics.learnabilityPct.toFixed(1)}%
                  </div>
                </div>
                <div className="border border-zinc-200 rounded-md px-3 py-2">
                  <div className="text-[11px] text-zinc-500">Efficiency</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {usabilityMetrics.efficiencyAvgSec.toFixed(2)} dtk
                  </div>
                </div>
                <div className="border border-zinc-200 rounded-md px-3 py-2">
                  <div className="text-[11px] text-zinc-500">Error Rate</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {usabilityMetrics.errorRatePct.toFixed(1)}%
                  </div>
                </div>
                <div className="border border-zinc-200 rounded-md px-3 py-2">
                  <div className="text-[11px] text-zinc-500">Satisfaction (SUS)</div>
                  <div className="text-base font-semibold text-zinc-900 tabular-nums">
                    {data.sus.avgSusScore !== null ? data.sus.avgSusScore.toFixed(1) : '-'}
                  </div>
                </div>
              </div>
            </header>

            {sections.narrative && (
              <section className="space-y-2 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Ringkasan Narasi
                </h2>
                <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">
                  {data.narrativeSummary}
                </p>
              </section>
            )}

            {sections.scenarios && scenarios.length > 0 && (
              <section className="space-y-2 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Skenario Task
                </h2>
                <table className="w-full text-xs border border-zinc-200 border-collapse">
                  <thead className="bg-zinc-50">
                    <tr>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Task</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">
                        Konteks & Instruksi
                      </th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">
                        Tujuan Pengujian
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.map((sc) => (
                      <tr key={sc.missionId} className="align-top">
                        <td className="border border-zinc-200 px-2.5 py-1.5 font-medium whitespace-nowrap">
                          Task {sc.orderIndex}: {sc.title}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
                          {sc.contextText?.trim() && (
                            <div className="mb-0.5">
                              <strong>Konteks:</strong> {sc.contextText.trim()}
                            </div>
                          )}
                          <div>{sc.instruction || '-'}</div>
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
                          {sc.objectiveText}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {sections.funnel && analytics && analytics.funnel.length > 0 && (
              <section className="space-y-3 break-inside-avoid">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                    Funnel Keberhasilan per Task
                  </h2>
                  <div className="flex items-center gap-3 text-[11px] text-zinc-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Sukses Murni
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Sukses + Petunjuk
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Gagal / Drop-off
                    </span>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {analytics.funnel.map((f) => {
                    const tot = Math.max(1, f.totalAttempts);
                    const uPct =
                      f.totalAttempts > 0 ? Math.round((f.unassistedSuccess / tot) * 100) : 0;
                    const aPct =
                      f.totalAttempts > 0 ? Math.round((f.assistedSuccess / tot) * 100) : 0;
                    const failCount = f.giveUp + f.dropOff;
                    const failPct = f.totalAttempts > 0 ? Math.max(0, 100 - uPct - aPct) : 0;
                    return (
                      <div key={f.orderIndex} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-zinc-800">
                            Task {f.orderIndex}: {f.title}
                          </span>
                          <span className="text-[11px] text-zinc-600 tabular-nums">
                            Murni {uPct}% · Petunjuk {aPct}% · Gagal {failPct}% (
                            {f.unassistedSuccess + f.assistedSuccess}/{f.totalAttempts})
                          </span>
                        </div>
                        <div className="h-2.5 w-full bg-zinc-100 rounded-full overflow-hidden flex">
                          <div
                            className="bg-emerald-600"
                            style={{ width: `${(f.unassistedSuccess / tot) * 100}%` }}
                          />
                          <div
                            className="bg-amber-400"
                            style={{ width: `${(f.assistedSuccess / tot) * 100}%` }}
                          />
                          <div
                            className="bg-rose-500"
                            style={{ width: `${(failCount / tot) * 100}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {sections.quantitative && (
              <section className="space-y-4">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Hasil Kuantitatif per Task
                </h2>
                {data.tasks.map((t) => (
                  <div key={t.missionId} className="space-y-2 break-inside-avoid overflow-x-auto">
                    <h3 className="text-sm font-semibold text-zinc-800">
                      Task {t.orderIndex}: {t.title}
                    </h3>
                    <table className="w-full text-[11px] border border-zinc-200 border-collapse tabular-nums">
                      <thead className="bg-zinc-50">
                        <tr>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Responden</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">
                            Waktu (dtk)
                          </th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">Klik</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">
                            Salah Klik
                          </th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">Nyasar</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">
                            Rage/Dead
                          </th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Petunjuk</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Status</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-right">
                            Success Rate
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {t.quantitative.map((q) => (
                          <tr key={q.resultId}>
                            <td className="border border-zinc-200 px-2 py-1.5 font-medium">
                              {q.participantCode}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {q.durationSec.toFixed(2)}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {q.clickCount}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {q.wrongClickCount}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {q.offPathCount}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {q.rageClickCount} / {q.deadClickCount}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">
                              {HINT_LABEL[q.hintSource] ?? q.hintSource}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">
                              {formatMissionStatusText(q.status)}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right font-medium">
                              {q.successRatePct}%
                            </td>
                          </tr>
                        ))}
                        {t.quantitative.length > 0 && (
                          <tr className="bg-zinc-50 font-semibold">
                            <td className="border border-zinc-200 px-2 py-1.5">
                              Rata-rata / Total
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.avgDurationSec.toFixed(2)}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.avgClicks}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.wrongClickTotal}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.offPathTotal}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.rageClickTotal} / {t.summary.deadClickTotal}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">-</td>
                            <td className="border border-zinc-200 px-2 py-1.5">-</td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-right">
                              {t.summary.successRatePct}%
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            )}

            {sections.qualitative && (
              <section className="space-y-4">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Temuan Kualitatif, Task Issue & Catatan Peneliti
                </h2>
                {data.tasks.map((t) => (
                  <div key={`qual-${t.missionId}`} className="space-y-2 break-inside-avoid">
                    <h3 className="text-sm font-semibold text-zinc-800">
                      Task {t.orderIndex}: {t.title}
                    </h3>
                    <table className="w-full text-[11px] border border-zinc-200 border-collapse">
                      <thead className="bg-zinc-50">
                        <tr>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Resp</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Status</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Petunjuk</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">SEQ</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">
                            Feedback Responden
                          </th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">
                            Task Issue
                          </th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">
                            Catatan Peneliti
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {t.qualitative.map((q) => (
                          <tr key={q.resultId} className="align-top">
                            <td className="border border-zinc-200 px-2 py-1.5 font-medium tabular-nums">
                              {q.participantCode}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">
                              {formatMissionStatusText(q.status)}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">
                              {HINT_LABEL[q.hintSource] ?? q.hintSource}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center tabular-nums">
                              {q.seqScore ?? '-'}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-zinc-700">
                              <div className="space-y-1">
                                {q.feedbackTags && q.feedbackTags.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {q.feedbackTags.map((tag) => (
                                      <span
                                        key={tag}
                                        className="px-1.5 py-0.5 text-[10px] rounded border border-zinc-300 bg-zinc-50 text-zinc-800"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div>{q.feedbackText || (q.feedbackTags?.length ? '' : '-')}</div>
                              </div>
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5">
                              <div className="space-y-0.5">
                                {q.autoFlags.length > 0 && (
                                  <div className="text-[10px] text-amber-800">
                                    {q.autoFlags.join(', ')}
                                  </div>
                                )}
                                {q.usabilityIssue && (
                                  <div className="font-medium text-zinc-900">
                                    {q.usabilityIssue}
                                  </div>
                                )}
                                {q.autoFlags.length === 0 && !q.usabilityIssue && '-'}
                              </div>
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-zinc-700">
                              {q.researcherNote || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            )}

            {sections.issues && (data.issues?.length ?? 0) > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Sintesis Isu UX (Skala Severity Nielsen 0–4)
                </h2>
                <table className="w-full text-xs border border-zinc-200 border-collapse">
                  <thead className="bg-zinc-50">
                    <tr>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Severity</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">
                        Judul Isu & Deskripsi
                      </th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Task / Tag</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">
                        Bukti Timestamp Replay
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.issues!.map((iss) => {
                      const metaSev = getNielsenSeverityMeta(iss.severity);
                      return (
                        <tr key={iss.id} className="align-top">
                          <td className="border border-zinc-200 px-2.5 py-1.5 font-semibold tabular-nums whitespace-nowrap">
                            {metaSev.code} · {metaSev.shortLabel}
                          </td>
                          <td className="border border-zinc-200 px-2.5 py-1.5">
                            <div className="font-semibold text-zinc-900">{iss.title}</div>
                            {iss.description && (
                              <div className="text-[11px] text-zinc-600 mt-0.5">
                                {iss.description}
                              </div>
                            )}
                          </td>
                          <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
                            <div>
                              {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                            </div>
                            {iss.tag && <div className="text-[11px] text-zinc-500">{iss.tag}</div>}
                          </td>
                          <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
                            {iss.evidence.length === 0 ? (
                              '-'
                            ) : (
                              <ul className="space-y-0.5">
                                {iss.evidence.map((ev) => (
                                  <li key={ev.noteId} className="tabular-nums">
                                    <strong>{ev.participantCode}</strong> (
                                    {formatOffsetMs(ev.offsetMs)}): {ev.note}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            )}

            {sections.sus && (
              <section className="space-y-5">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  System Usability Scale (SUS)
                </h2>
                <p className="text-sm text-zinc-800 tabular-nums">
                  Rata-rata Skor SUS:{' '}
                  <strong>
                    {data.sus.avgSusScore !== null ? data.sus.avgSusScore.toFixed(1) : '-'}
                  </strong>
                  {data.sus.interpretation &&
                    ` (${data.sus.interpretation.acceptability}, Grade ${data.sus.interpretation.grade}: ${data.sus.interpretation.adjective})`}
                </p>

                <div className="break-inside-avoid">
                  <SusRatingRuler score={data.sus.avgSusScore} variant="semantic" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs break-inside-avoid">
                  <div>
                    <h3 className="font-semibold text-zinc-800 mb-1.5">Skala Likert</h3>
                    <table className="w-full border border-zinc-200 border-collapse tabular-nums">
                      <thead className="bg-zinc-50">
                        <tr>
                          <th className="border border-zinc-200 px-2 py-1 text-center w-12">Skor</th>
                          <th className="border border-zinc-200 px-2 py-1 text-left">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {SUS_LIKERT_SCALE.map((l) => (
                          <tr key={l.score}>
                            <td className="border border-zinc-200 px-2 py-1 text-center font-medium">
                              {l.score}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1">{l.label}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div>
                    <h3 className="font-semibold text-zinc-800 mb-1.5">
                      Rentang Grade SUS (Bangor et al.)
                    </h3>
                    <table className="w-full border border-zinc-200 border-collapse tabular-nums">
                      <thead className="bg-zinc-50">
                        <tr>
                          <th className="border border-zinc-200 px-2 py-1 text-center w-16">Grade</th>
                          <th className="border border-zinc-200 px-2 py-1 text-left">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {SUS_GRADE_RANGES.map((g) => (
                          <tr key={g.grade}>
                            <td className="border border-zinc-200 px-2 py-1 text-center font-semibold">
                              {g.grade}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1">{g.rangeLabel}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-1.5 break-inside-avoid">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    Daftar 10 Pernyataan SUS (Ganjil: x - 1, Genap: 5 - x, Total × 2,5)
                  </h3>
                  <table className="w-full text-xs border border-zinc-200 border-collapse">
                    <thead className="bg-zinc-50">
                      <tr>
                        <th className="border border-zinc-200 px-2 py-1 text-center w-12">Kode</th>
                        <th className="border border-zinc-200 px-2 py-1 text-left">Pernyataan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SUS_QUESTIONS_ID.map((q) => (
                        <tr key={q.code}>
                          <td className="border border-zinc-200 px-2 py-1 text-center font-mono">
                            {q.code}
                          </td>
                          <td className="border border-zinc-200 px-2 py-1">
                            {q.text}
                            {q.polarity === 'negative' ? ' (R)' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Skor Mentah SUS */}
                <div className="space-y-1.5 break-inside-avoid overflow-x-auto">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    Tabel Skor Mentah SUS (Q1–Q10)
                  </h3>
                  <table className="w-full text-xs border border-zinc-200 border-collapse tabular-nums">
                    <thead className="bg-zinc-50">
                      <tr>
                        <th className="border border-zinc-200 px-2 py-1 text-left">Responden</th>
                        {Array.from({ length: 10 }, (_, i) => (
                          <th key={i} className="border border-zinc-200 px-2 py-1 text-center">
                            Q{i + 1}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.sus.rawTable.map((r) => (
                        <tr key={r.sessionId}>
                          <td className="border border-zinc-200 px-2 py-1 font-medium">
                            {r.participantCode}
                          </td>
                          {r.answers.map((ans, idx) => (
                            <td key={idx} className="border border-zinc-200 px-2 py-1 text-center">
                              {ans}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {data.sus.rawTable.length > 0 && (
                        <tr className="bg-zinc-50 font-semibold">
                          <td className="border border-zinc-200 px-2 py-1">Rata-rata</td>
                          {avgRawPerQ.map((v, idx) => (
                            <td key={idx} className="border border-zinc-200 px-2 py-1 text-center">
                              {v}
                            </td>
                          ))}
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Perhitungan SUS */}
                <div className="space-y-1.5 break-inside-avoid overflow-x-auto">
                  <h3 className="text-xs font-semibold text-zinc-800">Tabel Perhitungan SUS</h3>
                  <table className="w-full text-[11px] border border-zinc-200 border-collapse tabular-nums">
                    <thead className="bg-zinc-50">
                      <tr>
                        <th className="border border-zinc-200 px-2 py-1 text-left">Responden</th>
                        {Array.from({ length: 10 }, (_, i) => (
                          <th key={i} className="border border-zinc-200 px-1.5 py-1 text-center">
                            C{i + 1}
                          </th>
                        ))}
                        <th className="border border-zinc-200 px-2 py-1 text-center">Jumlah</th>
                        <th className="border border-zinc-200 px-2 py-1 text-center">Skor ×2,5</th>
                        <th className="border border-zinc-200 px-2 py-1 text-center">Grade</th>
                        <th className="border border-zinc-200 px-2 py-1 text-left">Kategori</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sus.calculationTable.map((c) => (
                        <tr key={c.sessionId}>
                          <td className="border border-zinc-200 px-2 py-1 font-medium">
                            {c.participantCode}
                          </td>
                          {c.convertedScores.map((val, idx) => (
                            <td key={idx} className="border border-zinc-200 px-1.5 py-1 text-center">
                              {val}
                            </td>
                          ))}
                          <td className="border border-zinc-200 px-2 py-1 text-center">
                            {c.rawSum}
                          </td>
                          <td
                            className={`border border-zinc-200 px-2 py-1 text-center font-semibold ${susTintSummary(c.totalScore)}`}
                          >
                            {c.totalScore.toFixed(1)}
                          </td>
                          <td className="border border-zinc-200 px-2 py-1 text-center font-medium">
                            {c.grade}
                          </td>
                          <td className="border border-zinc-200 px-2 py-1">{c.acceptability}</td>
                        </tr>
                      ))}
                      {data.sus.calculationTable.length > 0 && data.sus.avgSusScore !== null && (
                        <tr className="bg-zinc-50 font-semibold">
                          <td className="border border-zinc-200 px-2 py-1">Rata-rata</td>
                          <td colSpan={10} className="border border-zinc-200 px-2 py-1 text-center">
                            -
                          </td>
                          <td className="border border-zinc-200 px-2 py-1 text-center">
                            {(data.sus.avgSusScore / 2.5).toFixed(1)}
                          </td>
                          <td
                            className={`border border-zinc-200 px-2 py-1 text-center ${susTintSummary(data.sus.avgSusScore)}`}
                          >
                            {data.sus.avgSusScore.toFixed(1)}
                          </td>
                          <td className="border border-zinc-200 px-2 py-1 text-center">
                            {data.sus.interpretation?.grade ?? '-'}
                          </td>
                          <td className="border border-zinc-200 px-2 py-1">
                            {data.sus.interpretation?.acceptability ?? '-'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {sections.susDiagnostics && data.sus.calculationTable.length > 0 && (
                  <div className="space-y-1.5 break-inside-avoid">
                    <h3 className="text-xs font-semibold text-zinc-800">
                      Diagnostik per Butir (Q1–Q10)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {susDiagnostics.map((d) => (
                        <div
                          key={d.code}
                          className="flex items-center justify-between gap-2 border border-zinc-200 rounded px-2.5 py-1.5"
                        >
                          <span className="truncate">
                            <strong className="font-mono">{d.code}</strong> {d.text}
                          </span>
                          <span
                            className={`font-semibold tabular-nums shrink-0 ${
                              d.isWeakest ? 'text-rose-700' : 'text-zinc-900'
                            }`}
                          >
                            {d.avgConverted.toFixed(1)}/4
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {sections.customSurvey && customSurvey.length > 0 && (
              <section className="space-y-3 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Ringkasan Pertanyaan Tambahan
                </h2>
                <div className="space-y-3">
                  {customSurvey.map((q, idx) => (
                    <div
                      key={q.questionId}
                      className="border border-zinc-200 rounded-md p-3 space-y-1.5 text-xs"
                    >
                      <div className="font-semibold text-zinc-900">
                        {idx + 1}. {q.prompt}
                        {q.questionType === 'scale_5' && q.avgScale !== null && (
                          <span className="ml-2 text-zinc-600 tabular-nums">
                            (Rata-rata {q.avgScale.toFixed(1)}/5)
                          </span>
                        )}
                      </div>
                      {q.questionType === 'open_text' ? (
                        <ul className="space-y-1 text-zinc-700">
                          {q.responses.map((r) => (
                            <li key={r.sessionId}>
                              <strong className="tabular-nums">{r.participantCode}:</strong>{' '}
                              {r.answerValue}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="flex flex-wrap gap-3 text-zinc-700 tabular-nums">
                          {q.distribution.map((d) => (
                            <span key={d.label}>
                              {d.label}: <strong>{d.count}</strong> ({d.pct}%)
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {sections.profiles && data.profiles.length > 0 && (
              <section className="space-y-2 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Profil Responden
                </h2>
                <table className="w-full text-xs border border-zinc-200 border-collapse">
                  <thead className="bg-zinc-50">
                    <tr>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Responden</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Nama</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Perangkat</th>
                      {data.study.profileFields.map((f) => (
                        <th key={f.id} className="border border-zinc-200 px-2.5 py-1.5 text-left">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.profiles.map((p) => (
                      <tr key={p.sessionId}>
                        <td className="border border-zinc-200 px-2.5 py-1.5 font-medium tabular-nums">
                          {p.participantCode}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5">
                          {p.participantName}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5">
                          {p.viewportBucket}
                        </td>
                        {data.study.profileFields.map((f) => (
                          <td key={f.id} className="border border-zinc-200 px-2.5 py-1.5">
                            {p.profile[f.id] ?? '-'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {sections.crossTabs && (data.crossTabs?.length ?? 0) > 0 && (
              <section className="space-y-3 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Perbandingan Segmen (Cross-Tab)
                </h2>
                {data.crossTabs!.map((grp) => (
                  <div key={grp.dimensionId} className="space-y-1.5 overflow-x-auto">
                    <h3 className="text-xs font-semibold text-zinc-800">{grp.dimensionLabel}</h3>
                    <table className="w-full text-xs border border-zinc-200 border-collapse tabular-nums">
                      <thead className="bg-zinc-50">
                        <tr>
                          <th className="border border-zinc-200 px-2 py-1.5 text-left">Segmen</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Resp.</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Learnability</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Efficiency</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Error Rate</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">SUS</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Grade</th>
                          <th className="border border-zinc-200 px-2 py-1.5 text-center">Kategori</th>
                        </tr>
                      </thead>
                      <tbody>
                        {grp.rows.map((r) => (
                          <tr key={r.segmentKey} className={r.isTotal ? 'bg-zinc-50 font-semibold' : ''}>
                            <td className="border border-zinc-200 px-2 py-1.5">{r.segmentLabel}</td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">{r.respondentCount}</td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">
                              {fmtDec(r.learnabilityPct, 2)}%
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">
                              {fmtDec(r.efficiencyAvgSec, 2)} dtk
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">
                              {fmtDec(r.errorRatePct, 2)}%
                            </td>
                            <td
                              className={`border border-zinc-200 px-2 py-1.5 text-center font-semibold ${
                                !r.isTotal && r.avgSusScore !== null ? susTintSummary(r.avgSusScore) : ''
                              }`}
                            >
                              {r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-'}
                            </td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">{r.susGrade}</td>
                            <td className="border border-zinc-200 px-2 py-1.5 text-center">{r.susAcceptability}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            )}

            {meta.includeHeatmapThumbnails !== false && visuals.length > 0 && (
              <section className="space-y-3 break-inside-avoid">
                <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
                  Bukti Visual Heatmap &amp; Pola Klik
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visuals.map((v) => (
                    <HeatmapVisualCard key={v.missionId} visual={v} compact />
                  ))}
                </div>
              </section>
            )}

            <footer className="pt-4 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
              <span>{UTEST_ATTRIBUTION.footerText}</span>
              <span className="tabular-nums">Dicetak: {printDate}</span>
            </footer>
          </article>
        )}

        {/* Dedicated Bottom Action Bar (Tombol Akhir Cetak / Unduh PDF) */}
        <div className="print:hidden mt-6 bg-mz-surface border border-mz-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-mz-ink">Laporan Siap Dibagikan &amp; Diunduh</div>
            <div className="text-xs text-mz-muted">
              {downloadingPdf ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  Menyusun file PDF A4 sesuai format aktif...
                </span>
              ) : (
                'Semua ekspor (PDF, Word, Markdown) mengikuti format aktif, atau buat Slide 16:9 & tautan publik.'
              )}
            </div>
          </div>
          {actionButtons}
        </div>
      </main>

      <ReportShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        studyId={studyId}
        initialShare={shareState}
        onUpdated={(next) => setShareState(next)}
      />
    </div>
  );
}
