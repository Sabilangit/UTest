import { SUS_QUESTIONS_ID } from '../constants/index.js';
import type { SusBreakdown, SusInterpretation } from '../types/index.js';

export const SUS_LIKERT_SCALE = [
  { score: 1, label: 'Sangat tidak setuju' },
  { score: 2, label: 'Tidak setuju' },
  { score: 3, label: 'Netral' },
  { score: 4, label: 'Setuju' },
  { score: 5, label: 'Sangat setuju' },
] as const;

export const SUS_ACCEPTABILITY_RANGES = [
  { label: 'Not Acceptable', min: 0, max: 50, rangeLabel: 'Skor < 50' },
  { label: 'Marginal', min: 50, max: 70, rangeLabel: 'Skor 50 – 70' },
  { label: 'Acceptable', min: 70, max: 100, rangeLabel: 'Skor > 70' },
] as const;

export const SUS_GRADE_RANGES = [
  { grade: 'A' as const, min: 80.3, max: 100, rangeLabel: 'Skor >= 80,3' },
  { grade: 'B' as const, min: 68, max: 80.3, rangeLabel: 'Skor 68 – < 80,3' },
  { grade: 'C' as const, min: 51, max: 68, rangeLabel: 'Skor 51 – < 68' },
  { grade: 'D' as const, min: 25, max: 51, rangeLabel: 'Skor 25 – < 51' },
  { grade: 'F' as const, min: 0, max: 25, rangeLabel: 'Skor < 25' },
] as const;

export const SUS_ADJECTIVE_RANGES = [
  { label: 'Worst Imaginable', lines: ['WORST', 'IMAGINABLE'], min: 0, max: 25 },
  { label: 'Poor', lines: ['POOR'], min: 25, max: 39 },
  { label: 'OK', lines: ['OK'], min: 39, max: 52 },
  { label: 'Good', lines: ['GOOD'], min: 52, max: 73 },
  { label: 'Excellent', lines: ['EXCELLENT'], min: 73, max: 85 },
  { label: 'Best Imaginable', lines: ['BEST', 'IMAGINABLE'], min: 85, max: 100 },
] as const;

export interface SusItemDiagnostic {
  index: number;
  code: string;
  polarity: 'positive' | 'negative';
  text: string;
  avgConverted: number;
  scorePct: number;
  isWeakest: boolean;
}

/**
 * Computes per-item (Q1-Q10) average converted SUS contribution (0..4 scale)
 * and marks up to 2 lowest-scoring items below 3.0 as improvement priorities.
 */
export function computeSusItemDiagnostics(convertedRows: number[][]): SusItemDiagnostic[] {
  const count = convertedRows.length;
  const items = SUS_QUESTIONS_ID.map((q, idx) => {
    const avgConverted =
      count > 0
        ? Math.round(
            (convertedRows.reduce((sum, row) => sum + (row[idx] ?? 0), 0) / count) * 100,
          ) / 100
        : 0;
    return {
      index: q.index,
      code: q.code,
      polarity: q.polarity,
      text: q.text,
      avgConverted,
      scorePct: count > 0 ? Math.round((avgConverted / 4) * 100) : 0,
      isWeakest: false,
    };
  });

  if (count > 0) {
    const weakest = items
      .filter((item) => item.avgConverted < 3.0)
      .slice()
      .sort((a, b) => a.avgConverted - b.avgConverted || a.index - b.index)
      .slice(0, 2);
    const weakSet = new Set(weakest.map((w) => w.code));
    for (const item of items) {
      if (weakSet.has(item.code)) {
        item.isWeakest = true;
      }
    }
  }

  return items;
}

export function calculateSusBreakdown(answers: number[]): SusBreakdown {
  if (!Array.isArray(answers) || answers.length !== 10) {
    throw new Error('SUS answers must contain exactly 10 items.');
  }

  const convertedScores = answers.map((raw, idx) => {
    if (!Number.isInteger(raw) || raw < 1 || raw > 5) {
      throw new Error(`SUS answer at index ${idx} must be an integer between 1 and 5.`);
    }
    const isOddQuestion = (idx + 1) % 2 === 1;
    return isOddQuestion ? raw - 1 : 5 - raw;
  });

  const rawSum = convertedScores.reduce((acc, val) => acc + val, 0);
  const totalScore = Math.round(rawSum * 2.5 * 10) / 10;

  return {
    rawAnswers: [...answers],
    convertedScores,
    rawSum,
    totalScore,
  };
}

export function getSusInterpretation(score: number): SusInterpretation {
  let acceptability: SusInterpretation['acceptability'];
  if (score < 50) {
    acceptability = 'Not Acceptable';
  } else if (score <= 70) {
    acceptability = 'Marginal';
  } else {
    acceptability = 'Acceptable';
  }

  let grade: SusInterpretation['grade'];
  if (score >= 80.3) {
    grade = 'A';
  } else if (score >= 68) {
    grade = 'B';
  } else if (score >= 51) {
    grade = 'C';
  } else if (score >= 25) {
    grade = 'D';
  } else {
    grade = 'F';
  }

  let adjective: SusInterpretation['adjective'];
  if (score >= 85) {
    adjective = 'Best Imaginable';
  } else if (score >= 73) {
    adjective = 'Excellent';
  } else if (score >= 52) {
    adjective = 'Good';
  } else if (score >= 39) {
    adjective = 'OK';
  } else if (score >= 25) {
    adjective = 'Poor';
  } else {
    adjective = 'Worst Imaginable';
  }

  return {
    acceptability,
    grade,
    adjective,
  };
}
