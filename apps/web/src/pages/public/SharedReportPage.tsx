import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  FileText,
  Loader2,
  Lock,
  Presentation,
  Printer,
  Sparkles,
} from 'lucide-react';
import {
  UTEST_ATTRIBUTION,
  computeUsabilityMetrics,
  formatMissionObjective,
  type PersistedReportMeta,
  type TaskScenarioRow,
  type UsabilityMetricsSummary,
} from '@utest/shared';
import { apiFetch, ApiError } from '../../api/client.js';
import { AcademicReportPreview } from '../../components/AcademicReportPreview.js';
import { ExecutiveReportPreview } from '../../components/ExecutiveReportPreview.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, Input, buttonClasses } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import { triggerFileDownload } from '../../utils/academicExport.js';
import {
  generateStudyReportPdf,
  triggerPdfDownload,
  type AcademicPdfSections,
} from '../../utils/academicPdf.js';
import {
  createDefaultAcademicMeta,
  type AcademicReportMeta,
  type PrintAnalyticsData,
  type PrintReportData,
  type ReportFormatMode,
  type ReportTaskVisual,
} from '../../utils/academicReportMeta.js';
import { buildStandaloneSlideDeckHtml } from '../../utils/slideDeckExport.js';

type PublicReportResponse =
  | {
      locked: true;
      studyTitle: string;
      targetType: 'web' | 'prototype';
    }
  | {
      locked: false;
      defaultFormat: ReportFormatMode;
      anonymized: boolean;
      reportMeta: PersistedReportMeta | null;
      study: PrintReportData['study'];
      analytics: PrintAnalyticsData['analytics'];
      report: PrintReportData;
      visuals: ReportTaskVisual[];
    };

const DEFAULT_SECTIONS: AcademicPdfSections = {
  narrative: true,
  scenarios: true,
  quantitative: true,
  qualitative: true,
  issues: true,
  sus: true,
  susDiagnostics: true,
  customSurvey: true,
  profiles: true,
  crossTabs: true,
};

