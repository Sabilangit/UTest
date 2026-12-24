import React from 'react';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PrototypePanelTourCard,
  WelcomeButtonGuideCard,
  buildParticipantButtonGuideItems,
} from '../src/components/participant/ParticipantButtonGuide.js';

describe('ParticipantButtonGuide components & step builder', () => {
  it('builds web button guide items with auto-collapse explanation and optional controls', () => {
    const items = buildParticipantButtonGuideItems({
      targetType: 'web',
      demoAccountEnabled: true,
      hasAnyHint: true,
      hasManualMission: true,
      hasContextText: true,
    });

    assert.deepEqual(
      items.map((i) => i.id),
      ['layout', 'context', 'demo', 'hint', 'pin', 'done', 'skip'],
    );
    assert.match(items[0].description, /otomatis meringkas/i);
  });

  it('builds prototype button guide items omitting disabled optional controls', () => {
    const items = buildParticipantButtonGuideItems({
      targetType: 'prototype',
      demoAccountEnabled: false,
      hasAnyHint: false,
      hasManualMission: false,
      hasContextText: false,
    });

    assert.deepEqual(
      items.map((i) => i.id),
      ['reset', 'pin', 'skip'],
    );
    assert.equal(items[0].shortcut, 'R');
  });

  it('renders WelcomeButtonGuideCard in both desktop-pane and mobile-inline variants', () => {
    const desktopHtml = renderToStaticMarkup(
      <WelcomeButtonGuideCard
        variant="desktop-pane"
        studyTitle="Studi Toko Demo"
        missionCount={3}
        targetType="web"
        demoAccountEnabled
        hasAnyHint
        hasManualMission={false}
        hasContextText
      />,
    );
    assert.match(desktopHtml, /Panduan Tombol/);
    assert.match(desktopHtml, /Mengambang/);
    assert.match(desktopHtml, /Konteks Awal/);
    assert.match(desktopHtml, /Petunjuk/);
    assert.match(desktopHtml, /Tandai/);
    assert.match(desktopHtml, /Lewati/);
    assert.match(desktopHtml, /Langkah 1\//);

    const mobileHtml = renderToStaticMarkup(
      <WelcomeButtonGuideCard
        variant="mobile-inline"
        studyTitle="Studi Prototype"
        missionCount={2}
        targetType="prototype"
        demoAccountEnabled={false}
        hasAnyHint
        hasManualMission
        hasContextText
      />,
    );
    assert.match(mobileHtml, /Kenali Fungsi Tombol Tes/);
    assert.match(mobileHtml, /Ulang layar/);
    assert.match(mobileHtml, /Selesai/);
  });

  it('renders PrototypePanelTourCard with step counter and navigation buttons', () => {
    const items = buildParticipantButtonGuideItems({
      targetType: 'prototype',
      demoAccountEnabled: false,
      hasAnyHint: true,
      hasManualMission: false,
      hasContextText: true,
    });

    const html = renderToStaticMarkup(
      <PrototypePanelTourCard
        items={items}
        stepIndex={1}
        onStepChange={() => {}}
        onClose={() => {}}
      />,
    );
    assert.match(html, /Panduan 2\//);
    assert.match(html, /Konteks Awal Tugas/);
    assert.match(html, /Sebelumnya/);
    assert.match(html, /Lanjut/);
  });
});
