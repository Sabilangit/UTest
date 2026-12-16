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
  type: 'all' | 'profiles' | 'quantitative' | 'qualitative' | 'sus_raw' | 'sus_calc',
  missionId?: string,
): string {
  const lines: string[] = [];
  const profileFields = data.study.profileFields;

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

  if (type === 'profiles') addProfiles();
  else if (type === 'quantitative') addQuantitative();
  else if (type === 'qualitative') addQualitative();
  else if (type === 'sus_raw') addSusRaw();
  else if (type === 'sus_calc') addSusCalc();
  else {
    lines.push('=== PROFIL RESPONDEN ===');
    addProfiles();
    lines.push('');
    lines.push('=== KUANTITATIF TASK ===');
    addQuantitative();
    lines.push('');
    lines.push('=== KUALITATIF & TASK ISSUE ===');
    addQualitative();
    lines.push('');
    lines.push('=== SKOR MENTAH SUS ===');
    addSusRaw();
    lines.push('');
    lines.push('=== PERHITUNGAN SUS ===');
    addSusCalc();
  }

  return '\uFEFF' + lines.join('\r\n');
}
