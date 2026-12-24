import {
  SUS_GRADE_RANGES,
  SUS_LIKERT_SCALE,
  SUS_QUESTIONS_ID,
  getNielsenSeverityMeta,
  selectApaReferences,
  type MergedReportOutput,
} from '@utest/shared';
import { formatOffset } from './ReplayViewer.js';
import { formatMissionStatusText } from './StatusBadge.js';
import { SusRatingRuler } from './SusRatingRuler.js';
import type { AcademicPdfSections } from '../utils/academicPdf.js';
import {
  HINT_LABEL,
  fmtDec,
  parseAcademicAuthors,
  type AcademicReportMeta,
} from '../utils/academicReportMeta.js';

interface CombinedAcademicReportPreviewProps {
  merged: MergedReportOutput;
  meta: AcademicReportMeta;
  sections: AcademicPdfSections;
}

function susTint(score: number): string {
  if (score > 70) return 'bg-emerald-50 text-emerald-900';
  if (score >= 50) return 'bg-amber-50 text-amber-900';
  return 'bg-rose-50 text-rose-900';
}

export function CombinedAcademicReportPreview({
  merged,
  meta,
  sections,
}: CombinedAcademicReportPreviewProps) {
  const opts = merged.options;
  const authors = parseAcademicAuthors(meta.authorsText);
  const instLines = meta.institutionLines
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const titleLines = (
    meta.reportTitle ||
    `Evaluasi UI/UX Gabungan (${merged.sources.length} Studi)\ndengan Usability Testing dan System Usability Scale (SUS)`
  )
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const presetLabel =
    opts.preset === 'merged_all'
      ? 'Gabung Semua'
      : opts.preset === 'separated_by_study'
        ? 'Pisah per Studi'
        : 'Kustom';

  let tblNum = 0;
  let figNum = 0;
  const tblLabels: string[] = [];
  const figLabels: string[] = [];
  const nextTbl = (label: string) => {
    tblNum += 1;
    const cap = `Tabel ${tblNum}. ${label}`;
    tblLabels.push(cap);
    return cap;
  };
  const nextFig = (label: string) => {
    figNum += 1;
    const cap = `Gambar ${figNum}. ${label}`;
    figLabels.push(cap);
    return cap;
  };

  const thCls = 'border border-zinc-900 px-2 py-1.5 font-bold bg-zinc-100 text-zinc-950 text-center';
  const tdCls = 'border border-zinc-900 px-2 py-1.5 text-zinc-900';

  const apaRefs =
    meta.includeReferences !== false
      ? selectApaReferences({ includeSus: sections.sus, includeIssues: sections.issues })
      : [];

  const legendCap = nextTbl('Daftar Studi yang Digabungkan');

  return (
    <div className="utest-academic-doc space-y-6 print:space-y-0">
      {/* Page 1: Cover */}
      <section className="utest-academic-page utest-cover-page bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none px-10 py-14 print:px-6 print:py-8 min-h-[760px] flex flex-col justify-between text-center">
        <div className="space-y-2 pt-4">
          {titleLines.map((line, i) => (
            <h1 key={i} className="text-xl font-bold text-zinc-950 leading-snug">
              {line}
            </h1>
          ))}
          <p className="text-sm italic text-zinc-600 pt-2">
            Laporan Gabungan Multi-Studi (Preset: {presetLabel})
          </p>
          <p className="text-xs text-zinc-600">
            {merged.sources.map((s) => `${s.alias}: ${s.title}`).join(' · ')}
          </p>
        </div>

        <div className="my-8 flex flex-col items-center justify-center gap-6">
          {meta.logoDataUrl && (
            <img
              src={meta.logoDataUrl}
              alt="Logo sampul"
              className="max-h-40 max-w-40 object-contain"
            />
          )}
          {(meta.groupName.trim() || authors.length > 0) && (
            <div className="space-y-4 w-full max-w-sm">
              <div className="space-y-0.5">
                <p className="text-sm text-zinc-800">Disusun oleh:</p>
                {meta.groupName.trim() && (
                  <p className="text-base font-bold text-zinc-950">{meta.groupName.trim()}</p>
                )}
              </div>
              {authors.length > 0 && (
                <div className="space-y-2 pt-2 text-sm font-bold text-zinc-950">
                  {authors.map((a, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-4 text-left">
                      <span>{a.name}</span>
                      {a.id && <span className="tabular-nums shrink-0">({a.id})</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {meta.supervisorName.trim() && (
            <div className="pt-4 space-y-0.5">
              <p className="text-sm text-zinc-800">
                {meta.supervisorLabel.trim() || 'Dosen Pengampu:'}
              </p>
              <p className="text-sm font-bold text-zinc-950">{meta.supervisorName.trim()}</p>
            </div>
          )}
        </div>

        <div className="space-y-1 text-sm font-bold text-zinc-950 uppercase pb-4">
          {instLines.length > 0 ? (
            instLines.map((line, i) => <p key={i}>{line}</p>)
          ) : (
            <>
              <p>Laporan Gabungan ({merged.sources.length} Studi)</p>
              <p className="font-normal normal-case text-zinc-700">{meta.reportDate}</p>
            </>
          )}
        </div>
      </section>

      {/* Narrative: Latar Belakang & Pendahuluan */}
      {sections.narrative && (
        <section className="utest-academic-page bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none px-10 py-12 print:px-6 print:py-6 space-y-8 text-zinc-900">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-center tracking-wide">LATAR BELAKANG</h2>
            {(meta.backgroundText.trim() || merged.defaults.background)
              .split(/\n\s*\n/)
              .map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-justify indent-8">
                  {p.trim()}
                </p>
              ))}
          </div>
          <div className="space-y-3">
            <h2 className="text-base font-bold text-center tracking-wide">PENDAHULUAN</h2>
            {(meta.introductionText.trim() || merged.defaults.introduction)
              .split(/\n\s*\n/)
              .map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-justify indent-8">
                  {p.trim()}
                </p>
              ))}
          </div>
        </section>
      )}

      {/* Main Body: PEMBAHASAN */}
      <section className="utest-academic-page bg-white border border-zinc-200 print:border-none rounded-2xl print:rounded-none shadow-sm print:shadow-none px-10 py-12 print:px-6 print:py-6 space-y-8 text-zinc-900">
        <h2 className="text-base font-bold text-center tracking-wide">PEMBAHASAN</h2>

        {/* Legend Table */}
        <div className="space-y-2 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className={thCls}>Alias</th>
                <th className={thCls}>Judul Studi</th>
                <th className={thCls}>Tipe</th>
                <th className={thCls}>Responden</th>
                <th className={thCls}>Task</th>
                <th className={thCls}>Rata-rata SUS</th>
              </tr>
            </thead>
            <tbody>
              {merged.sources.map((s) => (
                <tr key={s.studyId}>
                  <td className={`${tdCls} text-center font-semibold`}>{s.alias}</td>
                  <td className={tdCls}>{s.title}</td>
                  <td className={`${tdCls} text-center`}>
                    {s.targetType === 'prototype' ? 'Prototipe' : 'Web'}
                  </td>
                  <td className={`${tdCls} text-center tabular-nums`}>{s.participantRangeLabel}</td>
                  <td className={`${tdCls} text-center tabular-nums`}>{s.taskCount}</td>
                  <td className={`${tdCls} text-center tabular-nums`}>
                    {s.avgSusScore !== null ? fmtDec(s.avgSusScore, 1) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs font-bold text-center">{legendCap}</p>
        </div>

        {/* A. Task Scenario */}
        {sections.scenarios && merged.scenariosMerged.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold">A. Task Scenario</h3>
            {opts.scenarios === 'merged' ? (
              <div className="space-y-2 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className={thCls}>No.</th>
                      <th className={thCls}>Judul Task</th>
                      <th className={thCls}>Deskripsi Detail Skenario</th>
                      <th className={thCls}>Tujuan Pengujian Utama</th>
                    </tr>
                  </thead>
                  <tbody>
                    {merged.scenariosMerged.map((sc, idx) => (
                      <tr key={`${sc.missionId}-${idx}`}>
                        <td className={`${tdCls} whitespace-nowrap font-medium`}>{sc.displayNo}</td>
                        <td className={tdCls}>
                          {sc.title}
                          {sc.note && <span className="block text-[11px] text-zinc-600">{sc.note}</span>}
                        </td>
                        <td className={tdCls}>
                          {sc.contextText?.trim() && (
                            <div className="text-zinc-700 mb-0.5">Konteks: {sc.contextText.trim()}</div>
                          )}
                          <div>{sc.instruction?.trim() || '-'}</div>
                        </td>
                        <td className={tdCls}>
                          {meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center">
                  {nextTbl(
                    opts.taskAlignment === 'parallel'
                      ? 'Task Scenario (Gabungan Paralel)'
                      : 'Task Scenario (Gabungan Berurutan)',
                  )}
                </p>
              </div>
            ) : (
              merged.perStudy.map((slice) => (
                <div key={slice.descriptor.studyId} className="space-y-2 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        <th className={thCls}>No.</th>
                        <th className={thCls}>Judul Task</th>
                        <th className={thCls}>Deskripsi Detail Skenario</th>
                        <th className={thCls}>Tujuan Pengujian Utama</th>
                      </tr>
                    </thead>
                    <tbody>
                      {slice.scenarios.map((sc) => (
                        <tr key={sc.missionId}>
                          <td className={`${tdCls} whitespace-nowrap`}>Task {sc.orderIndex}</td>
                          <td className={tdCls}>{sc.title}</td>
                          <td className={tdCls}>
                            {sc.contextText?.trim() && (
                              <div className="text-zinc-700 mb-0.5">
                                Konteks: {sc.contextText.trim()}
                              </div>
                            )}
                            <div>{sc.instruction?.trim() || '-'}</div>
                          </td>
                          <td className={tdCls}>
                            {meta.taskObjectives[sc.missionId]?.trim() || sc.objectiveText}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center">
                    {nextTbl(`Task Scenario - ${slice.descriptor.alias}`)}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* B. Usability Testing */}
        {(sections.quantitative || sections.qualitative || sections.issues) && (
          <div className="space-y-6">
            <h3 className="text-sm font-bold">B. Usability Testing</h3>

            {/* B.1 Kuantitatif */}
            {sections.quantitative && (
              <div className="space-y-4">
                <h4 className="text-xs font-bold pl-2">1. Data Kuantitatif</h4>
                {opts.quantitative === 'merged' ? (
                  <>
                    {merged.tasksMerged.map((tg) => (
                      <div key={tg.key} className="space-y-1.5 overflow-x-auto">
                        <table className="w-full border-collapse text-[11px]">
                          <thead>
                            <tr>
                              <th className={thCls}>Studi</th>
                              <th className={thCls}>Resp.</th>
                              <th className={thCls}>Waktu (s)</th>
                              <th className={thCls}>Klik</th>
                              <th className={thCls}>Salah</th>
                              <th className={thCls}>Nyasar</th>
                              <th className={thCls}>Rage/Dead</th>
                              <th className={thCls}>Petunjuk</th>
                              <th className={thCls}>Status</th>
                              <th className={thCls}>Success</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tg.quantitative.map((q) => (
                              <tr key={q.resultId}>
                                <td className={`${tdCls} text-center`}>{q.sourceStudyAlias}</td>
                                <td className={`${tdCls} font-medium tabular-nums`}>
                                  {q.participantCode}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {fmtDec(q.durationSec, 2)}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>{q.clickCount}</td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {q.wrongClickCount}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {q.offPathCount}
                                </td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {q.rageClickCount}/{q.deadClickCount}
                                </td>
                                <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {q.successRatePct}%
                                </td>
                              </tr>
                            ))}
                            {tg.quantitative.length > 0 && (
                              <tr className="bg-zinc-100 font-bold">
                                <td className={`${tdCls} text-center`}>All</td>
                                <td className={tdCls}>Rata/Tot</td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {fmtDec(tg.summary.avgDurationSec, 2)}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {fmtDec(tg.summary.avgClicks, 1)}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {tg.summary.wrongClickTotal}
                                </td>
                                <td className={`${tdCls} text-right tabular-nums`}>
                                  {tg.summary.offPathTotal}
                                </td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {tg.summary.rageClickTotal}/{tg.summary.deadClickTotal}
                                </td>
                                <td className={tdCls}>-</td>
                                <td className={tdCls}>-</td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {fmtDec(tg.summary.successRatePct, 1)}%
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                        <p className="text-xs font-bold text-center">
                          {nextTbl(`Data Kuantitatif ${tg.displayLabel}`)}
                        </p>
                      </div>
                    ))}
                  </>
                ) : (
                  merged.perStudy.map((slice) => (
                    <div key={slice.descriptor.studyId} className="space-y-3 pl-3">
                      <p className="text-xs font-bold italic">
                        {slice.descriptor.alias}: {slice.descriptor.title}
                      </p>
                      {slice.tasks.map((tg) => (
                        <div key={tg.key} className="space-y-1.5 overflow-x-auto">
                          <table className="w-full border-collapse text-[11px]">
                            <thead>
                              <tr>
                                <th className={thCls}>Responden</th>
                                <th className={thCls}>Waktu (s)</th>
                                <th className={thCls}>Klik</th>
                                <th className={thCls}>Salah</th>
                                <th className={thCls}>Nyasar</th>
                                <th className={thCls}>Rage/Dead</th>
                                <th className={thCls}>Petunjuk</th>
                                <th className={thCls}>Status</th>
                                <th className={thCls}>Success</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tg.quantitative.map((q) => (
                                <tr key={q.resultId}>
                                  <td className={`${tdCls} font-medium tabular-nums`}>
                                    {q.participantCode}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {fmtDec(q.durationSec, 2)}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {q.clickCount}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {q.wrongClickCount}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {q.offPathCount}
                                  </td>
                                  <td className={`${tdCls} text-center tabular-nums`}>
                                    {q.rageClickCount}/{q.deadClickCount}
                                  </td>
                                  <td className={tdCls}>
                                    {HINT_LABEL[q.hintSource] ?? q.hintSource}
                                  </td>
                                  <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                  <td className={`${tdCls} text-center tabular-nums`}>
                                    {q.successRatePct}%
                                  </td>
                                </tr>
                              ))}
                              {tg.quantitative.length > 0 && (
                                <tr className="bg-zinc-100 font-bold">
                                  <td className={tdCls}>Rata-rata / Total</td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {fmtDec(tg.summary.avgDurationSec, 2)}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {fmtDec(tg.summary.avgClicks, 1)}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {tg.summary.wrongClickTotal}
                                  </td>
                                  <td className={`${tdCls} text-right tabular-nums`}>
                                    {tg.summary.offPathTotal}
                                  </td>
                                  <td className={`${tdCls} text-center tabular-nums`}>
                                    {tg.summary.rageClickTotal}/{tg.summary.deadClickTotal}
                                  </td>
                                  <td className={tdCls}>-</td>
                                  <td className={tdCls}>-</td>
                                  <td className={`${tdCls} text-center tabular-nums`}>
                                    {fmtDec(tg.summary.successRatePct, 1)}%
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                          <p className="text-xs font-bold text-center">
                            {nextTbl(`Data Kuantitatif Task ${tg.orderIndex} - ${slice.descriptor.alias}`)}
                          </p>
                        </div>
                      ))}
                      <p className="text-[11px] font-semibold tabular-nums text-zinc-700">
                        Ringkasan {slice.descriptor.alias}: Learnability{' '}
                        {fmtDec(slice.metrics.learnabilityPct, 2)}% · Efficiency{' '}
                        {fmtDec(slice.metrics.efficiencyAvgSec, 2)} detik · Error Rate{' '}
                        {fmtDec(slice.metrics.errorRatePct, 2)}%
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* B.2 Kualitatif */}
            {sections.qualitative && (
              <div className="space-y-4">
                <h4 className="text-xs font-bold pl-2">2. Data Kualitatif</h4>
                {(opts.qualitative === 'merged'
                  ? [{ id: 'merged', label: '', tasks: merged.tasksMerged, showStudy: true }]
                  : merged.perStudy.map((s) => ({
                      id: s.descriptor.studyId,
                      label: `${s.descriptor.alias}: ${s.descriptor.title}`,
                      tasks: s.tasks,
                      showStudy: false,
                    }))
                ).map((bucket) => (
                  <div key={bucket.id} className="space-y-3">
                    {bucket.label && <p className="text-xs font-bold italic pl-3">{bucket.label}</p>}
                    {bucket.tasks.map((tg) => (
                      <div key={tg.key} className="space-y-1.5 overflow-x-auto">
                        <table className="w-full border-collapse text-[11px]">
                          <thead>
                            <tr>
                              {bucket.showStudy && <th className={thCls}>Studi</th>}
                              <th className={thCls}>Resp.</th>
                              <th className={thCls}>Status</th>
                              <th className={thCls}>Petunjuk</th>
                              <th className={thCls}>SEQ</th>
                              <th className={thCls}>Feedback Responden</th>
                              <th className={thCls}>Task Issue</th>
                              <th className={thCls}>Catatan Peneliti</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tg.qualitative.map((q) => (
                              <tr key={q.resultId}>
                                {bucket.showStudy && (
                                  <td className={`${tdCls} text-center`}>{q.sourceStudyAlias}</td>
                                )}
                                <td className={`${tdCls} font-medium tabular-nums`}>
                                  {q.participantCode}
                                </td>
                                <td className={tdCls}>{formatMissionStatusText(q.status)}</td>
                                <td className={tdCls}>{HINT_LABEL[q.hintSource] ?? q.hintSource}</td>
                                <td className={`${tdCls} text-center tabular-nums`}>
                                  {q.seqScore !== null ? `${q.seqScore}/7` : '-'}
                                </td>
                                <td className={tdCls}>{q.feedbackText || '-'}</td>
                                <td className={tdCls}>
                                  {[q.autoFlags.join('; '), q.usabilityIssue]
                                    .filter(Boolean)
                                    .join(' — ') || '-'}
                                </td>
                                <td className={tdCls}>{q.researcherNote || '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="text-xs font-bold text-center">
                          {nextTbl(
                            bucket.showStudy
                              ? `Data Kualitatif ${tg.displayLabel}`
                              : `Data Kualitatif Task ${tg.orderIndex} - ${tg.sourceStudyAlias ?? ''}`,
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {/* B.2.a Temuan Masalah */}
            {sections.issues && (
              <div className="space-y-3 pl-2">
                <h4 className="text-xs font-bold italic">a. Temuan Masalah</h4>
                {opts.issues === 'merged' ? (
                  <div className="space-y-1.5 overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          <th className={thCls}>No</th>
                          <th className={thCls}>Studi</th>
                          <th className={thCls}>Temuan Masalah</th>
                          <th className={thCls}>Severity</th>
                          <th className={thCls}>Task</th>
                          <th className={thCls}>Sumber Bukti</th>
                        </tr>
                      </thead>
                      <tbody>
                        {merged.issuesMerged.length > 0 ? (
                          merged.issuesMerged.map((iss, idx) => {
                            const m = getNielsenSeverityMeta(iss.severity);
                            return (
                              <tr key={iss.id}>
                                <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                                <td className={`${tdCls} text-center`}>{iss.sourceStudyAlias}</td>
                                <td className={tdCls}>{iss.title}</td>
                                <td className={`${tdCls} text-center`}>
                                  {m.code} ({m.shortLabel})
                                </td>
                                <td className={`${tdCls} text-center`}>
                                  {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                                </td>
                                <td className={tdCls}>
                                  {iss.evidence
                                    .map((e) => `${e.participantCode} (${formatOffset(e.offsetMs)})`)
                                    .join(', ') || '-'}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={6} className={`${tdCls} text-center text-zinc-500`}>
                              Belum ada isu terstruktur.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    <p className="text-xs font-bold text-center">
                      {nextTbl('Temuan Masalah (Gabungan)')}
                    </p>
                  </div>
                ) : (
                  merged.perStudy.map((slice) => (
                    <div key={slice.descriptor.studyId} className="space-y-1.5 overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr>
                            <th className={thCls}>No</th>
                            <th className={thCls}>Temuan Masalah</th>
                            <th className={thCls}>Severity</th>
                            <th className={thCls}>Task</th>
                            <th className={thCls}>Sumber Bukti</th>
                          </tr>
                        </thead>
                        <tbody>
                          {slice.issues.length > 0 ? (
                            slice.issues.map((iss, idx) => {
                              const m = getNielsenSeverityMeta(iss.severity);
                              return (
                                <tr key={iss.id}>
                                  <td className={`${tdCls} text-center tabular-nums`}>{idx + 1}</td>
                                  <td className={tdCls}>{iss.title}</td>
                                  <td className={`${tdCls} text-center`}>
                                    {m.code} ({m.shortLabel})
                                  </td>
                                  <td className={`${tdCls} text-center`}>
                                    {iss.missionOrderIndex ? `Task ${iss.missionOrderIndex}` : 'Umum'}
                                  </td>
                                  <td className={tdCls}>
                                    {iss.evidence
                                      .map(
                                        (e) => `${e.participantCode} (${formatOffset(e.offsetMs)})`,
                                      )
                                      .join(', ') || '-'}
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={5} className={`${tdCls} text-center text-zinc-500`}>
                                Belum ada isu terstruktur.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      <p className="text-xs font-bold text-center">
                        {nextTbl(`Temuan Masalah - ${slice.descriptor.alias}`)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* C. System Usability Scale (SUS) */}
        {sections.sus && (
          <div className="space-y-5">
            <h3 className="text-sm font-bold">C. System Usability Scale (SUS)</h3>
            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className={thCls}>No</th>
                      <th className={thCls}>Skala</th>
                      <th className={thCls}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SUS_LIKERT_SCALE.map((l) => (
                      <tr key={l.score}>
                        <td className={`${tdCls} text-center tabular-nums`}>{l.score}</td>
                        <td className={tdCls}>{l.label}</td>
                        <td className={`${tdCls} text-center tabular-nums`}>{l.score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center">{nextTbl('Skala Likert')}</p>
              </div>
            </div>

            {(opts.sus === 'merged'
              ? [{ key: 'merged', label: '', sus: merged.susMerged, showStudy: true, figLabel: 'Rating scale SUS scores (Gabungan)' }]
              : merged.perStudy.map((s) => ({
                  key: s.descriptor.studyId,
                  label: `${s.descriptor.alias}: ${s.descriptor.title}`,
                  sus: s.sus,
                  showStudy: false,
                  figLabel: `Rating scale SUS scores (${s.descriptor.alias}: ${s.descriptor.title})`,
                }))
            ).map((bucket) => (
              <div key={bucket.key} className="space-y-4">
                {bucket.label && <h4 className="text-xs font-bold pl-2">{bucket.label}</h4>}
                {/* Calc table */}
                <div className="space-y-1.5 overflow-x-auto">
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr>
                        {bucket.showStudy && <th className={thCls}>Studi</th>}
                        <th className={thCls}>Resp.</th>
                        {Array.from({ length: 10 }, (_, i) => (
                          <th key={i} className={thCls}>
                            C{i + 1}
                          </th>
                        ))}
                        <th className={thCls}>Jml</th>
                        <th className={thCls}>Skor</th>
                        <th className={thCls}>Gr.</th>
                        <th className={thCls}>Kategori</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bucket.sus.calculationTable.map((c) => (
                        <tr key={`${c.sourceStudyId}-${c.sessionId}`}>
                          {bucket.showStudy && (
                            <td className={`${tdCls} text-center`}>{c.sourceStudyAlias}</td>
                          )}
                          <td className={`${tdCls} font-medium tabular-nums`}>
                            {c.participantCode}
                          </td>
                          {c.convertedScores.map((v, idx) => (
                            <td key={idx} className={`${tdCls} text-center tabular-nums`}>
                              {v}
                            </td>
                          ))}
                          <td className={`${tdCls} text-center tabular-nums`}>{c.rawSum}</td>
                          <td className={`${tdCls} text-center font-semibold tabular-nums ${susTint(c.totalScore)}`}>
                            {fmtDec(c.totalScore, 1)}
                          </td>
                          <td className={`${tdCls} text-center font-semibold`}>{c.grade}</td>
                          <td className={tdCls}>{c.acceptability}</td>
                        </tr>
                      ))}
                      {bucket.sus.calculationTable.length > 0 && bucket.sus.avgSusScore !== null && (
                        <tr className="bg-zinc-100 font-bold">
                          {bucket.showStudy && <td className={`${tdCls} text-center`}>All</td>}
                          <td className={tdCls}>Rata-rata</td>
                          {Array.from({ length: 10 }, (_, i) => (
                            <td key={i} className={`${tdCls} text-center`}>
                              -
                            </td>
                          ))}
                          <td className={`${tdCls} text-center tabular-nums`}>
                            {fmtDec(bucket.sus.avgSusScore / 2.5, 1)}
                          </td>
                          <td className={`${tdCls} text-center tabular-nums`}>
                            {fmtDec(bucket.sus.avgSusScore, 1)}
                          </td>
                          <td className={`${tdCls} text-center`}>
                            {bucket.sus.interpretation?.grade ?? '-'}
                          </td>
                          <td className={tdCls}>
                            {bucket.sus.interpretation?.acceptability ?? '-'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center">
                    {nextTbl(
                      bucket.showStudy
                        ? 'Hasil Perhitungan SUS (Gabungan)'
                        : `Hasil Perhitungan SUS - ${bucket.label.split(':')[0]}`,
                    )}
                  </p>
                </div>

                {/* Ruler Figure */}
                <div className="space-y-2 py-2">
                  <div className="border border-zinc-300 rounded-lg p-3 bg-white">
                    <SusRatingRuler score={bucket.sus.avgSusScore} variant="monochrome" />
                  </div>
                  <p className="text-xs font-bold text-center">{nextFig(bucket.figLabel)}</p>
                </div>

                {/* Diagnostics */}
                {sections.susDiagnostics && bucket.sus.calculationTable.length > 0 && (
                  <div className="space-y-1.5 overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr>
                          <th className={thCls}>Kode</th>
                          <th className={thCls}>Polaritas</th>
                          <th className={thCls}>Pernyataan</th>
                          <th className={thCls}>Rata-rata / 4,0</th>
                          <th className={thCls}>Catatan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bucket.sus.diagnostics.map((d) => (
                          <tr key={d.code}>
                            <td className={`${tdCls} text-center font-medium`}>{d.code}</td>
                            <td className={`${tdCls} text-center`}>
                              {d.polarity === 'positive' ? 'Positif (+)' : 'Negatif (-)'}
                            </td>
                            <td className={tdCls}>{d.text}</td>
                            <td className={`${tdCls} text-center tabular-nums`}>
                              {fmtDec(d.avgConverted, 2)}
                            </td>
                            <td className={`${tdCls} text-center`}>
                              {d.isWeakest ? 'Prioritas' : '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className="text-xs font-bold text-center">
                      {nextTbl(
                        bucket.showStudy
                          ? 'Diagnostik per Butir SUS (Gabungan)'
                          : `Diagnostik per Butir SUS - ${bucket.label.split(':')[0]}`,
                      )}
                    </p>
                  </div>
                )}
              </div>
            ))}

            {/* Grade scale reference */}
            <div className="space-y-1.5 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className={thCls}>No</th>
                    <th className={thCls}>Grade</th>
                    <th className={thCls}>Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {SUS_GRADE_RANGES.map((g, i) => (
                    <tr key={g.grade}>
                      <td className={`${tdCls} text-center tabular-nums`}>{i + 1}</td>
                      <td className={`${tdCls} text-center font-semibold`}>{g.grade}</td>
                      <td className={`${tdCls} text-center`}>{g.rangeLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs font-bold text-center">
                {nextTbl('SUS Score Grade Scale (Bangor et al.)')}
              </p>
            </div>
          </div>
        )}

        {/* D. Profil Responden */}
        {sections.profiles && merged.totalParticipants > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold">D. Profil Responden</h3>
            {opts.profiles === 'merged' ? (
              <div className="space-y-1.5 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className={thCls}>Studi</th>
                      <th className={thCls}>Resp.</th>
                      <th className={thCls}>Nama</th>
                      <th className={thCls}>Perangkat</th>
                      {merged.unionProfileLabels.map((lbl) => (
                        <th key={lbl} className={thCls}>
                          {lbl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {merged.profilesMerged.map((p) => (
                      <tr key={`${p.sourceStudyId}-${p.sessionId}`}>
                        <td className={`${tdCls} text-center`}>{p.sourceStudyAlias}</td>
                        <td className={`${tdCls} font-medium tabular-nums`}>{p.participantCode}</td>
                        <td className={tdCls}>{p.participantName}</td>
                        <td className={`${tdCls} text-center`}>{p.viewportBucket}</td>
                        {merged.unionProfileLabels.map((lbl) => (
                          <td key={lbl} className={tdCls}>
                            {p.valuesByLabel[lbl] || '-'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs font-bold text-center">
                  {nextTbl('Profil Responden (Gabungan Union)')}
                </p>
              </div>
            ) : (
              merged.perStudy.map((slice) => (
                <div key={slice.descriptor.studyId} className="space-y-1.5 overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        <th className={thCls}>Resp.</th>
                        <th className={thCls}>Nama</th>
                        <th className={thCls}>Perangkat</th>
                        {slice.profileLabels.map((lbl) => (
                          <th key={lbl} className={thCls}>
                            {lbl}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {slice.profiles.map((p) => (
                        <tr key={p.sessionId}>
                          <td className={`${tdCls} font-medium tabular-nums`}>
                            {p.participantCode}
                          </td>
                          <td className={tdCls}>{p.participantName}</td>
                          <td className={`${tdCls} text-center`}>{p.viewportBucket}</td>
                          {slice.profileLabels.map((lbl) => (
                            <td key={lbl} className={tdCls}>
                              {p.valuesByLabel[lbl] || '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-xs font-bold text-center">
                    {nextTbl(`Profil Responden - ${slice.descriptor.alias}`)}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* E. Perbandingan Antar Studi / Hasil Perhitungan Metrik */}
        <div className="space-y-2 overflow-x-auto">
          {opts.metrics === 'separated' && merged.perStudy.length >= 2 ? (
            <>
              <h3 className="text-sm font-bold">E. Perbandingan Antar Studi</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className={thCls}>Studi</th>
                    <th className={thCls}>Resp.</th>
                    <th className={thCls}>Learnability</th>
                    <th className={thCls}>Efficiency</th>
                    <th className={thCls}>Error Rate</th>
                    <th className={thCls}>SUS</th>
                    <th className={thCls}>Grade</th>
                    <th className={thCls}>Kategori</th>
                  </tr>
                </thead>
                <tbody>
                  {merged.comparisonRows.map((r) => (
                    <tr key={r.alias} className={r.isCombined ? 'bg-zinc-100 font-bold' : ''}>
                      <td className={tdCls}>{r.isCombined ? 'Gabungan' : r.alias}</td>
                      <td className={`${tdCls} text-center tabular-nums`}>{r.participantCount}</td>
                      <td className={`${tdCls} text-center tabular-nums`}>
                        {fmtDec(r.learnabilityPct, 2)}%
                      </td>
                      <td className={`${tdCls} text-center tabular-nums`}>
                        {fmtDec(r.efficiencyAvgSec, 2)} dtk
                      </td>
                      <td className={`${tdCls} text-center tabular-nums`}>
                        {fmtDec(r.errorRatePct, 2)}%
                      </td>
                      <td className={`${tdCls} text-center tabular-nums`}>
                        {r.avgSusScore !== null ? fmtDec(r.avgSusScore, 1) : '-'}
                      </td>
                      <td className={`${tdCls} text-center`}>{r.susGrade}</td>
                      <td className={`${tdCls} text-center`}>{r.susAcceptability}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs font-bold text-center">
                {nextTbl('Hasil Perhitungan Metrik (Per Studi dan Gabungan)')}
              </p>
            </>
          ) : (
            <>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    <th className={thCls}>Metrik Usability</th>
                    <th className={thCls}>Hasil Data Gabungan (n = {merged.totalParticipants})</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={`${tdCls} text-center`}>Learnability</td>
                    <td className={`${tdCls} text-center tabular-nums`}>
                      {fmtDec(merged.combinedMetrics.learnabilityPct, 2)}%
                    </td>
                  </tr>
                  <tr>
                    <td className={`${tdCls} text-center`}>Efficiency</td>
                    <td className={`${tdCls} text-center tabular-nums`}>
                      {fmtDec(merged.combinedMetrics.efficiencyAvgSec, 2)} detik
                    </td>
                  </tr>
                  <tr>
                    <td className={`${tdCls} text-center`}>Error Rate</td>
                    <td className={`${tdCls} text-center tabular-nums`}>
                      {fmtDec(merged.combinedMetrics.errorRatePct, 2)}%
                    </td>
                  </tr>
                  <tr>
                    <td className={`${tdCls} text-center`}>Satisfaction (SUS)</td>
                    <td className={`${tdCls} text-center tabular-nums`}>
                      {merged.susMerged.avgSusScore !== null
                        ? `${fmtDec(merged.susMerged.avgSusScore, 1)} (Grade ${merged.susMerged.interpretation?.grade ?? '-'}, ${merged.susMerged.interpretation?.acceptability ?? '-'})`
                        : '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="text-xs font-bold text-center">
                {nextTbl('Hasil Perhitungan Metrik (Gabungan)')}
              </p>
            </>
          )}
        </div>

        {/* PENUTUP */}
        {sections.narrative && (
          <div className="space-y-3 pt-4">
            <h2 className="text-base font-bold text-center tracking-wide">PENUTUP</h2>
            {(meta.conclusionText.trim() || merged.defaults.conclusion)
              .split(/\n\s*\n/)
              .map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-justify indent-8">
                  {p.trim()}
                </p>
              ))}
          </div>
        )}

        {/* DAFTAR PUSTAKA (APA 7th) */}
        {apaRefs.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-zinc-300 break-inside-avoid">
            <h2 className="text-base font-bold text-center tracking-wide text-zinc-950">
              DAFTAR PUSTAKA
            </h2>
            <div className="space-y-2 text-xs leading-relaxed text-zinc-900">
              {apaRefs.map((ref) => (
                <p key={ref.id} className="pl-6 -indent-6">
                  {ref.citation}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Hidden reference counters (helps verify numbering consistency) */}
        <span className="sr-only">
          {SUS_QUESTIONS_ID.length} soal, {tblLabels.length} tabel, {figLabels.length} gambar
        </span>
      </section>
    </div>
  );
}
