import React from 'react';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  buildOpenTextInsights,
  buildStudyDropoffFunnel,
  computeSegmentCrossTabs,
  getSusInterpretation,
} from '@utest/shared';
import { AnalyticsKpiGrid } from '../src/components/analytics/AnalyticsKpiGrid.js';
import { CrossTabComparisonCard } from '../src/components/analytics/CrossTabComparisonCard.js';
import { SusRadialGauge } from '../src/components/analytics/SusRadialGauge.js';
import { StudyDropoffFunnelCard } from '../src/components/analytics/StudyDropoffFunnelCard.js';
import { OpenTextInsightsCard } from '../src/components/analytics/OpenTextInsightsCard.js';
import { WarmupSandboxCard } from '../src/components/participant/WarmupSandboxCard.js';
import { AuthShowcasePanel } from '../src/components/auth/AuthShowcasePanel.js';

describe('Web Analytics & Participant UI Components (SSR Smoke & Accessibility)', () => {
  it('renders SusRadialGauge with WCAG role="img", score, grade, and forceLight support', () => {
    const html = renderToStaticMarkup(
      <SusRadialGauge
        score={82.5}
        interpretation={getSusInterpretation(82.5)}
        size="md"
      />,
    );
    assert.match(html, /role="img"/);
    assert.match(html, /Skor SUS 82\.5 dari 100/);
    assert.match(html, /82\.5/);
    assert.match(html, /Grade A/);

    const lightHtml = renderToStaticMarkup(
      <SusRadialGauge
        score={82.5}
        interpretation={getSusInterpretation(82.5)}
        size="sm"
        forceLight
      />,
    );
    assert.equal(lightHtml.includes('dark:text-emerald-300'), false);

    const emptyHtml = renderToStaticMarkup(<SusRadialGauge score={null} />);
    assert.match(emptyHtml, /Belum ada data/);
  });

  it('renders StudyDropoffFunnelCard with retention stats and biggest bottleneck badge', () => {
    const funnel = buildStudyDropoffFunnel({
      totalSessions: 10,
      completedSessions: 6,
      screeningEnabled: false,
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
          status: 'success' as const,
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          sessionId: `s${i + 1}`,
          missionId: 'm2',
          status: 'success' as const,
        })),
      ],
      surveyRespondedSessionCount: 6,
    });

    const html = renderToStaticMarkup(<StudyDropoffFunnelCard funnel={funnel} />);
    assert.match(html, /End-to-End Drop-off Funnel Studi/);
    assert.match(html, /Retensi 60%/);
    assert.match(html, /Drop terbesar:/);
    assert.match(html, /Task 2/);
  });

  it('renders OpenTextInsightsCard with deterministic keywords and valid session replay links', () => {
    const insights = buildOpenTextInsights([
      {
        id: 'q1',
        source: 'task_feedback',
        sourceLabel: 'Task 1: Checkout',
        sessionId: 'sess-99',
        participantCode: 'R1',
        missionId: 'm1',
        seqScore: 3,
        text: 'Tombol checkout tidak jelas dan sempat bingung.',
      },
    ]);

    const qc = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <OpenTextInsightsCard studyId="study-1" insights={insights} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    assert.match(html, /Eksplorasi Kata Kunci/);
    assert.match(html, /tidak jelas/);
    assert.match(html, /1 indikasi friksi/);
    assert.match(html, /\/studies\/study-1\/sessions\/sess-99\?missionId=m1/);
    assert.equal(html.includes('/sessions/sess-99/replay'), false);
  });

  it('renders WarmupSandboxCard with Konteks Awal, Hint button, and practice CTA', () => {
    const html = renderToStaticMarkup(
      <WarmupSandboxCard
        studyTitle="Studi Checkout E-Commerce"
        targetType="web"
        missionCount={3}
        onContinue={() => {}}
      />,
    );
    assert.match(html, /Latihan 5 Detik/);
    assert.match(html, /Konteks Awal/);
    assert.match(html, /Coba Petunjuk/);
    assert.match(html, /Klik Tombol Latihan Ini/);
    assert.match(html, /Lewati Latihan/);
  });

  it('renders AuthShowcasePanel with live UTest miniature widgets', () => {
    const html = renderToStaticMarkup(<AuthShowcasePanel />);
    assert.match(html, /UTest Research Studio/);
    assert.match(html, /82\.5/);
    assert.match(html, /Alur Jalur Responden/);
  });

  it('renders AnalyticsKpiGrid with Quadrant, Response Trend, Sauro-Lewis CGS, and low-sample warning', () => {
    const html = renderToStaticMarkup(
      <AnalyticsKpiGrid
        studyTitle="Checkout V2"
        targetType="web"
        narrativeSummary="Ringkasan uji coba."
        totalSessions={3}
        completedCount={3}
        maxRespondents={10}
        overallCompletionRate={100}
        avgTaskDurationSec={22.4}
        avgSusScore={74.5}
        susInterpretation={getSusInterpretation(74.5)}
        funnel={[
          { orderIndex: 1, title: 'Cari Produk', totalAttempts: 3, unassistedSuccess: 3, assistedSuccess: 0, giveUp: 0, dropOff: 0 },
          { orderIndex: 2, title: 'Bayar', totalAttempts: 3, unassistedSuccess: 1, assistedSuccess: 1, giveUp: 1, dropOff: 0 },
        ]}
        quadrantTasks={[
          { orderIndex: 1, title: 'Cari Produk', successRatePct: 100, medianDurationSec: 12, avgDurationSec: 14, avgSeqScore: 6.2, errorCount: 0, totalAttempts: 3 },
          { orderIndex: 2, title: 'Bayar', successRatePct: 67, medianDurationSec: 34, avgDurationSec: 36, avgSeqScore: 4.0, errorCount: 2, totalAttempts: 3 },
        ]}
        responseTimeline={[
          { date: '2026-12-20', started: 2, completed: 2 },
          { date: '2026-12-21', started: 1, completed: 1 },
        ]}
        inviteSources={[
          { source: 'whatsapp', started: 2, completed: 2 },
          { source: 'direct', started: 1, completed: 1 },
        ]}
        onOpenSusTab={() => {}}
        onOpenTaskTab={() => {}}
      />,
    );
    assert.match(html, /Ukuran sampel masih kecil/);
    assert.match(html, /Kuadran Performa Task/);
    assert.match(html, /Tren Harian/);
    assert.match(html, /Sumber Undangan/);
    assert.match(html, /CGS/);
  });

  it('renders CrossTabComparisonCard with significance badge and task matrix toggle', () => {
    const groups = computeSegmentCrossTabs({
      sessions: [
        { id: 's1', viewportBucket: 'desktop', inviteSource: 'direct', status: 'completed', participantProfile: {}, susScore: 85 },
        { id: 's2', viewportBucket: 'desktop', inviteSource: 'direct', status: 'completed', participantProfile: {}, susScore: 80 },
        { id: 's3', viewportBucket: 'mobile', inviteSource: 'whatsapp', status: 'completed', participantProfile: {}, susScore: 55 },
        { id: 's4', viewportBucket: 'mobile', inviteSource: 'whatsapp', status: 'completed', participantProfile: {}, susScore: 50 },
      ],
      attempts: [
        { sessionId: 's1', missionId: 'm1', status: 'success', durationSec: 10, usedHint: false, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
        { sessionId: 's2', missionId: 'm1', status: 'success', durationSec: 12, usedHint: false, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
        { sessionId: 's3', missionId: 'm1', status: 'give_up', durationSec: 40, usedHint: false, wrongClickCount: 2, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
        { sessionId: 's4', missionId: 'm1', status: 'give_up', durationSec: 42, usedHint: false, wrongClickCount: 3, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
      ],
      profileFields: [],
      missions: [{ missionId: 'm1', orderIndex: 1, title: 'Checkout' }],
    });

    const html = renderToStaticMarkup(
      <CrossTabComparisonCard
        groups={groups}
        activeViewport="all"
        onSelectSegment={() => {}}
      />,
    );
    assert.match(html, /Perbandingan Segmen/);
    assert.match(html, /Per Task/);
    assert.match(html, /Sumber Undangan/);
  });
});
