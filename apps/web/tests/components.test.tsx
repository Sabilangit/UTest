import React from 'react';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  buildOpenTextInsights,
  buildStudyDropoffFunnel,
  getSusInterpretation,
} from '@utest/shared';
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
});
