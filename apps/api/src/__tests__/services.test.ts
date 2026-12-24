import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { UTEST_ATTRIBUTION, type ProfileFieldDef, type ScreeningRule, type SegmentQuota } from '@utest/shared';
import { buildCsvExport } from '../services/csv-exporter.js';
import { buildXlsxExport } from '../services/xlsx-exporter.js';
import { buildCombinedCsvExport, buildCombinedXlsxExport, type ReportBundle } from '../services/combined-report.js';
import {
  screenParticipant,
  summarizeSegmentCapacity,
  validateScreening,
  validateSegmentQuota,
} from '../services/recruitment.js';
import {
  coalesceAnalyticsCompute,
  getCachedScreenImage,
  invalidateScreenImagesByStudy,
  invalidateStudyAnalyticsCache,
  setCachedScreenImage,
  shouldRefreshSessionActivity,
} from '../services/cache.js';
import { buildSnippets } from '../services/snippets.js';
import { buildPoolConfig } from '../db/index.js';
import { matchesAnalyticsSegment } from '../services/report-tables.js';

describe('Recruitment Screening & Segment Quotas', () => {
  const fields: ProfileFieldDef[] = [
    {
      id: 'role',
      label: 'Peran',
      fieldType: 'select',
      options: ['Mahasiswa', 'Pekerja', 'Dosen'],
      required: true,
    },
  ];
  const rules: ScreeningRule[] = [
    { fieldId: 'role', acceptedValues: ['Mahasiswa', 'Pekerja'] },
  ];
  const quota: SegmentQuota = {
    fieldId: 'role',
    limits: { Mahasiswa: 5, Pekerja: 5 },
  };

  it('validates screening rules and evaluates participant eligibility accurately', () => {
    assert.equal(validateScreening(fields, rules), true);
    assert.equal(screenParticipant(fields, rules, { role: 'Mahasiswa' }), 'eligible');
    assert.equal(screenParticipant(fields, rules, { role: 'Dosen' }), 'ineligible');
    assert.equal(screenParticipant(fields, rules, { role: 'TidakAda' }), 'invalid');
  });

  it('validates segment quotas and computes remaining capacity cleanly', () => {
    assert.equal(validateSegmentQuota(fields, rules, quota, 10), true);
    assert.equal(validateSegmentQuota(fields, rules, quota, 8), false);

    const summary = summarizeSegmentCapacity(quota, [
      { quotaSegment: 'Mahasiswa', status: 'completed' },
      { quotaSegment: 'Mahasiswa', status: 'in_progress' },
      { quotaSegment: 'Pekerja', status: 'completed' },
    ]);
    const mhs = summary.find((s) => s.segment === 'Mahasiswa');
    const pkj = summary.find((s) => s.segment === 'Pekerja');
    assert.deepEqual(mhs, { segment: 'Mahasiswa', limit: 5, completed: 1, active: 1, remaining: 3 });
    assert.deepEqual(pkj, { segment: 'Pekerja', limit: 5, completed: 1, active: 0, remaining: 4 });
  });
});

describe('API Cache Coalescing & Invalidation', () => {
  it('coalesces concurrent analytics computes and invalidates per studyId', async () => {
    let calls = 0;
    const studyId = 'study-cache-test-1';
    const key = `${studyId}|all`;

    const [a, b] = await Promise.all([
      coalesceAnalyticsCompute(key, studyId, async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return { score: 84.5 };
      }),
      coalesceAnalyticsCompute(key, studyId, async () => {
        calls += 1;
        return { score: 99 };
      }),
    ]);

    assert.equal(calls, 1);
    assert.deepEqual(a, { score: 84.5 });
    assert.deepEqual(b, { score: 84.5 });

    // Cached hit
    const c = await coalesceAnalyticsCompute(key, studyId, async () => {
      calls += 1;
      return { score: 70 };
    });
    assert.equal(calls, 1);
    assert.deepEqual(c, { score: 84.5 });

    // Invalidate and recompute
    invalidateStudyAnalyticsCache(studyId);
    const d = await coalesceAnalyticsCompute(key, studyId, async () => {
      calls += 1;
      return { score: 88 };
    });
    assert.equal(calls, 2);
    assert.deepEqual(d, { score: 88 });
  });

  it('caches prototype screen images with deterministic ETag and invalidates by study', () => {
    const buf = Buffer.from('fake-png-bytes');
    const stored = setCachedScreenImage('scr-1', 'study-img-1', buf, 'image/png');
    assert.ok(stored.etag.startsWith('"') && stored.etag.endsWith('"'));

    const hit = getCachedScreenImage('scr-1');
    assert.ok(hit);
    assert.equal(hit.etag, stored.etag);

    invalidateScreenImagesByStudy('study-img-1');
    assert.equal(getCachedScreenImage('scr-1'), undefined);
  });

  it('throttles repetitive session lastActivityAt writes within window', () => {
    const id = `sess-throttle-${Date.now()}`;
    assert.equal(shouldRefreshSessionActivity(id), true);
    assert.equal(shouldRefreshSessionActivity(id), false);
  });
});

