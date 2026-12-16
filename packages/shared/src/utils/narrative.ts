import type { NarrativeSummaryInput, NarrativeTaskStat } from '../types/index.js';
import { getSusInterpretation } from './sus.js';

function getTaskSuccessRate(task: NarrativeTaskStat): number {
  if (task.totalAttempts <= 0) return 0;
  return ((task.unassistedSuccessCount + task.assistedSuccessCount) / task.totalAttempts) * 100;
}

function getTaskFrictionScore(task: NarrativeTaskStat): number {
  return (
    task.giveUpCount * 4 +
    task.dropOffCount * 4 +
    task.wrongClickTotal * 2 +
    task.offPathTotal * 2 +
    task.rageClickTotal * 2 +
    task.deadClickTotal +
    task.hintUsedCount * 1.5
  );
}

export function generateNarrativeSummary(input: NarrativeSummaryInput): string {
  if (input.totalSessionCount === 0) {
    return `Studi "${input.studyTitle}" belum memiliki data responden. Bagikan tautan studi kepada responden untuk mulai mengumpulkan metrik usability dan skor SUS.`;
  }

  const completionPct = Math.round(input.overallCompletionRate * 10) / 10;
  let susPart = 'Skor SUS belum tersedia karena belum ada responden yang menyelesaikan kuesioner akhir.';

  if (input.avgSusScore !== null) {
    const roundedSus = Math.round(input.avgSusScore * 10) / 10;
    const interp = getSusInterpretation(roundedSus);
    susPart = `Rata-rata skor SUS tercatat sebesar ${roundedSus} (${interp.acceptability}, Grade ${interp.grade} — ${interp.adjective}).`;
  }

  const paragraph1 = `Dari ${input.totalSessionCount} responden (${input.completedSessionCount} selesai penuh) pada studi "${input.studyTitle}", tingkat penyelesaian keseluruhan mencapai ${completionPct}%. ${susPart}`;

  if (input.tasks.length === 0) {
    return paragraph1;
  }

  const attemptedTasks = input.tasks.filter((t) => t.totalAttempts > 0);
  if (attemptedTasks.length === 0) {
    return paragraph1;
  }

  const bestTask = [...attemptedTasks].sort((a, b) => {
    const rateDiff = getTaskSuccessRate(b) - getTaskSuccessRate(a);
    if (Math.abs(rateDiff) > 0.01) return rateDiff;
    return getTaskFrictionScore(a) - getTaskFrictionScore(b);
  })[0];

  const worstTask = [...attemptedTasks].sort((a, b) => {
    const frictionDiff = getTaskFrictionScore(b) - getTaskFrictionScore(a);
    if (Math.abs(frictionDiff) > 0.01) return frictionDiff;
    return getTaskSuccessRate(a) - getTaskSuccessRate(b);
  })[0];

  const bestRate = Math.round(getTaskSuccessRate(bestTask) * 10) / 10;
  const worstRate = Math.round(getTaskSuccessRate(worstTask) * 10) / 10;

  let paragraph2: string;
  if (bestTask.orderIndex === worstTask.orderIndex) {
    paragraph2 = `Task ${bestTask.orderIndex} ("${bestTask.title}") mencatat tingkat keberhasilan ${bestRate}% dengan rata-rata waktu ${bestTask.avgDurationSec} detik.`;
  } else {
    paragraph2 = `Performa terbaik terlihat pada Task ${bestTask.orderIndex} ("${bestTask.title}") dengan keberhasilan ${bestRate}% dan rata-rata waktu ${bestTask.avgDurationSec} detik. Sebaliknya, friksi tertinggi muncul pada Task ${worstTask.orderIndex} ("${worstTask.title}") dengan keberhasilan ${worstRate}% (${worstTask.wrongClickTotal} salah klik, ${worstTask.rageClickTotal} rage click, ${worstTask.deadClickTotal} dead click, ${worstTask.hintUsedCount} kali pakai petunjuk).`;
  }

  const priorities: string[] = [];
  if (worstTask.wrongClickTotal > 0) {
    priorities.push(`perjelas label atau hirarki tombol pada Task ${worstTask.orderIndex} untuk menekan ${worstTask.wrongClickTotal} salah klik`);
  }
  if (worstTask.rageClickTotal > 0 || worstTask.deadClickTotal >= 2) {
    priorities.push(
      `perbaiki elemen non-interaktif yang memicu ${worstTask.rageClickTotal} rage click dan ${worstTask.deadClickTotal} dead click`,
    );
  }
  if (worstTask.offPathTotal > 0) {
    priorities.push(`perbaiki alur navigasi agar responden tidak keluar jalur (${worstTask.offPathTotal}x nyasar)`);
  }
  if (worstTask.giveUpCount > 0 || worstTask.dropOffCount > 0) {
    priorities.push(
      `evaluasi titik henti pada Task ${worstTask.orderIndex} yang mencatat ${worstTask.giveUpCount} menyerah dan ${worstTask.dropOffCount} drop-off`,
    );
  }

  const paragraph3 =
    priorities.length > 0
      ? `Prioritas perbaikan awal: ${priorities.join('; ')}.`
      : `Seluruh task berjalan relatif lancar tanpa friksi klik atau hambatan navigasi yang signifikan.`;

  return `${paragraph1}\n\n${paragraph2}\n\n${paragraph3}`;
}
