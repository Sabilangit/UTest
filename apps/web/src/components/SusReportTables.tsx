import { useState } from 'react';
import { Copy, Download, Trash2 } from 'lucide-react';
import {
  computeSusItemDiagnostics,
  type ProfileFieldDef,
  type SurveyQuestionType,
  type SusInterpretation,
} from '@utest/shared';
import { copyTableToClipboard } from '../utils/copyTable.js';
import { SessionStatusBadge, ViewportBadge } from './StatusBadge.js';
import type { DeleteSessionRequest } from './TaskReportTables.js';
import { useToast } from './ToastProvider.js';

export interface CustomSurveySummary {
  questionId: string;
  orderIndex: number;
  questionType: SurveyQuestionType;
  prompt: string;
  options: string[];
  responseCount: number;
  avgScale: number | null;
  distribution: { label: string; count: number; pct: number }[];
  responses: { sessionId: string; participantCode: string; answerValue: string }[];
}

export interface SusAndProfileProps {
  studyId: string;
  profileFields: ProfileFieldDef[];
  profiles: {
    sessionId: string;
    participantCode: string;
    participantName: string;
    viewportBucket: string;
    status: string;
    profile: Record<string, string>;
  }[];
  sus: {
    rawTable: {
      sessionId: string;
      participantCode: string;
      answers: number[];
    }[];
    calculationTable: {
      sessionId: string;
      participantCode: string;
      convertedScores: number[];
      rawSum: number;
      totalScore: number;
      grade: string;
      adjective: string;
      acceptability: string;
    }[];
    avgSusScore: number | null;
    interpretation: SusInterpretation | null;
  };
  customSurvey?: CustomSurveySummary[];
  onRequestDeleteSession?: (target: DeleteSessionRequest) => void;
}

function susScoreTint(score: number): string {
  if (score >= 68) return 'bg-emerald-50 text-emerald-700';
  if (score >= 50) return 'bg-amber-50 text-amber-700';
  return 'bg-rose-50 text-rose-700';
}

