import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildStudyDropoffFunnel } from './study-funnel.js';
import { buildOpenTextInsights } from './text-insights.js';
import { buildFrictionHighlightWindows } from './replay-highlights.js';
import { detectDuplicateRespondents, evaluateSessionQuality } from './quality.js';

describe('buildStudyDropoffFunnel', () => {
  it('computes retention, step drop-off, and identifies the biggest bottleneck stage', () => {
    const funnel = buildStudyDropoffFunnel({
      totalSessions: 10,
      completedSessions: 6,
      screeningEnabled: true,
      enableSus: true,
      hasCustomSurvey: false,
      missions: [
        { missionId: 'm1', orderIndex: 1, title: 'Cari Produk' },
        { missionId: 'm2', orderIndex: 2, title: 'Checkout' },
      ],
      attempts: [
        ...Array.from({ length: 10 }, (_, i) => ({
          sessionId: `s${i + 1}`,
          missionId: 'm1',
          status: i < 8 ? ('success' as const) : ('drop_off' as const),
        })),
        ...Array.from({ length: 7 }, (_, i) => ({
          sessionId: `s${i + 1}`,
          missionId: 'm2',
          status: i < 6 ? ('success' as const) : ('give_up' as const),
        })),
      ],
      surveyRespondedSessionCount: 6,
    });

    assert.equal(funnel.totalStarted, 10);
    assert.equal(funnel.totalCompleted, 6);
    assert.equal(funnel.overallRetentionPct, 60);
    assert.equal(funnel.stages.length, 5); // start, m1, m2, sus, completed
    assert.equal(funnel.stages[0].label, 'Mulai Sesi (Lolos Screening)');
    assert.equal(funnel.stages[1].count, 10);
    assert.equal(funnel.stages[2].count, 7);
    assert.equal(funnel.stages[2].droppedFromPrev, 3);
    assert.equal(funnel.biggestDropStageId, 'mission_m2');
    assert.equal(funnel.biggestDropCount, 3);
  });

  it('handles zero sessions cleanly without NaN', () => {
    const funnel = buildStudyDropoffFunnel({
      totalSessions: 0,
      completedSessions: 0,
      screeningEnabled: false,
      enableSus: false,
      hasCustomSurvey: false,
      missions: [{ missionId: 'm1', orderIndex: 1, title: 'Login' }],
      attempts: [],
      surveyRespondedSessionCount: 0,
    });

    assert.equal(funnel.overallRetentionPct, 0);
    assert.equal(funnel.biggestDropStageId, null);
    assert.equal(funnel.stages.every((s) => Number.isFinite(s.pctOfStart) && Number.isFinite(s.stepRetentionPct)), true);
  });
});

describe('buildOpenTextInsights', () => {
  it('extracts Indonesian & English keywords, negated UX phrases, and links back to sessions', () => {
    const insights = buildOpenTextInsights([
      {
        id: 'q1',
        source: 'task_feedback',
        sourceLabel: 'Task 1: Checkout',
        sessionId: 's1',
        participantCode: 'R1',
        text: 'Tombol checkout tidak jelas dan ukurannya terlalu kecil, sempat bingung nyari.',
      },
      {
        id: 'q2',
        source: 'survey_open',
        sourceLabel: 'Survei: Saran Perbaikan',
        sessionId: 's2',
        participantCode: 'R2',
        text: 'Alur checkout cukup cepat tapi tombol bayar tidak jelas warnanya.',
      },
      {
        id: 'q3',
        source: 'task_feedback',
        sourceLabel: 'Task 2: Filter',
        sessionId: 's3',
        participantCode: 'R3',
        text: 'Mudah dipahami dan sangat cepat, bagus!',
      },
    ]);

    assert.equal(insights.totalQuotes, 3);
    assert.equal(insights.frictionQuoteCount, 2);
    assert.equal(insights.positiveQuoteCount, 1);

    const tidakJelas = insights.keywords.find((k) => k.term === 'tidak jelas');
    assert.ok(tidakJelas, 'Expected negated phrase "tidak jelas" to be extracted');
    assert.equal(tidakJelas.count, 2);
    assert.equal(tidakJelas.sessionCount, 2);
    assert.equal(tidakJelas.sentiment, 'friction');
    assert.deepEqual(tidakJelas.quoteIds.sort(), ['q1', 'q2']);

    const tombol = insights.keywords.find((k) => k.term === 'tombol');
    assert.ok(tombol);
    assert.equal(tombol.count, 2);
  });

  it('ignores empty or dash-only quotes', () => {
    const insights = buildOpenTextInsights([
      { id: 'a', source: 'task_feedback', sourceLabel: 'Task 1', sessionId: 's1', participantCode: 'R1', text: '   ' },
      { id: 'b', source: 'task_feedback', sourceLabel: 'Task 1', sessionId: 's2', participantCode: 'R2', text: '-' },
    ]);
    assert.equal(insights.totalQuotes, 0);
    assert.equal(insights.keywords.length, 0);
  });
});