export function SharedReportPage() {
  const { shareToken = '' } = useParams();
  const { toast } = useToast();
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [formatOverride, setFormatOverride] = useState<'executive' | 'academic' | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingSlides, setDownloadingSlides] = useState(false);

  const query = useQuery({
    queryKey: ['public-shared-report', shareToken],
    queryFn: () =>
      apiFetch<PublicReportResponse>(`/api/public/reports/${encodeURIComponent(shareToken)}`),
    enabled: Boolean(shareToken),
    retry: false,
  });

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) return;
    setPinError('');
    setUnlocking(true);
    try {
      await apiFetch(`/api/public/reports/${encodeURIComponent(shareToken)}/verify-pin`, {
        method: 'POST',
        body: JSON.stringify({ pin: pin.trim() }),
      });
      setPin('');
      await query.refetch();
    } catch (err) {
      setPinError(err instanceof ApiError ? err.message : 'PIN akses tidak sesuai.');
    } finally {
      setUnlocking(false);
    }
  };

  if (query.isLoading) {
    return (
      <div className="min-h-dvh mz-workspace bg-mz-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-mz-surface border border-mz-border rounded-2xl p-6 space-y-3">
          <div className="h-5 w-36 bg-mz-tile animate-pulse rounded-md" />
          <div className="h-4 w-full bg-mz-tile animate-pulse rounded-md" />
          <div className="h-10 w-full bg-mz-tile animate-pulse rounded-xl" />
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <main className="min-h-dvh mz-workspace bg-mz-canvas mz-dot-grid flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-mz-surface border border-mz-border rounded-2xl p-7 text-center space-y-3 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
          <div className="flex justify-center">
            <UTestLogo />
          </div>
          <h1 className="text-base font-bold text-mz-ink">Laporan Tidak Tersedia</h1>
          <p className="text-xs text-mz-muted">
            Tautan laporan ini tidak valid atau akses publiknya sudah dinonaktifkan oleh pemilik studi.
          </p>
        </div>
      </main>
    );
  }

  if (query.data.locked) {
    return (
      <main className="min-h-dvh mz-workspace bg-mz-canvas mz-dot-grid flex items-center justify-center p-4">
        <div className="fixed top-4 right-4">
          <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
        </div>
        <div className="w-full max-w-sm bg-mz-surface border border-mz-border rounded-2xl p-6 space-y-4 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between">
            <UTestLogo />
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-mz-accent-soft text-mz-accent text-[11px] font-semibold">
              <Lock className="w-3 h-3" aria-hidden="true" />
              Terproteksi PIN
            </span>
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-mz-ink">{query.data.studyTitle}</h1>
            <p className="text-xs text-mz-muted">
              Masukkan PIN yang diberikan pemilik studi untuk membaca laporan ini.
            </p>
          </div>
          <form onSubmit={handleUnlock} className="space-y-3">
            <Input
              type="password"
              required
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Masukkan PIN akses..."
            />
            {pinError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"
              >
                {pinError}
              </div>
            )}
            <Button type="submit" variant="primary" size="md" loading={unlocking} className="w-full">
              Buka Laporan
            </Button>
          </form>
        </div>
      </main>
    );
  }

  const payload = query.data;
  const data = payload.report;
  const analytics = payload.analytics;
  const visuals = payload.visuals ?? [];
  const activeFormat: 'executive' | 'academic' =
    formatOverride ?? (payload.defaultFormat === 'academic' ? 'academic' : 'executive');

  const defaultMeta = createDefaultAcademicMeta(data.study.title);
  const meta: AcademicReportMeta = payload.reportMeta
    ? {
        ...defaultMeta,
        ...payload.reportMeta,
        reportTitle: payload.reportMeta.reportTitle || defaultMeta.reportTitle,
        reportDate: payload.reportMeta.reportDate || defaultMeta.reportDate,
      }
    : defaultMeta;

  const metrics: UsabilityMetricsSummary =
    data.usabilityMetrics ??
    analytics?.usabilityMetrics ??
    computeUsabilityMetrics(
      data.tasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.quantitative.length,
        unassistedSuccessCount: t.issueSummary.unassistedSuccessCount,
        assistedSuccessCount: t.quantitative.filter((q) => q.status === 'success' && q.usedHint).length,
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

  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const fileSlug =
    data.study.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'utest';

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const blob = await generateStudyReportPdf({
        format: activeFormat,
        data,
        analytics,
        meta,
        sections: DEFAULT_SECTIONS,
        visuals,
      });
      triggerPdfDownload(blob, `laporan-${activeFormat}-${fileSlug}.pdf`);
      toast('PDF berhasil diunduh');
    } catch {
      toast('Gagal mengunduh PDF', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadSlides = async () => {
    setDownloadingSlides(true);
    try {
      const html = await buildStandaloneSlideDeckHtml({ data, analytics, meta, visuals });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      triggerFileDownload(blob, `slide-${fileSlug}.html`);
      toast('Deck Slide 16:9 berhasil diunduh');
    } catch {
      toast('Gagal membuat slide presentasi', 'error');
    } finally {
      setDownloadingSlides(false);
    }
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-canvas print:bg-white pb-12 print:pb-0">
      <header className="print:hidden sticky top-0 z-20 bg-mz-surface/92 backdrop-blur-md border-b border-mz-border">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <UTestLogo />
            <span aria-hidden="true" className="text-mz-muted/50">/</span>
            <span className="text-sm font-semibold text-mz-ink truncate max-w-[200px] sm:max-w-[280px]">
              {data.study.title}
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-mz-tile border border-mz-border text-[10px] font-semibold text-mz-muted">
              Read-Only
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Mode tampilan laporan"
              className="inline-flex rounded-lg border border-mz-border bg-mz-tile p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={activeFormat === 'executive'}
                onClick={() => setFormatOverride('executive')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  activeFormat === 'executive'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                Eksekutif
              </button>
              <button
                type="button"
                aria-pressed={activeFormat === 'academic'}
                onClick={() => setFormatOverride('academic')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  activeFormat === 'academic'
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <FileText className="w-3 h-3" aria-hidden="true" />
                Akademik
              </button>
            </div>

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
              onClick={() => void handleDownloadPdf()}
            >
              {!downloadingPdf && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              Unduh PDF
            </Button>
            <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
          </div>
        </div>
      </header>

      <main id="main-content" className="max-w-4xl mx-auto px-4 print:px-0 my-6 print:my-0">
        {activeFormat === 'executive' ? (
          <article
            key="shared-executive"
            className="utest-print-paper bg-white text-zinc-900 p-6 sm:p-8 print:p-0 border border-zinc-200 rounded-2xl print:rounded-none print:border-none shadow-[0_12px_36px_rgba(15,23,42,0.06)] print:shadow-none mz-tab-enter"
            style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            <ExecutiveReportPreview
              data={data}
              metrics={metrics}
              meta={meta}
              visuals={visuals}
              printDate={printDate}
              anonymizedBanner={payload.anonymized}
            />
          </article>
        ) : (
          <div key="shared-academic" className="mz-tab-enter">
            <AcademicReportPreview
              data={data}
              meta={meta}
              metrics={metrics}
              scenarios={scenarios}
              sections={DEFAULT_SECTIONS}
              visuals={visuals}
            />
          </div>
        )}

        <footer className="print:hidden mt-6 text-center text-[11px] text-mz-muted">
          Laporan Usability Testing · Dibagikan dalam mode baca (Read-Only) melalui{' '}
          <span className="font-semibold text-mz-ink">{UTEST_ATTRIBUTION.shortLabel}</span> ·{' '}
          {meta.reportDate || printDate}
        </footer>
      </main>
    </div>
  );
}
