import { UTEST_ATTRIBUTION, getNielsenSeverityMeta } from '@utest/shared';
import { formatOffsetClock } from './issue-synthesis.js';
import type { getStudyAnalyticsAndTables } from './report-tables.js';

type ReportBundle = NonNullable<Awaited<ReturnType<typeof getStudyAnalyticsAndTables>>>;

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsvRow(cols: unknown[]): string {
  return cols.map(csvCell).join(',');
}

export function buildCsvExport(
  data: ReportBundle,
  type:
    | 'all'
    | 'profiles'
    | 'scenarios'
    | 'metrics'
    | 'quantitative'
    | 'qualitative'
    | 'sus_raw'
    | 'sus_calc'
    | 'issues',
  missionId?: string,
): string {
  const lines: string[] = [];
  const profileFields = data.study.profileFields;

  const addScenarios = () => {
    lines.push(
      toCsvRow([
        'No',
        'Task',
        'Konteks Awal',
        'Instruksi',
        'URL Mulai',
        'Tipe Sukses',
        'Target Sukses',
        'Tujuan Pengujian',
      ]),
    );
    for (const sc of data.tables.taskScenarios) {
      lines.push(
        toCsvRow([
          `Task ${sc.orderIndex}`,
          sc.title,
          sc.contextText,
          sc.instruction,
          sc.startUrl,
          sc.successType,
          sc.successValue,
          sc.objectiveText,
        ]),
      );
    }
  };

  const addMetrics = () => {
    const m = data.tables.usabilityMetrics;
    lines.push(toCsvRow(['Metrik Usability', 'Nilai', 'Keterangan']));
    lines.push(
      toCsvRow([
        'Learnability (%)',
        m.learnabilityPct,
        `${m.totalSuccesses} / ${m.totalOpportunities} percobaan berhasil`,
      ]),
    );
    lines.push(
      toCsvRow([
        'Efficiency (dtk)',
        m.efficiencyAvgSec,
        `Rata-rata durasi lintas ${m.attemptedTaskCount} task`,
      ]),
    );
    lines.push(
      toCsvRow([
        'Error Rate (%)',
        m.errorRatePct,
        `${m.totalErrorAttempts} / ${m.totalOpportunities} percobaan mengalami gagal atau error interaksi`,
      ]),
    );
    lines.push(
      toCsvRow([
        'Satisfaction (SUS)',
        data.analytics.avgSusScore ?? '',
        data.analytics.susInterpretation
          ? `${data.analytics.susInterpretation.acceptability} (Grade ${data.analytics.susInterpretation.grade} - ${data.analytics.susInterpretation.adjective})`
          : 'Belum tersedia',
      ]),
    );
  };

  const addProfiles = () => {
    lines.push(
      toCsvRow([
        'Responden',
        'Nama',
        'Perangkat',
        ...profileFields.map((f) => f.label),
        'Status',
      ]),
    );
    for (const p of data.tables.profiles) {
      lines.push(
        toCsvRow([
          p.participantCode,
          p.participantName,
          p.viewportBucket,
          ...profileFields.map((f) => p.profile[f.id] ?? ''),
          p.status,
        ]),
      );
    }
  };

  const targetTasks = missionId
    ? data.tables.tasks.filter((t) => t.missionId === missionId)
    : data.tables.tasks;

  const addQuantitative = () => {
    lines.push(
      toCsvRow([
        'Task',
        'Responden',
        'Waktu (dtk)',
        'Klik',
        'Salah Klik',
        'Nyasar',
        'Rage Click',
        'Dead Click',
        'Sumber Petunjuk',
        'Status',
        'Success Rate (%)',
      ]),
    );
    for (const t of targetTasks) {
      for (const q of t.quantitative) {
        lines.push(
          toCsvRow([
            `Task ${t.orderIndex} - ${t.title}`,
            q.participantCode,
            q.durationSec,
            q.clickCount,
            q.wrongClickCount,
            q.offPathCount,
            q.rageClickCount,
            q.deadClickCount,
            q.hintSource,
            q.status,
            q.successRatePct,
          ]),
        );
      }
    }
  };

  const addQualitative = () => {
    lines.push(
      toCsvRow([
        'Task',
        'Responden',
        'Status',
        'Sumber Petunjuk',
        'SEQ',
        'Tag Feedback',
        'Feedback Responden',
        'Auto Flags',
        'Task Issue',
        'Catatan Peneliti',
      ]),
    );
    for (const t of targetTasks) {
      for (const q of t.qualitative) {
        lines.push(
          toCsvRow([
            `Task ${t.orderIndex} - ${t.title}`,
            q.participantCode,
            q.status,
            q.hintSource,
            q.seqScore ?? '',
            (q.feedbackTags ?? []).join('; '),
            q.feedbackText,
            q.autoFlags.join('; '),
            q.usabilityIssue,
            q.researcherNote,
          ]),
        );
      }
    }
  };

  const addSusRaw = () => {
    lines.push(
      toCsvRow(['Responden', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10']),
    );
    for (const r of data.tables.sus.rawTable) {
      lines.push(toCsvRow([r.participantCode, ...r.answers]));
    }
  };

  const addSusCalc = () => {
    lines.push(
      toCsvRow([
        'Responden',
        'C1',
        'C2',
        'C3',
        'C4',
        'C5',
        'C6',
        'C7',
        'C8',
        'C9',
        'C10',
        'Jumlah',
        'Skor SUS',
        'Grade',
        'Kategori',
      ]),
    );
    for (const c of data.tables.sus.calculationTable) {
      lines.push(
        toCsvRow([
          c.participantCode,
          ...c.convertedScores,
          c.rawSum,
          c.totalScore,
          c.grade,
          c.acceptability,
        ]),
      );
    }
  };

  const addIssues = () => {
    lines.push(
      toCsvRow([
        'Severity',
        'Level',
        'Status',
        'Judul Isu',
        'Tag',
        'Task',
        'Akar Masalah / Deskripsi',
        'Rekomendasi',
        'Responden Terdampak',
        'Jumlah Bukti',
        'Bukti Timestamp Replay',
      ]),
    );
    for (const iss of data.tables.issues ?? []) {
      const meta = getNielsenSeverityMeta(iss.severity);
      const evidenceText = iss.evidence
        .map((ev) => `${ev.participantCode} (${formatOffsetClock(ev.offsetMs)}): ${ev.note}`)
        .join(' | ');
      const impacted =
        typeof iss.affectedRespondentCount === 'number' && typeof iss.totalRespondents === 'number' && iss.totalRespondents > 0
          ? `${iss.affectedRespondentCount}/${iss.totalRespondents} (${iss.affectedPct ?? 0}%)`
          : String(iss.affectedRespondentCount ?? 0);
      lines.push(
        toCsvRow([
          meta.code,
          meta.shortLabel,
          iss.status,
          iss.title,
          iss.tag,
          iss.missionOrderIndex ? `Task ${iss.missionOrderIndex} - ${iss.missionTitle}` : 'Umum',
          iss.description,
          iss.recommendation ?? '',
          impacted,
          iss.evidenceCount,
          evidenceText,
        ]),
      );
    }
  };

  if (type === 'profiles') addProfiles();
  else if (type === 'scenarios') addScenarios();
  else if (type === 'metrics') addMetrics();
  else if (type === 'quantitative') addQuantitative();
  else if (type === 'qualitative') addQualitative();
  else if (type === 'sus_raw') addSusRaw();
  else if (type === 'sus_calc') addSusCalc();
  else if (type === 'issues') addIssues();
  else {
    lines.push('=== SKENARIO TASK ===');
    addScenarios();
    lines.push('');
    lines.push('=== RINGKASAN METRIK USABILITY ===');
    addMetrics();
    lines.push('');
    lines.push('=== PROFIL RESPONDEN ===');
    addProfiles();
    lines.push('');
    lines.push('=== KUANTITATIF TASK ===');
    addQuantitative();
    lines.push('');
    lines.push('=== KUALITATIF & TASK ISSUE ===');
    addQualitative();
    lines.push('');
    lines.push('=== SINTESIS ISU UX ===');
    addIssues();
    lines.push('');
    lines.push('=== SKOR MENTAH SUS ===');
    addSusRaw();
    lines.push('');
    lines.push('=== PERHITUNGAN SUS ===');
    addSusCalc();
    lines.push('');
    lines.push('=== INFORMASI PLATFORM ===');
    lines.push(toCsvRow(['Platform Pengujian', UTEST_ATTRIBUTION.shortLabel]));
  }

  return '\uFEFF' + lines.join('\r\n');
}