describe('buildFrictionHighlightWindows', () => {
  it('merges nearby friction markers into contiguous [-3s..+4s] windows and ignores non-friction markers', () => {
    const base = 1_000_000;
    const windows = buildFrictionHighlightWindows(
      [
        { type: 'task_start', label: 'Mulai Task 1', timestampMs: base + 1000 },
        { type: 'wrong_click', label: 'Salah Klik', timestampMs: base + 10_000 },
        { type: 'rage_click', label: 'Rage Click', timestampMs: base + 12_000 },
        { type: 'hint_opened', label: 'Petunjuk Task 1', timestampMs: base + 40_000 },
        { type: 'task_end', label: 'Selesai Task 1', timestampMs: base + 55_000 },
      ],
      base,
      60_000,
    );

    assert.equal(windows.length, 2);
    // Window 1 merged 10s (7s..14s) and 12s (9s..16s) -> 7s..16s, prioritized rage_click
    assert.equal(windows[0].startOffsetMs, 7000);
    assert.equal(windows[0].endOffsetMs, 16000);
    assert.equal(windows[0].primaryType, 'rage_click');
    assert.equal(windows[0].markerCount, 2);

    // Window 2 around 40s -> 37s..44s
    assert.equal(windows[1].startOffsetMs, 37000);
    assert.equal(windows[1].endOffsetMs, 44000);
    assert.equal(windows[1].primaryType, 'hint_opened');
  });

  it('clamps windows cleanly at 0 and totalDurationMs', () => {
    const base = 5000;
    const windows = buildFrictionHighlightWindows(
      [{ type: 'wrong_click', label: 'Salah Klik', timestampMs: base + 1000 }],
      base,
      3500,
    );
    assert.equal(windows.length, 1);
    assert.equal(windows[0].startOffsetMs, 0);
    assert.equal(windows[0].endOffsetMs, 3500);
  });
});

describe('detectDuplicateRespondents & idle_outlier quality guard', () => {
  it('flags case-insensitive duplicate names and ignores generic anonymous names', () => {
    const dupes = detectDuplicateRespondents([
      { id: 's1', participantCode: 'R1', participantName: 'Anonim' },
      { id: 's2', participantCode: 'R2', participantName: 'anonim' },
      { id: 's3', participantCode: 'R3', participantName: 'fal' },
      { id: 's4', participantCode: 'R4', participantName: 'FAL' },
      { id: 's5', participantCode: 'R5', participantName: 'Nabila' },
    ]);

    assert.equal(dupes.has('s1'), false);
    assert.equal(dupes.has('s2'), false);
    assert.deepEqual(dupes.get('s3'), ['R4']);
    assert.deepEqual(dupes.get('s4'), ['R3']);
    assert.equal(dupes.has('s5'), false);
  });

  it('flags duplicate_respondent and idle_outlier accurately in evaluateSessionQuality', () => {
    const res = evaluateSessionQuality({
      taskDurationsSec: [45, 50, 1072],
      taskStatuses: ['success', 'success', 'success'],
      studyMedianTaskDurationSec: 60,
      studySessionCount: 8,
      duplicateOfCodes: ['R6'],
    });
    assert.equal(res.isFlagged, true);
    const codes = res.flags.map((f) => f.code);
    assert.ok(codes.includes('duplicate_respondent'));
    assert.ok(codes.includes('idle_outlier'));
  });
});
