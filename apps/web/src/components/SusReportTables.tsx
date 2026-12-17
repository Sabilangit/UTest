import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import type { ProfileFieldDef, SusInterpretation } from '@utest/shared';
import { copyTableToClipboard } from '../utils/copyTable.js';
import { useToast } from './ToastProvider.js';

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
}: SusAndProfileProps) {
  const { toast } = useToast();
  const [showRaw, setShowRaw] = useState(true);

  const avgRawPerQ = Array.from({ length: 10 }, (_, idx) => {
    if (sus.rawTable.length === 0) return 0;
    const sum = sus.rawTable.reduce((acc, r) => acc + (r.answers[idx] ?? 0), 0);
    return Math.round((sum / sus.rawTable.length) * 10) / 10;
  });

  return (
    <div className="space-y-4">
      {/* SUS Score Card */}
      <div className="bg-white border border-zinc-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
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

      {/* Raw SUS Table */}
      <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2">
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
                  <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2">
                    Responden
                  </th>
                  {Array.from({ length: 10 }, (_, i) => (
                    <th key={i} className="px-3 py-2 text-center">
                      Q{i + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {sus.rawTable.map((r) => (
                  <tr key={r.sessionId}>
                    <td className="sticky left-0 z-10 bg-white border-r border-zinc-200 px-3 py-2 font-semibold">
                      {r.participantCode}
                    </td>
                    {r.answers.map((ans, idx) => (
                      <td key={idx} className="px-3 py-2 text-center">
                        {ans}
                      </td>
                    ))}
                  </tr>
                ))}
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
                <th className="sticky left-0 z-10 bg-zinc-50 border-r border-zinc-200 px-3 py-2">
                  Responden
                </th>
                {Array.from({ length: 10 }, (_, i) => (
                  <th key={i} className="px-2.5 py-2 text-center">
                    C{i + 1}
                  </th>
                ))}
                <th className="px-3 py-2 text-center">Jumlah</th>
                <th className="px-3 py-2 text-center">Skor ×2.5</th>
                <th className="px-3 py-2">Kategori</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {sus.calculationTable.map((c) => (
                <tr key={c.sessionId}>
                  <td className="sticky left-0 z-10 bg-white border-r border-zinc-200 px-3 py-2 font-semibold">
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
                </tr>
              ))}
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
                <th className="px-3 py-2">Responden</th>
                <th className="px-3 py-2">Nama</th>
                <th className="px-3 py-2">Perangkat</th>
                {profileFields.map((f) => (
                  <th key={f.id} className="px-3 py-2">
                    {f.label}
                  </th>
                ))}
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {profiles.map((p) => (
                <tr key={p.sessionId}>
                  <td className="px-3 py-2 font-semibold tabular-nums">{p.participantCode}</td>
                  <td className="px-3 py-2">{p.participantName}</td>
                  <td className="px-3 py-2">{p.viewportBucket}</td>
                  {profileFields.map((f) => (
                    <td key={f.id} className="px-3 py-2">
                      {p.profile[f.id] ?? '—'}
                    </td>
                  ))}
                  <td className="px-3 py-2">{p.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
