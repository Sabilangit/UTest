import type { SusBreakdown, SusInterpretation } from '../types/index.js';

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