describe('Snippets, Pool Config & Segment Filtering', () => {
  it('generates valid HTML defer and Next.js Script tracker snippets', () => {
    const snippets = buildSnippets('abc-123');
    assert.match(snippets.html, /\/sdk\/tracker\.js/);
    assert.match(snippets.html, /data-study-id="abc-123"/);
    assert.match(snippets.html, /defer/);
    assert.match(snippets.nextjs, /strategy="afterInteractive"/);
  });

  it('enables SSL for remote DB URLs and keeps localhost without SSL', () => {
    const local = buildPoolConfig('postgresql://u:p@localhost:5432/utest');
    assert.equal(local.ssl, undefined);

    const remote = buildPoolConfig('postgresql://u:p@db.neon.tech:5432/utest?sslmode=require');
    assert.deepEqual(remote.ssl, { rejectUnauthorized: false });
  });

  it('filters analytics sessions accurately by viewport and participant profile', () => {
    const session = {
      viewportBucket: 'mobile' as const,
      participantProfile: { role: 'Mahasiswa' },
    };
    assert.equal(matchesAnalyticsSegment(session, undefined), true);
    assert.equal(matchesAnalyticsSegment(session, { viewport: 'mobile' }), true);
    assert.equal(matchesAnalyticsSegment(session, { viewport: 'desktop' }), false);
    assert.equal(
      matchesAnalyticsSegment(session, { profileFieldId: 'role', profileValue: 'Mahasiswa' }),
      true,
    );
    assert.equal(
      matchesAnalyticsSegment(session, { profileFieldId: 'role', profileValue: 'Dosen' }),
      false,
    );
  });
});

describe('Report Export Attribution (Excel & CSV)', () => {
  const sampleBundle = {
    study: {
      id: 'st-1',
      shortCode: 'demo',
      title: 'Studi Demo',
      description: '',
      baseUrl: 'https://demo.local',
      targetType: 'web',
      profileFields: [],
    },
    analytics: {
      totalSessions: 1,
      completedCount: 1,
      overallCompletionRate: 100,
      avgTaskDurationSec: 12,
      avgSusScore: 80,
      susInterpretation: { acceptability: 'Acceptable', grade: 'A', adjective: 'Excellent' },
    },
    tables: {
      narrativeSummary: 'Ringkasan otomatis.',
      taskScenarios: [],
      usabilityMetrics: {
        taskCount: 1,
        totalOpportunities: 1,
        totalSuccesses: 1,
        totalUnassistedSuccesses: 1,
        totalAssistedSuccesses: 0,
        learnabilityPct: 100,
        unassistedLearnabilityPct: 100,
        efficiencyAvgSec: 12,
        efficiencySumOfTaskAvgsSec: 12,
        attemptedTaskCount: 1,
        totalErrorAttempts: 0,
        errorRatePct: 0,
        totalFailures: 0,
        totalWrongClicks: 0,
        totalOffPath: 0,
        totalRageClicks: 0,
        totalDeadClicks: 0,
        perTask: [],
      },
      profiles: [
        {
          sessionId: 's1',
          participantCode: 'R1',
          participantName: 'Budi',
          viewportBucket: 'desktop',
          status: 'completed',
          profile: {},
        },
      ],
      tasks: [],
      sus: {
        avgSusScore: 80,
        interpretation: { acceptability: 'Acceptable', grade: 'A', adjective: 'Excellent' },
        rawTable: [{ sessionId: 's1', participantCode: 'R1', answers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2] }],
        calculationTable: [
          {
            sessionId: 's1',
            participantCode: 'R1',
            convertedScores: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
            rawSum: 30,
            totalScore: 75,
            grade: 'B',
            adjective: 'Excellent',
            acceptability: 'Acceptable',
          },
        ],
      },
      issues: [],
    },
  } as unknown as ReportBundle;

  it('includes UTest & Sabil Ahmad attribution in Excel workbooks and type=all CSV without polluting raw table CSVs', async () => {
    const csvAll = buildCsvExport(sampleBundle, 'all');
    assert.match(csvAll, /=== INFORMASI PLATFORM ===/);
    assert.ok(csvAll.includes(UTEST_ATTRIBUTION.shortLabel));

    const csvSusRaw = buildCsvExport(sampleBundle, 'sus_raw');
    assert.ok(!csvSusRaw.includes('Sabil Ahmad'));
    assert.ok(!csvSusRaw.includes('INFORMASI PLATFORM'));

    const combinedCsvAll = buildCombinedCsvExport([sampleBundle], 'all');
    assert.ok(combinedCsvAll.includes(UTEST_ATTRIBUTION.shortLabel));
    const combinedCsvCalc = buildCombinedCsvExport([sampleBundle], 'sus_calc');
    assert.ok(!combinedCsvCalc.includes('Sabil Ahmad'));

    const singleBuf = await buildXlsxExport(sampleBundle);
    const singleWb = new ExcelJS.Workbook();
    await singleWb.xlsx.load(singleBuf as unknown as ExcelJS.Buffer);
    assert.equal(singleWb.creator, UTEST_ATTRIBUTION.shortLabel);
    const summarySheet = singleWb.getWorksheet('Ringkasan & Narasi');
    assert.ok(summarySheet);
    assert.equal(summarySheet.getCell('A3').value, 'Platform Pengujian');
    assert.equal(summarySheet.getCell('B3').value, UTEST_ATTRIBUTION.shortLabel);

    const combinedBuf = await buildCombinedXlsxExport([sampleBundle]);
    const combinedWb = new ExcelJS.Workbook();
    await combinedWb.xlsx.load(combinedBuf as unknown as ExcelJS.Buffer);
    assert.equal(combinedWb.creator, UTEST_ATTRIBUTION.shortLabel);
    const combSummary = combinedWb.getWorksheet('Ringkasan Gabungan');
    assert.ok(combSummary);
    assert.equal(combSummary.getCell('A1').value, 'Platform Pengujian');
    assert.equal(combSummary.getCell('B1').value, UTEST_ATTRIBUTION.shortLabel);
  });
});
