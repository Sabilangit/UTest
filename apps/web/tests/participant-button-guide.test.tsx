import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ts from 'typescript';
import {
  PrototypePanelTourCard,
  WelcomeButtonGuideCard,
  buildParticipantButtonGuideItems,
} from '../src/components/participant/ParticipantButtonGuide.js';
import { PrototypePlayerPage } from '../src/features/prototype/PrototypePlayerPage.js';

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

  it('keeps all React hooks in PrototypePlayerPage and web components before early returns (prevents React #310)', () => {
    const srcRoot = path.resolve(import.meta.dirname, '../src');
    const isHookName = (name: string) => /^use[A-Z]/.test(name);
    const violations: string[] = [];

    const walkFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
      }
      return out;
    };

    const hasTopLevelReturn = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return false;
      if (ts.isReturnStatement(node)) return true;
      let found = false;
      ts.forEachChild(node, (child) => {
        if (!found && hasTopLevelReturn(child)) found = true;
      });
      return found;
    };

    for (const file of walkFiles(srcRoot)) {
      const sourceText = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(
        file,
        sourceText,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );

      const checkFunctionBody = (fnName: string, body: ts.Block) => {
        let firstReturnLine: number | null = null;

        const visit = (node: ts.Node, inConditional: boolean) => {
          if (ts.isFunctionLike(node)) return;
          if (ts.isCallExpression(node)) {
            let hookName = '';
            if (ts.isIdentifier(node.expression)) {
              hookName = node.expression.text;
            } else if (
              ts.isPropertyAccessExpression(node.expression) &&
              node.expression.expression.getText(sf) === 'React'
            ) {
              hookName = node.expression.name.text;
            }
            if (isHookName(hookName)) {
              const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
              const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
              if (firstReturnLine !== null) {
                violations.push(
                  `${rel}:${line} (${fnName}) calls ${hookName}() after return at line ${firstReturnLine}`,
                );
              }
              if (inConditional) {
                violations.push(
                  `${rel}:${line} (${fnName}) calls ${hookName}() inside a conditional/loop`,
                );
              }
            }
          }
          const nextConditional =
            inConditional ||
            ts.isIfStatement(node) ||
            ts.isConditionalExpression(node) ||
            ts.isForStatement(node) ||
            ts.isForOfStatement(node) ||
            ts.isForInStatement(node) ||
            ts.isWhileStatement(node) ||
            ts.isSwitchStatement(node) ||
            ts.isTryStatement(node) ||
            (ts.isBinaryExpression(node) &&
              (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken));
          ts.forEachChild(node, (child) => visit(child, nextConditional));
        };

        for (const stmt of body.statements) {
          visit(stmt, false);
          if (firstReturnLine === null && hasTopLevelReturn(stmt)) {
            firstReturnLine = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
          }
        }
      };

      const walkAst = (node: ts.Node) => {
        if (ts.isFunctionLike(node) && node.body && ts.isBlock(node.body)) {
          let name = '(anonymous)';
          if (node.name && ts.isIdentifier(node.name)) name = node.name.text;
          else if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
            name = node.parent.name.text;
          }
          checkFunctionBody(name, node.body);
        }
        ts.forEachChild(node, walkAst);
      };

      walkAst(sf);
    }

    assert.deepEqual(violations, []);
  });

  it('renders PrototypePlayerPage cleanly in both loading and loaded states', () => {
    const emptyQc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const loadingHtml = renderToStaticMarkup(
      <QueryClientProvider client={emptyQc}>
        <MemoryRouter initialEntries={['/t/demo/prototype?sessionToken=tok-loading']}>
          <Routes>
            <Route path="/t/:shortCode/prototype" element={<PrototypePlayerPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    assert.match(loadingHtml, /animate-pulse/);

    const seededQc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    seededQc.setQueryData(['prototype-player-config', 'tok-loaded'], {
      isPreview: false,
      sessionToken: 'tok-loaded',
      status: 'in_progress',
      currentMissionIndex: 0,
      studyTitle: 'Studi Prototype Demo',
      prototypeConfig: {
        viewportPreset: 'mobile',
        bgColor: '#f8fafc',
      },
      enableClickTracking: true,
      enableSessionReplay: false,
      enableSus: false,
      demoAccount: { enabled: false, label: '', email: '', password: '', note: '' },
      missions: [
        {
          id: 'm1',
          orderIndex: 0,
          title: 'Buka Profil',
          contextText: 'Anda ingin memeriksa data akun.',
          instruction: 'Klik ikon profil di pojok kanan atas.',
          hintText: 'Cari ikon orang di bagian atas.',
          guardrailConfig: {},
          startUrl: 's1',
          successType: 'screen_reached',
          successValue: 's2',
          postSeqEnabled: true,
          postSeqPrompt: 'Seberapa mudah?',
          postTextEnabled: false,
          postTextPrompt: '',
        },
      ],
      screens: [
        {
          id: 's1',
          name: 'Home',
          imageUrl: '/screens/home.png',
          width: 390,
          height: 844,
          orderIndex: 0,
          scrollDirection: 'none',
        },
      ],
      hotspots: [],
      usedHint: false,
      hintSource: 'none',
      returnUrl: '/t/demo/thanks',
    });

    const loadedHtml = renderToStaticMarkup(
      <QueryClientProvider client={seededQc}>
        <MemoryRouter initialEntries={['/t/demo/prototype?sessionToken=tok-loaded']}>
          <Routes>
            <Route path="/t/:shortCode/prototype" element={<PrototypePlayerPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    assert.match(loadedHtml, /Buka Profil/);
    assert.match(loadedHtml, /Mulai Task/);
  });
});
