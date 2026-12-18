import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import {
  computeSusItemDiagnostics,
  getNielsenSeverityMeta,
  type ProfileFieldDef,
  type StudyIssueDto,
} from '@utest/shared';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { formatOffset } from '../../components/ReplayViewer.js';
import { formatMissionStatusText } from '../../components/StatusBadge.js';
import type { CustomSurveySummary, SusAndProfileProps } from '../../components/SusReportTables.js';
import type { TaskTableData } from '../../components/TaskReportTables.js';
import { ErrorState, buttonClasses } from '../../components/ui/index.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';

interface PrintReportData {
  study: {
    id: string;
    title: string;
    baseUrl: string;
    targetType?: 'web' | 'prototype';
    profileFields: ProfileFieldDef[];
  };
  narrativeSummary: string;
  profiles: SusAndProfileProps['profiles'];
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
  customSurvey?: CustomSurveySummary[];
  issues?: StudyIssueDto[];
}

interface PrintAnalyticsData {
  analytics: {
    totalSessions: number;
    completedCount: number;
    overallCompletionRate: number;
    avgTaskDurationSec: number;
    funnel: {
      orderIndex: number;
      title: string;
      totalAttempts: number;
      unassistedSuccess: number;
      assistedSuccess: number;
      giveUp: number;
      dropOff: number;
    }[];
  };
}