export function SusReportTables({
  studyId,
  profileFields,
  profiles,
  sus,
  customSurvey = [],
  onRequestDeleteSession,
}: SusAndProfileProps) {
  const { toast } = useToast();
  const [showRaw, setShowRaw] = useState(true);
  const nameBySessionId = new Map(profiles.map((p) => [p.sessionId, p.participantName]));
  const susDiagnostics = computeSusItemDiagnostics(
    sus.calculationTable.map((c) => c.convertedScores),
  );

  const avgRawPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (sus.rawTable.length === 0) return 0;
    const sum = sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return Math.round((sum / sus.rawTable.length) * 10) / 10;
  });

  const clampedSus =
    sus.avgSusScore !== null ? Math.max(0, Math.min(100, sus.avgSusScore)) : null;

  return (
    <div className="space-y-4">
      {/* SUS Score Card + Benchmark Scale */}
      <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-zinc-500">Skor Akhir SUS</div>
            <div className="text-3xl font-semibold text-zinc-900 tabular-nums mt-0.5">
              {sus.avgSusScore !== null ? sus.avgSusScore.toFixed(1) : '—'}
            </div>
          </div>
          {sus.interpretation && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full border border-zinc-200 bg-zinc-50 font-medium text-zinc-800">
                Grade {sus.interpretation.grade}
              </span>
              <span className="px-2.5 py-1 rounded-full border border-zinc-200 bg-zinc-50 font-medium text-zinc-800">
                {sus.interpretation.adjective}
              </span>
              <span
                className={`px-2.5 py-1 rounded-full border font-medium ${
                  sus.interpretation.acceptability === 'Acceptable'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : sus.interpretation.acceptability === 'Marginal'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {sus.interpretation.acceptability}
              </span>
            </div>
          )}
        </div>

        {/* Benchmark Scale 0-100 */}
        <div className="space-y-1.5 pt-1">
          <div
            className="relative h-2.5 w-full rounded-full overflow-hidden flex border border-zinc-200/70"
            aria-label={
              clampedSus !== null
                ? `Posisi skor SUS ${clampedSus.toFixed(1)} dari skala 0 hingga 100`
                : 'Skala benchmark SUS 0 hingga 100'
            }
          >
            <div className="bg-rose-100" style={{ width: '50%' }} title="Not Acceptable (0–49)" />
            <div className="bg-amber-100" style={{ width: '18%' }} title="Marginal (50–67)" />
            <div className="bg-emerald-100" style={{ width: '32%' }} title="Acceptable (68–100)" />

            {/* Benchmark 68 tick */}
            <div
              className="absolute top-0 bottom-0 w-px bg-zinc-400"
              style={{ left: '68%' }}
              aria-hidden="true"
            />

            {/* Active score marker */}
            {clampedSus !== null && (
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-zinc-900 border-2 border-white shadow-sm"
                style={{ left: `${clampedSus}%` }}
                aria-hidden="true"
              />
            )}
          </div>
          <div className="relative flex justify-between text-[10.5px] text-zinc-500 tabular-nums">
            <span>0 · Not Acceptable</span>
            <span className="hidden sm:inline">50 · Marginal</span>
            <span>68 · Acceptable</span>
            <span>100</span>
          </div>
        </div>
      </div>

      {/* Per-Item SUS Diagnostics (Q1-Q10) */}
      {sus.calculationTable.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">
              Diagnostik per Butir SUS (Q1–Q10)
            </h3>
            <span className="text-[11px] text-zinc-500">
              Skala kontribusi terkonversi 0.0 – 4.0
            </span>
          </div>

          <div className="space-y-2.5">
            {susDiagnostics.map((item) => {
              const barCls =
                item.avgConverted >= 3.0
                  ? 'bg-emerald-600'
                  : item.avgConverted >= 2.0
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
              return (
                <div key={item.code} className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-zinc-700 shrink-0">
                        {item.code}
                      </span>
                      <span
                        title={
                          item.polarity === 'positive'
                            ? 'Pernyataan positif'
                            : 'Pernyataan negatif'
                        }
                        className="px-1 py-0.2 rounded text-[10px] font-mono border border-zinc-200 bg-zinc-50 text-zinc-500 shrink-0"
                      >
                        {item.polarity === 'positive' ? '+' : '−'}
                      </span>
                      <span className="text-zinc-700 truncate">{item.text}</span>
                      {item.isWeakest && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                          Prioritas Perbaikan
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-zinc-900 tabular-nums shrink-0">
                      {item.avgConverted.toFixed(1)} / 4.0
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden">
                    <div
                      className={`h-1.5 rounded-full ${barCls}`}
                      style={{ width: `${item.scorePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Raw SUS Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">Tabel Skor Mentah SUS (Q1–Q10)</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              {showRaw ? 'Sembunyikan Q1–Q10' : 'Lihat Q1–Q10'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await copyTableToClipboard(
                  ['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'],
                  sus.rawTable.map((r) => [r.participantCode, ...r.answers]),
                );
                toast('Tabel skor mentah SUS disalin');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              Salin Tabel
            </button>
            <a
              href={`/api/studies/${studyId}/export.csv?type=sus_raw`}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
        </div>

        {showRaw && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
                <tr>
                  <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2 font-medium">
                    Responden
                  </th>
                  {Array.from({ length: 10 }, (_, i) => (
                    <th key={i} className="px-3 py-2 text-center font-medium">
                      Q{i + 1}
                    </th>
                  ))}
                  {onRequestDeleteSession && (
                    <th className="px-3 py-2 font-medium text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {sus.rawTable.length === 0 ? (
                  <tr>
                    <td
                      colSpan={onRequestDeleteSession ? 12 : 11}
                      className="px-4 py-6 text-center text-zinc-500"
                    >
                      Belum ada jawaban SUS dari responden.
                    </td>
                  </tr>
                ) : (
                  sus.rawTable.map((r) => (
                    <tr key={r.sessionId} className="group hover:bg-zinc-50/70">
                      <td className="sticky left-0 z-10 bg-white group-hover:bg-zinc-50 border-r border-zinc-200 px-3 py-2 font-semibold transition-colors">
                        {r.participantCode}
                      </td>
                      {r.answers.map((ans, idx) => (
                        <td key={idx} className="px-3 py-2 text-center">
                          {ans}
                        </td>
                      ))}
                      {onRequestDeleteSession && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onRequestDeleteSession({
                                sessionId: r.sessionId,
                                participantCode: r.participantCode,
                                participantName: nameBySessionId.get(r.sessionId),
                              })
                            }
                            aria-label={`Hapus sesi ${r.participantCode}`}
                            title={`Hapus sesi ${r.participantCode}`}
                            className="inline-flex items-center justify-center p-1.5 rounded border border-transparent text-zinc-400 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
                {sus.rawTable.length > 0 && (
                  <tr className="bg-zinc-50 font-semibold border-t border-zinc-200">
                    <td className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2">
                      Rata-rata
                    </td>
                    {avgRawPerQ.map((avg, idx) => (
                      <td key={idx} className="px-3 py-2 text-center">
                        {avg}
                      </td>
                    ))}
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2 text-right text-zinc-400">—</td>
                    )}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SUS Calculation Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">Tabel Perhitungan SUS</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await copyTableToClipboard(
                  ['Responden', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'Jumlah', 'Skor SUS', 'Kategori'],
                  sus.calculationTable.map((c) => [
                    c.participantCode,
                    ...c.convertedScores,
                    c.rawSum,
                    c.totalScore,
                    c.acceptability,
                  ]),
                );
                toast('Tabel perhitungan SUS disalin');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              Salin Tabel
            </button>
            <a
              href={`/api/studies/${studyId}/export.csv?type=sus_calc`}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            >
              <Download className="w-3 h-3" />
              CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse tabular-nums">
            <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
              <tr>
                <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2 font-medium">
                  Responden
                </th>
                {Array.from({ length: 10 }, (_, i) => (
                  <th key={i} className="px-2.5 py-2 text-center font-medium">
                    C{i + 1}
                  </th>
                ))}
                <th className="px-3 py-2 text-center font-medium">Jumlah</th>
                <th className="px-3 py-2 text-center font-medium">Skor ×2.5</th>
                <th className="px-3 py-2 font-medium">Kategori</th>
                {onRequestDeleteSession && (
                  <th className="px-3 py-2 font-medium text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {sus.calculationTable.length === 0 ? (
                <tr>
                  <td
                    colSpan={onRequestDeleteSession ? 15 : 14}
                    className="px-4 py-6 text-center text-zinc-500"
                  >
                    Belum ada perhitungan SUS.
                  </td>
                </tr>
              ) : (
                sus.calculationTable.map((c) => (
                  <tr key={c.sessionId} className="group hover:bg-zinc-50/70">
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-zinc-50 border-r border-zinc-200 px-3 py-2 font-semibold transition-colors">
                      {c.participantCode}
                    </td>
                    {c.convertedScores.map((val, idx) => (
                      <td key={idx} className="px-2.5 py-2 text-center text-zinc-600">
                        {val}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center font-medium">{c.rawSum}</td>
                    <td className={`px-3 py-2 text-center font-semibold ${susScoreTint(c.totalScore)}`}>
                      {c.totalScore.toFixed(1)}
                    </td>
                    <td className="px-3 py-2">{c.acceptability}</td>
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteSession({
                              sessionId: c.sessionId,
                              participantCode: c.participantCode,
                              participantName: nameBySessionId.get(c.sessionId),
                            })
                          }
                          aria-label={`Hapus sesi ${c.participantCode}`}
                          title={`Hapus sesi ${c.participantCode}`}
                          className="inline-flex items-center justify-center p-1.5 rounded border border-transparent text-zinc-400 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
              {sus.calculationTable.length > 0 && sus.avgSusScore !== null && (
                <tr className="bg-zinc-50 font-semibold border-t border-zinc-200">
                  <td className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2">
                    Rata-rata
                  </td>
                  <td colSpan={10} className="px-3 py-2 text-zinc-500">
                    —
                  </td>
                  <td className="px-3 py-2 text-center">
                    {(sus.avgSusScore / 2.5).toFixed(1)}
                  </td>
                  <td className={`px-3 py-2 text-center ${susScoreTint(sus.avgSusScore)}`}>
                    {sus.avgSusScore.toFixed(1)}
                  </td>
                  <td className="px-3 py-2">{sus.interpretation?.acceptability ?? '—'}</td>
                  {onRequestDeleteSession && (
                    <td className="px-3 py-2 text-right text-zinc-400">—</td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Profile Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900">Tabel Profil Responden</h3>
          <a
            href={`/api/studies/${studyId}/export.csv?type=profiles`}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
          >
            <Download className="w-3 h-3" />
            CSV
          </a>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
              <tr>
                <th className="px-3 py-2 font-medium">Responden</th>
                <th className="px-3 py-2 font-medium">Nama</th>
                <th className="px-3 py-2 font-medium">Perangkat</th>
                {profileFields.map((f) => (
                  <th key={f.id} className="px-3 py-2 font-medium">
                    {f.label}
                  </th>
                ))}
                <th className="px-3 py-2 font-medium">Status</th>
                {onRequestDeleteSession && (
                  <th className="px-3 py-2 font-medium text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {profiles.length === 0 ? (
                <tr>
                  <td
                    colSpan={4 + profileFields.length + (onRequestDeleteSession ? 1 : 0)}
                    className="px-4 py-6 text-center text-zinc-500"
                  >
                    Belum ada profil responden tercatat.
                  </td>
                </tr>
              ) : (
                profiles.map((p) => (
                  <tr key={p.sessionId} className="hover:bg-zinc-50/70">
                    <td className="px-3 py-2 font-semibold tabular-nums">{p.participantCode}</td>
                    <td className="px-3 py-2">{p.participantName}</td>
                    <td className="px-3 py-2">
                      <ViewportBadge bucket={p.viewportBucket} />
                    </td>
                    {profileFields.map((f) => (
                      <td key={f.id} className="px-3 py-2">
                        {p.profile[f.id] ?? '—'}
                      </td>
                    ))}
                    <td className="px-3 py-2">
                      <SessionStatusBadge status={p.status} />
                    </td>
                    {onRequestDeleteSession && (
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteSession({
                              sessionId: p.sessionId,
                              participantCode: p.participantCode,
                              participantName: p.participantName,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Custom Post-Survey Results */}
      {customSurvey.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">
              Hasil Pertanyaan Tambahan ({customSurvey.length})
            </h3>
          </div>

          <div className="space-y-4 divide-y divide-zinc-100">
            {customSurvey.map((q, idx) => (
              <div key={q.questionId} className={idx > 0 ? 'pt-4 space-y-2.5' : 'space-y-2.5'}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-zinc-900">
                      {idx + 1}. {q.prompt}
                    </div>
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      {q.responseCount} jawaban
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {q.questionType === 'scale_5' && q.avgScale !== null && (
                      <span className="px-2 py-0.5 rounded-full border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-900 tabular-nums">
                        Rata-rata {q.avgScale.toFixed(1)} / 5
                      </span>
                    )}
                    {q.questionType === 'open_text' && q.responses.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            q.responses
                              .map((r) => `${r.participantCode}: ${r.answerValue}`)
                              .join('\n'),
                          );
                          toast('Jawaban esai disalin');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        Salin Semua
                      </button>
                    )}
                  </div>
                </div>

                {q.questionType === 'open_text' ? (
                  q.responses.length === 0 ? (
                    <div className="text-xs text-zinc-400">Belum ada jawaban teks.</div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.responses.map((r) => (
                        <div
                          key={r.sessionId}
                          className="border border-zinc-200 rounded-md px-3 py-2 bg-zinc-50/60 text-xs space-y-1"
                        >
                          <div className="text-[11px] font-semibold text-zinc-700 tabular-nums">
                            {r.participantCode}
                          </div>
                          <p className="text-zinc-800 leading-relaxed">{r.answerValue}</p>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="space-y-1.5">
                    {q.distribution.map((d) => (
                      <div key={d.label} className="flex items-center gap-3 text-xs tabular-nums">
                        <span className="w-32 truncate text-zinc-700 font-medium">
                          {q.questionType === 'scale_5' ? `Skor ${d.label}` : d.label}
                        </span>
                        <div className="flex-1 h-2 bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className="h-2 bg-zinc-900 rounded-full"
                            style={{ width: `${d.pct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right text-zinc-600">
                          {d.count} ({d.pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
