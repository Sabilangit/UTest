import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { formatMissionStatusText } from '../../components/StatusBadge.js';
import type { SusAndProfileProps } from '../../components/SusReportTables.js';
import type { TaskTableData } from '../../components/TaskReportTables.js';

interface PrintReportData {
  study: {
    id: string;
    title: string;
    baseUrl: string;
  };
  narrativeSummary: string;
  profiles: SusAndProfileProps['profiles'];
  tasks: TaskTableData[];
  sus: SusAndProfileProps['sus'];
}

export function ReportPrintPage({ user: _user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();

  const { data, isLoading } = useQuery({
    queryKey: ['report-tables', studyId],
    queryFn: () => apiFetch<PrintReportData>(`/api/studies/${studyId}/reports/tables`),
    enabled: Boolean(studyId),
  });

  if (isLoading || !data) {
    return (
      <div className="min-h-dvh bg-white p-8 max-w-4xl mx-auto space-y-4">
        <div className="h-8 w-64 animate-pulse bg-zinc-200/70 rounded" />
        <div className="h-40 w-full animate-pulse bg-zinc-200/70 rounded" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-zinc-100 print:bg-white">
      {/* Non-print Toolbar */}
      <div className="print:hidden bg-white border-b border-zinc-200 px-4 py-3 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <Link
            to={`/studies/${studyId}/analytics`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak / Simpan PDF
          </button>
        </div>
      </div>

      {/* Printable Report Document */}
      <article
        id="main-content"
        className="max-w-4xl mx-auto bg-white my-6 print:my-0 p-8 print:p-0 space-y-8 border border-zinc-200 print:border-none"
      >
        <header className="border-b border-zinc-200 pb-4 space-y-3">
          <div>
            <div className="text-xs text-zinc-500 uppercase tracking-wider">
              Laporan Evaluasi Usability — UTest
            </div>
            <h1 className="text-2xl font-semibold text-zinc-900 mt-1">{data.study.title}</h1>
            <div className="text-xs font-mono text-zinc-500 mt-1">{data.study.baseUrl}</div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-1">
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Responden</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {data.profiles.length}
              </div>
            </div>
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Jumlah Task</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {data.tasks.length}
              </div>
            </div>
            <div className="border border-zinc-200 rounded-md px-3 py-2">
              <div className="text-[11px] text-zinc-500">Rata-rata SUS</div>
              <div className="text-base font-semibold text-zinc-900 tabular-nums">
                {data.sus.avgSusScore !== null ? data.sus.avgSusScore.toFixed(1) : '—'}
              </div>
            </div>
          </div>
        </header>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
            Ringkasan Narasi
          </h2>
          <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">
            {data.narrativeSummary}
          </p>
        </section>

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
                    <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Waktu (dtk)</th>
                    <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Klik</th>
                    <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Salah Klik</th>
                    <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Rage/Dead</th>
                    <th className="border border-zinc-200 px-2.5 py-1.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {t.quantitative.map((q) => (
                    <tr key={q.resultId}>
                      <td className="border border-zinc-200 px-2.5 py-1.5 font-medium">
                        {q.participantCode}
                      </td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">
                        {q.durationSec.toFixed(2)}
                      </td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">{q.clickCount}</td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">{q.wrongClickCount}</td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">
                        {q.rageClickCount} / {q.deadClickCount}
                      </td>
                      <td className="border border-zinc-200 px-2.5 py-1.5">
                        {formatMissionStatusText(q.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>

        <section className="space-y-2 break-inside-avoid">
          <h2 className="text-sm font-semibold text-zinc-900 uppercase tracking-wider">
            Skor System Usability Scale (SUS)
          </h2>
          <p className="text-sm text-zinc-800 tabular-nums">
            Rata-rata Skor SUS:{' '}
            <strong>{data.sus.avgSusScore !== null ? data.sus.avgSusScore.toFixed(1) : '—'}</strong>
            {data.sus.interpretation &&
              ` (${data.sus.interpretation.acceptability}, Grade ${data.sus.interpretation.grade} — ${data.sus.interpretation.adjective})`}
          </p>
        </section>
      </article>
    </div>
  );
}