export function ReportPrintPage({ user: _user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();

  const [sections, setSections] = useState({
    narrative: true,
    funnel: true,
    quantitative: true,
    qualitative: true,
    issues: true,
    sus: true,
    customSurvey: true,
    profiles: true,
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['report-tables', studyId],
    queryFn: () => apiFetch<PrintReportData>(`/api/studies/${studyId}/reports/tables`),
    enabled: Boolean(studyId),
  });

  const analyticsQuery = useQuery({
    queryKey: ['analytics', studyId],
    queryFn: () => apiFetch<PrintAnalyticsData>(`/api/studies/${studyId}/analytics`),
    enabled: Boolean(studyId),
  });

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
  const susDiagnostics = computeSusItemDiagnostics(
    data.sus.calculationTable.map((c) => c.convertedScores),
  );
  const clampedSus =
    data.sus.avgSusScore !== null ? Math.max(0, Math.min(100, data.sus.avgSusScore)) : null;
  const customSurvey = data.customSurvey ?? [];
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const toggleSection = (key: keyof typeof sections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="min-h-dvh bg-ios-bg print:bg-white">
      {/* Non-print Toolbar */}
      <div className="print:hidden ios-chrome-bar px-4 py-3 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={`/studies/${studyId}/analytics`}
              className={buttonClasses({ variant: 'secondary', size: 'sm' })}
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Kembali
            </Link>
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-ios-secondary">
              {(
                [
                  { key: 'narrative', label: 'Narasi' },
                  { key: 'funnel', label: 'Funnel' },
                  { key: 'quantitative', label: 'Kuantitatif' },
                  { key: 'qualitative', label: 'Kualitatif' },
                  { key: 'issues', label: 'Sintesis Isu' },
                  { key: 'sus', label: 'SUS' },
                  { key: 'customSurvey', label: 'Survei' },
                  { key: 'profiles', label: 'Profil' },
                ] as const
              ).map((item) => (
                <label key={item.key} className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sections[item.key]}
                    onChange={() => toggleSection(item.key)}
                  />
                  {item.label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => window.print()}
              className={buttonClasses({ variant: 'primary', size: 'sm' })}
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Cetak / Simpan PDF
            </button>
          </div>
        </div>
      </div>

      {/* Printable Report Document (locked to crisp white paper + dark ink) */}
      <article
        id="main-content"
        className="utest-print-paper max-w-4xl mx-auto bg-white text-zinc-900 my-6 print:my-0 p-8 print:p-0 space-y-8 border border-zinc-200 rounded-2xl print:rounded-none print:border-none shadow-sm print:shadow-none"
        style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
      >
        <header className="border-b border-zinc-200 pb-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-xs text-zinc-500 uppercase tracking-wider">
                Laporan Evaluasi Usability: UTest ({data.study.targetType === 'prototype' ? 'Prototype Figma' : 'Website Live'})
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
              <div className="text-[11px] text-zinc-500">Responden</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {analytics ? `${analytics.completedCount}/${analytics.totalSessions}` : data.profiles.length}
              </div>
            </div>
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Completion Rate</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {analytics ? `${analytics.overallCompletionRate}%` : '-'}
              </div>
            </div>
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Rata-rata Durasi</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {analytics ? `${analytics.avgTaskDurationSec} dtk` : '-'}
              </div>
            </div>
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Rata-rata SUS</div>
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
                const uPct = f.totalAttempts > 0 ? Math.round((f.unassistedSuccess / tot) * 100) : 0;
                const aPct = f.totalAttempts > 0 ? Math.round((f.assistedSuccess / tot) * 100) : 0;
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
              <div key={t.missionId} className="space-y-2 break-inside-avoid">
                <h3 className="text-sm font-semibold text-zinc-800">
                  Task {t.orderIndex}: {t.title}
                </h3>
                <table className="w-full text-xs border border-zinc-200 border-collapse tabular-nums">
                  <thead className="bg-zinc-50">
                    <tr>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Responden</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-right">Waktu (dtk)</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-right">Klik</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-right">Salah Klik</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-right">Rage/Dead</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.quantitative.map((q) => (
                      <tr key={q.resultId}>
                        <td className="border border-zinc-200 px-2.5 py-1.5 font-medium">
                          {q.participantCode}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {q.durationSec.toFixed(2)}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {q.clickCount}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {q.wrongClickCount}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {q.rageClickCount} / {q.deadClickCount}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5">
                          {formatMissionStatusText(q.status)}
                        </td>
                      </tr>
                    ))}
                    {t.quantitative.length > 0 && (
                      <tr className="bg-zinc-50 font-semibold">
                        <td className="border border-zinc-200 px-2.5 py-1.5">Rata-rata / Total</td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {t.summary.avgDurationSec.toFixed(2)}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {t.summary.avgClicks}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {t.summary.wrongClickTotal}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-right">
                          {t.summary.rageClickTotal} / {t.summary.deadClickTotal}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5">
                          {t.summary.successRatePct}% sukses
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
                <table className="w-full text-xs border border-zinc-200 border-collapse">
                  <thead className="bg-zinc-50">
                    <tr>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Resp</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-center">SEQ</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Feedback Responden</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Task Issue</th>
                      <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Catatan Peneliti</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.qualitative.map((q) => (
                      <tr key={q.resultId} className="align-top">
                        <td className="border border-zinc-200 px-2.5 py-1.5 font-medium tabular-nums">
                          {q.participantCode}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-center tabular-nums">
                          {q.seqScore ?? '-'}
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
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
                        <td className="border border-zinc-200 px-2.5 py-1.5">
                          <div className="space-y-0.5">
                            {q.autoFlags.length > 0 && (
                              <div className="text-[11px] text-amber-800">
                                {q.autoFlags.join(', ')}
                              </div>
                            )}
                            {q.usabilityIssue && (
                              <div className="font-medium text-zinc-900">{q.usabilityIssue}</div>
                            )}
                            {q.autoFlags.length === 0 && !q.usabilityIssue && '-'}
                          </div>
                        </td>
                        <td className="border border-zinc-200 px-2.5 py-1.5 text-zinc-700">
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
                  <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Judul Isu & Deskripsi</th>
                  <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Task / Tag</th>
                  <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Bukti Timestamp Replay</th>
                </tr>
              </thead>
              <tbody>
                {data.issues!.map((iss) => {
                  const meta = getNielsenSeverityMeta(iss.severity);
                  return (
                    <tr key={iss.id} className="align-top">
                      <td className="border border-zinc-200 px-2.5 py-1.5 font-semibold tabular-nums whitespace-nowrap">
                        {meta.code} · {meta.shortLabel}
                      </td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">
                        <div className="font-semibold text-zinc-900">{iss.title}</div>
                        {iss.description && (
                          <div className="text-[11px] text-zinc-600 mt-0.5">{iss.description}</div>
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
                                <strong>{ev.participantCode}</strong> ({formatOffset(ev.offsetMs)}):{' '}
                                {ev.note}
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
          <section className="space-y-4 break-inside-avoid">
            <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
              Skor System Usability Scale (SUS)
            </h2>
            <p className="text-sm text-zinc-800 tabular-nums">
              Rata-rata Skor SUS:{' '}
              <strong>{data.sus.avgSusScore !== null ? data.sus.avgSusScore.toFixed(1) : '-'}</strong>
              {data.sus.interpretation &&
                ` (${data.sus.interpretation.acceptability}, Grade ${data.sus.interpretation.grade}: ${data.sus.interpretation.adjective})`}
            </p>

            <div className="space-y-1">
              <div className="relative h-2.5 w-full rounded-full overflow-hidden flex border border-zinc-200">
                <div className="bg-rose-100" style={{ width: '50%' }} />
                <div className="bg-amber-100" style={{ width: '18%' }} />
                <div className="bg-emerald-100" style={{ width: '32%' }} />
                <div className="absolute top-0 bottom-0 w-px bg-zinc-400" style={{ left: '68%' }} />
                {clampedSus !== null && (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-zinc-900 border-2 border-white"
                    style={{ left: `${clampedSus}%` }}
                  />
                )}
              </div>
              <div className="flex justify-between text-[11px] text-zinc-500 tabular-nums">
                <span>0 · Not Acceptable</span>
                <span>50 · Marginal</span>
                <span>68 · Acceptable</span>
                <span>100</span>
              </div>
            </div>

            {data.sus.calculationTable.length > 0 && (
              <div className="space-y-1.5">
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
                <div key={q.questionId} className="border border-zinc-200 rounded-md p-3 space-y-1.5 text-xs">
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
                    <td className="border border-zinc-200 px-2.5 py-1.5">{p.participantName}</td>
                    <td className="border border-zinc-200 px-2.5 py-1.5">{p.viewportBucket}</td>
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
      </article>
    </div>
  );
}
