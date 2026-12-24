import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearParticipantResumeSession,
  hasParticipantCompletedStudy,
  markParticipantStudyCompleted,
  readParticipantResumeSession,
  saveParticipantResumeSession,
} from '../src/utils/participant-session.js';
import { UTEST_ATTRIBUTION, mergeReportBundles, type MergeableReportBundle } from '@utest/shared';
import {
  createDefaultAcademicMeta,
  fmtDec,
  type PrintReportData,
} from '../src/utils/academicReportMeta.js';
import {
  buildCombinedAcademicMarkdown,
  buildSingleAcademicMarkdown,
} from '../src/utils/academicExport.js';
import { generateStudyReportPdf } from '../src/utils/academicPdf.js';

class MemoryLocalStorage {
  private store = new Map<string, string>();
  getItem(k: string) {
    return this.store.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.store.set(k, v);
  }
  removeItem(k: string) {
    this.store.delete(k);
  }
  clear() {
    this.store.clear();
  }
}

describe('Participant Session Resume Storage', () => {
  const storage = new MemoryLocalStorage();

  beforeEach(() => {
    storage.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage =
      storage as unknown as Storage;
  });

  it('saves, reads, and clears participant resume tokens cleanly', () => {
    saveParticipantResumeSession('abc123', {
      sessionToken: 'tok-xyz',
      participantName: 'Budi',
    });

    const entry = readParticipantResumeSession('abc123');
    assert.ok(entry);
    assert.equal(entry.sessionToken, 'tok-xyz');
    assert.equal(entry.participantName, 'Budi');

    clearParticipantResumeSession('abc123');
    assert.equal(readParticipantResumeSession('abc123'), null);
  });

  it('purges expired (>24h) or corrupted resume entries safely', () => {
    storage.setItem(
      'utest_resume_v1_old',
      JSON.stringify({
        sessionToken: 'expired-tok',
        participantName: 'Ani',
        savedAtMs: Date.now() - 25 * 60 * 60 * 1000,
      }),
    );
    assert.equal(readParticipantResumeSession('old'), null);
    assert.equal(storage.getItem('utest_resume_v1_old'), null);

    storage.setItem('utest_resume_v1_broken', '{invalid-json');
    assert.equal(readParticipantResumeSession('broken'), null);
  });

  it('tracks per-study completion markers for 1-response-per-device lock', () => {
    assert.equal(hasParticipantCompletedStudy(''), false);
    assert.equal(hasParticipantCompletedStudy('study-a'), false);

    markParticipantStudyCompleted('study-a');
    assert.equal(hasParticipantCompletedStudy('study-a'), true);
    assert.equal(hasParticipantCompletedStudy('study-b'), false);
  });
});

describe('Academic Report Formatting Helpers', () => {
  it('formats Indonesian locale decimals cleanly and falls back to dash on null/NaN', () => {
    assert.equal(fmtDec(82.46, 1), '82,5');
    assert.equal(fmtDec(10, 2), '10,00');
    assert.equal(fmtDec(null), '—');
    assert.equal(fmtDec(Number.NaN), '—');
  });

  it('includes UTest/Sabil Ahmad in academic narrative & references only, and in executive/summary footers & PDF metadata', async () => {
    const sampleData: PrintReportData = {
      study: {
        id: 'st-1',
        title: 'Aplikasi Demo',
        baseUrl: 'https://demo.local',
        targetType: 'web',
        profileFields: [],
      },
      narrativeSummary: 'Ringkasan narasi uji.',
      profiles: [
        {
          sessionId: 's1',
          participantCode: 'R1',
          participantName: 'Ani',
          viewportBucket: 'desktop',
          status: 'completed',
          profile: {},
        },
      ],
      tasks: [],
      sus: {
        avgSusScore: 82.5,
        interpretation: { acceptability: 'Acceptable', grade: 'A', adjective: 'Best Imaginable' },
        rawTable: [{ sessionId: 's1', participantCode: 'R1', answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] }],
        calculationTable: [
          {
            sessionId: 's1',
            participantCode: 'R1',
            convertedScores: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
            rawSum: 40,
            totalScore: 100,
            grade: 'A',
            adjective: 'Best Imaginable',
            acceptability: 'Acceptable',
          },
        ],
      },
      issues: [],
    };
    const meta = createDefaultAcademicMeta('Aplikasi Demo');
    const sections = {
      narrative: true,
      scenarios: true,
      quantitative: true,
      qualitative: true,
      issues: true,
      sus: true,
      susDiagnostics: true,
      customSurvey: false,
      profiles: true,
    };

    const academicMd = buildSingleAcademicMarkdown({ format: 'academic', data: sampleData, meta, sections });
    assert.ok(academicMd.includes(UTEST_ATTRIBUTION.narrativeClause));
    assert.ok(academicMd.includes(UTEST_ATTRIBUTION.apaCitation));
    assert.ok(!academicMd.includes(UTEST_ATTRIBUTION.footerText));

    const executiveMd = buildSingleAcademicMarkdown({ format: 'executive', data: sampleData, meta, sections });
    assert.ok(executiveMd.includes(UTEST_ATTRIBUTION.footerText));

    const merged = mergeReportBundles([
      {
        study: sampleData.study,
        analytics: {
          totalSessions: 1,
          completedCount: 1,
          overallCompletionRate: 100,
          avgTaskDurationSec: 0,
          avgSusScore: 82.5,
          susInterpretation: sampleData.sus.interpretation,
        },
        tables: {
          profiles: sampleData.profiles,
          tasks: [],
          sus: sampleData.sus,
          issues: [],
        },
      } as MergeableReportBundle,
    ]);
    const combinedMd = buildCombinedAcademicMarkdown({ merged, meta, sections });
    assert.ok(combinedMd.includes('Sabil Ahmad'));
    assert.ok(combinedMd.includes('DAFTAR PUSTAKA'));
    assert.ok(combinedMd.includes(UTEST_ATTRIBUTION.apaCitation));
    assert.ok(!combinedMd.includes(UTEST_ATTRIBUTION.footerText));

    const academicPdfBlob = await generateStudyReportPdf({
      format: 'academic',
      data: sampleData,
      meta,
      sections,
    });
    const academicPdfText = new TextDecoder('latin1').decode(await academicPdfBlob.arrayBuffer());
    assert.ok(academicPdfText.includes('/Creator (UTest \\(dikembangkan oleh Sabil Ahmad\\))'));
    assert.ok(academicPdfText.includes('Sabil Ahmad'));
    assert.ok(!academicPdfText.includes(UTEST_ATTRIBUTION.pdfFooterText));

    const executivePdfBlob = await generateStudyReportPdf({
      format: 'executive',
      data: sampleData,
      meta,
      sections,
    });
    const executivePdfText = new TextDecoder('latin1').decode(await executivePdfBlob.arrayBuffer());
    assert.ok(executivePdfText.includes('/Creator (UTest \\(dikembangkan oleh Sabil Ahmad\\))'));
    assert.ok(executivePdfText.includes(UTEST_ATTRIBUTION.pdfFooterText));
  });
});
