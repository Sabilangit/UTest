import React from 'react';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { unzipSync, strFromU8 } from 'fflate';
import {
  computeSegmentCrossTabs,
  computeUsabilityMetrics,
  createCombinedOptionsFromPreset,
  mergeReportBundles,
  type MergeableReportBundle,
} from '@utest/shared';
import { AcademicReportPreview } from '../src/components/AcademicReportPreview.js';
import { BeforeAfterComparisonPreview } from '../src/components/BeforeAfterComparisonPreview.js';
import { CombinedAcademicReportPreview } from '../src/components/CombinedAcademicReportPreview.js';
import { ExecutiveReportPreview } from '../src/components/ExecutiveReportPreview.js';
import {
  buildBeforeAfterDocxBytes,
  buildBeforeAfterMarkdown,
  buildCombinedAcademicDocxBytes,
  buildCombinedAcademicMarkdown,
  buildSingleAcademicDocxBytes,
  buildSingleAcademicMarkdown,
} from '../src/utils/academicExport.js';
import {
  generateBeforeAfterPdf,
  generateCombinedAcademicReportPdf,
  generateStudyReportPdf,
  type AcademicPdfSections,
} from '../src/utils/academicPdf.js';
import {
  createDefaultAcademicMeta,
  type PrintAnalyticsData,
  type PrintReportData,
} from '../src/utils/academicReportMeta.js';

function validateDocxStrictOoxml(
  docxBytes: Uint8Array,
  opts?: { expectTitlePg?: boolean; expectKampusMargin?: boolean },
): string {
  const entries = unzipSync(docxBytes);
  assert.ok(entries['[Content_Types].xml'], 'Missing [Content_Types].xml');
  assert.ok(entries['_rels/.rels'], 'Missing _rels/.rels');
  assert.ok(entries['docProps/core.xml'], 'Missing docProps/core.xml');
  assert.ok(entries['docProps/app.xml'], 'Missing docProps/app.xml');
  assert.ok(entries['word/_rels/document.xml.rels'], 'Missing word/_rels/document.xml.rels');
  assert.ok(entries['word/styles.xml'], 'Missing word/styles.xml');
  assert.ok(entries['word/settings.xml'], 'Missing word/settings.xml');
  assert.ok(entries['word/footer1.xml'], 'Missing word/footer1.xml');
  assert.ok(entries['word/document.xml'], 'Missing word/document.xml');

  const docXml = strFromU8(entries['word/document.xml']);
  const stylesXml = strFromU8(entries['word/styles.xml']);
  const settingsXml = strFromU8(entries['word/settings.xml']);
  assert.ok(stylesXml.includes('<w:outlineLvl w:val="0"/>'), 'Heading1 should declare outlineLvl');
  assert.ok(stylesXml.includes('w:val="id-ID"'), 'Styles must declare Indonesian proofing language (id-ID)');
  assert.ok(
    settingsXml.includes('w:name="compatibilityMode"') && settingsXml.includes('w:val="15"'),
    'settings.xml must target modern Word compatibilityMode 15 (no Compatibility Mode banner)',
  );
  assert.ok(
    settingsXml.includes('<w:updateFields w:val="true"/>'),
    'settings.xml must enable updateFields for dynamic PAGEREF / TOC numbers',
  );

  // Verify zero illegal XML 1.0 control characters
  assert.equal(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(docXml), false, 'Illegal XML control chars found');

  if (opts?.expectTitlePg) {
    assert.ok(entries['word/footer2.xml'], 'Academic cover docx should include footer2.xml');
    assert.ok(
      docXml.includes('<w:pgNumType w:fmt="lowerRoman" w:start="1"/>'),
      'Academic cover docx must use Roman numerals (i, ii, iii) for front matter section',
    );
    assert.ok(
      docXml.includes('<w:pgNumType w:fmt="decimal" w:start="1"/>'),
      'Academic cover docx must restart Arabic numerals (1, 2, 3) for body section',
    );
    assert.ok(
      docXml.includes('<w:tab w:val="right" w:leader="dot"'),
      'Academic cover docx TOC/LOT/LOF must render right-aligned dot leaders',
    );
    assert.ok(
      docXml.includes('PAGEREF '),
      'Academic cover docx TOC/LOT/LOF must include dynamic PAGEREF fields',
    );
    // Verify every bookmark referenced by <w:hyperlink w:anchor="..."> exists as a <w:bookmarkStart>
    const definedBookmarks = new Set(
      [...docXml.matchAll(/<w:bookmarkStart\s+w:id="\d+"\s+w:name="([^"]+)"\/>/g)].map((m) => m[1]),
    );
    const bookmarkIds = [...docXml.matchAll(/<w:bookmarkStart\s+w:id="(\d+)"/g)].map((m) => m[1]);
    assert.equal(
      new Set(bookmarkIds).size,
      bookmarkIds.length,
      'Duplicate bookmark IDs detected in document.xml',
    );
    const anchors = [...docXml.matchAll(/<w:hyperlink\s+w:anchor="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(anchors.length > 0, 'Expected TOC/LOT/LOF internal hyperlinks');
    for (const anchor of anchors) {
      assert.ok(definedBookmarks.has(anchor), `Broken TOC hyperlink anchor: ${anchor}`);
    }
  }
  if (opts?.expectKampusMargin) {
    assert.ok(
      docXml.includes('w:top="2268" w:right="1701" w:bottom="1701" w:left="2268"'),
      'Kampus 4-4-3-3 cm marginPreset should be applied to pgMar',
    );
  }

  // Validate EVERY <w:tbl> has <w:tblLayout w:type="fixed"/>, <w:tblGrid>, and matching cell counts per row
  const tables = docXml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  assert.ok(tables.length > 0, 'Expected at least one table in document.xml');
  for (const tbl of tables) {
    assert.ok(tbl.includes('<w:tblLayout w:type="fixed"/>'), 'Table missing fixed layout');
    const gridMatch = tbl.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/);
    assert.ok(gridMatch, 'Table missing mandatory <w:tblGrid>');
    const gridCols = gridMatch[1].match(/<w:gridCol\b/g)?.length ?? 0;
    assert.ok(gridCols >= 1, 'Table grid must have >= 1 column');

    const rows = tbl.match(/<w:tr>[\s\S]*?<\/w:tr>/g) ?? [];
    assert.ok(rows.length >= 1, 'Table must have >= 1 row');
    for (const row of rows) {
      const cells = row.match(/<w:tc>/g)?.length ?? 0;
      assert.equal(cells, gridCols, `Table row cell count (${cells}) must match tblGrid (${gridCols})`);
      if (row.includes('<w:tblHeader/>')) {
        assert.ok(
          row.includes('<w:keepNext/>'),
          'Table header row must set <w:keepNext/> to prevent orphaned headers at page bottom',
        );
      }
    }
  }

  // Validate drawing IDs are globally unique when images exist
  const drawingIds = [...docXml.matchAll(/<(?:wp:docPr|pic:cNvPr)\s+id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(
    new Set(drawingIds).size,
    drawingIds.length,
    `Duplicate OOXML drawing IDs detected: ${drawingIds.join(', ')}`,
  );

  return docXml;
}

function makeRichStudyFixtures(): {
  data: PrintReportData;
  analytics: PrintAnalyticsData['analytics'];
  sections: AcademicPdfSections & { funnel: boolean; crossTabs: boolean };
} {
  const crossTabs = computeSegmentCrossTabs({
    sessions: [
      { id: 's1', viewportBucket: 'desktop', inviteSource: 'direct', status: 'completed', participantProfile: { role: 'Mahasiswa' }, susScore: 85 },
      { id: 's2', viewportBucket: 'mobile', inviteSource: 'whatsapp', status: 'completed', participantProfile: { role: 'Umum' }, susScore: 62.5 },
    ],
    attempts: [
      { sessionId: 's1', missionId: 'm1', status: 'success', durationSec: 12.4, usedHint: false, wrongClickCount: 0, offPathCount: 0, rageClickCount: 0, deadClickCount: 0 },
      { sessionId: 's2', missionId: 'm1', status: 'success', durationSec: 28.6, usedHint: true, wrongClickCount: 2, offPathCount: 1, rageClickCount: 1, deadClickCount: 0 },
    ],
    profileFields: [{ id: 'role', label: 'Peran', type: 'text', required: false }],
    missions: [{ missionId: 'm1', orderIndex: 1, title: 'Checkout Produk' }],
  });

  const data: PrintReportData = {
    study: {
      id: 'st-1',
      title: 'Toko Kampus V1',
      description: 'Pengujian alur belanja dan pembayaran.',
      baseUrl: 'https://toko.kampus.test',
      targetType: 'web',
      profileFields: [{ id: 'role', label: 'Peran', type: 'text', required: false }],
    },
    narrativeSummary: 'Mayoritas responden menyelesaikan tugas dengan cepat, namun tombol bayar kurang menonjol.',
    profiles: [
      { sessionId: 's1', participantCode: 'R1', participantName: 'Ani', viewportBucket: 'desktop', status: 'completed', profile: { role: 'Mahasiswa' } },
      { sessionId: 's2', participantCode: 'R2', participantName: 'Budi', viewportBucket: 'mobile', status: 'completed', profile: { role: 'Umum' } },
    ],
    taskScenarios: [
      {
        missionId: 'm1',
        orderIndex: 1,
        title: 'Checkout Produk',
        contextText: 'Anda ingin membeli buku referensi mata kuliah.',
        instruction: 'Tambahkan buku ke keranjang lalu selesaikan pembayaran.',
        hintText: 'Klik ikon keranjang di pojok kanan atas.',
        startUrl: '/catalog',
        successType: 'url_contains',
        successValue: '/checkout/success',
        checkpointCount: 2,
        objectiveText: 'Menguji kemudahan menemukan tombol checkout dan menyelesaikan pesanan.',
      },
    ],
    tasks: [
      {
        missionId: 'm1',
        orderIndex: 1,
        title: 'Checkout Produk',
        issueSummary: {
          unassistedSuccessCount: 1,
          manualHintCount: 1,
          autoHintCount: 0,
          wrongOrOffPathCount: 1,
          rageOrDeadCount: 1,
          failedCount: 0,
          issueFlaggedCount: 1,
        },
        maxDurationSec: 28.6,
        quantitative: [
          {
            resultId: 'r1',
            sessionId: 's1',
            participantCode: 'R1',
            status: 'success',
            durationSec: 12.4,
            clickCount: 4,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none',
            successRatePct: 100,
          },
          {
            resultId: 'r2',
            sessionId: 's2',
            participantCode: 'R2',
            status: 'success',
            durationSec: 28.6,
            clickCount: 9,
            wrongClickCount: 2,
            offPathCount: 1,
            rageClickCount: 1,
            deadClickCount: 0,
            usedHint: true,
            hintSource: 'manual',
            successRatePct: 100,
          },
        ],
        summary: {
          avgDurationSec: 20.5,
          avgClicks: 6.5,
          wrongClickTotal: 2,
          offPathTotal: 1,
          rageClickTotal: 1,
          deadClickTotal: 0,
          successRatePct: 100,
        },
        qualitative: [
          {
            resultId: 'r1',
            sessionId: 's1',
            participantCode: 'R1',
            status: 'success',
            usedHint: false,
            hintSource: 'none',
            seqScore: 6,
            feedbackTags: ['Alur Jelas'],
            feedbackText: 'Sangat cepat dan mudah dipahami.',
            autoFlags: [],
            usabilityIssue: '',
            researcherNote: 'Tidak ada hambatan berarti.',
          },
          {
            resultId: 'r2',
            sessionId: 's2',
            participantCode: 'R2',
            status: 'success',
            usedHint: true,
            hintSource: 'manual',
            seqScore: 4,
            feedbackTags: ['Label Kurang Jelas', 'Kontras'],
            feedbackText: 'Tombol bayar agak tersembunyi di bawah.\u0007\u0000',
            autoFlags: ['2 salah klik', '1 rage click'],
            usabilityIssue: 'CTA pembayaran tidak terlihat tanpa scroll',
            researcherNote: 'Responden sempat klik banner promo.',
          },
        ],
      },
    ],
    sus: {
      avgSusScore: 73.8,
      interpretation: { acceptability: 'Acceptable', grade: 'B', adjective: 'Good' },
      rawTable: [
        { sessionId: 's1', participantCode: 'R1', answers: [5, 1, 4, 2, 5, 1, 4, 2, 5, 1] },
        { sessionId: 's2', participantCode: 'R2', answers: [4, 2, 3, 3, 4, 2, 3, 3, 4, 2] },
      ],
      calculationTable: [
        {
          sessionId: 's1',
          participantCode: 'R1',
          convertedScores: [4, 4, 3, 3, 4, 4, 3, 3, 4, 4],
          rawSum: 36,
          totalScore: 90,
          grade: 'A',
          adjective: 'Best Imaginable',
          acceptability: 'Acceptable',
        },
        {
          sessionId: 's2',
          participantCode: 'R2',
          convertedScores: [3, 3, 2, 2, 3, 3, 2, 2, 3, 3],
          rawSum: 26,
          totalScore: 65,
          grade: 'C',
          adjective: 'OK',
          acceptability: 'Marginal',
        },
      ],
    },
    customSurvey: [
      {
        questionId: 'cs-1',
        prompt: 'Fitur apa yang paling membantu?',
        questionType: 'open_text',
        totalResponses: 1,
        avgScale: null,
        distribution: [],
        responses: [{ sessionId: 's1', participantCode: 'R1', answerValue: 'Ringkasan ongkir otomatis' }],
      },
    ],
    issues: [
      {
        id: 'iss-1',
        studyId: 'st-1',
        missionId: 'm1',
        missionOrderIndex: 1,
        missionTitle: 'Checkout Produk',
        title: 'Tombol Bayar Tersembunyi di Mobile',
        description: 'Pada layar mobile tombol bayar berada di bawah lipatan sehingga responden perlu scroll jauh.',
        severity: 3,
        status: 'open',
        tag: 'CTA',
        evidenceCount: 1,
        evidence: [
          {
            noteId: 'n1',
            sessionId: 's2',
            participantCode: 'R2',
            offsetMs: 14000,
            note: 'Sempat salah klik banner sebelum scroll',
            tag: 'CTA',
          },
        ],
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      },
    ],
    crossTabs,
  };

  const analytics: PrintAnalyticsData['analytics'] = {
    totalSessions: 2,
    completedCount: 2,
    overallCompletionRate: 100,
    avgTaskDurationSec: 20.5,
    funnel: [
      {
        orderIndex: 1,
        title: 'Checkout Produk',
        totalAttempts: 2,
        unassistedSuccess: 1,
        assistedSuccess: 1,
        giveUp: 0,
        dropOff: 0,
      },
    ],
  };

  const sections = {
    narrative: true,
    scenarios: true,
    funnel: true,
    quantitative: true,
    qualitative: true,
    issues: true,
    sus: true,
    susDiagnostics: true,
    customSurvey: true,
    profiles: true,
    crossTabs: true,
  };

  return { data, analytics, sections };
}

function makeFakePng(): { bytes: Uint8Array; width: number; height: number; dataUrl: string } {
  // Minimal valid 1x1 transparent PNG
  const bytes = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0,
    0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10,
    45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  return { bytes, width: 100, height: 60, dataUrl: 'data:image/png;base64,AA==' };
}

describe('Report Export & Preview Parity (Word, PDF, Markdown, Preview)', () => {
  it('maintains 100% parity and strict OOXML validity for Single Academic report', async () => {
    const { data, analytics, sections } = makeRichStudyFixtures();
    const meta = {
      ...createDefaultAcademicMeta(data.study.title),
      groupName: 'Kelompok 4',
      authorsText: 'Sabil Ahmad | 240104040129\nNadia Putri | 240104040130',
      supervisorName: 'Dr. Budi Santoso',
      institutionLines: 'PROGRAM STUDI SISTEM INFORMASI\nUNIVERSITAS CONTOH',
      marginPreset: 'kampus_4433' as const,
    };

    const metrics = computeUsabilityMetrics(
      data.tasks.map((t) => ({
        orderIndex: t.orderIndex,
        title: t.title,
        totalAttempts: t.quantitative.length,
        unassistedSuccessCount: t.issueSummary.unassistedSuccessCount,
        assistedSuccessCount: 1,
        giveUpCount: 0,
        dropOffCount: 0,
        avgDurationSec: t.summary.avgDurationSec,
        errorAttemptCount: 1,
        wrongClickTotal: t.summary.wrongClickTotal,
        offPathTotal: t.summary.offPathTotal,
        rageClickTotal: t.summary.rageClickTotal,
        deadClickTotal: t.summary.deadClickTotal,
      })),
    );

    // 1. Preview SSR HTML
    const previewHtml = renderToStaticMarkup(
      <AcademicReportPreview
        data={data}
        meta={meta}
        metrics={metrics}
        scenarios={data.taskScenarios!}
        sections={sections}
      />,
    );
    assert.ok(previewHtml.includes('DAFTAR ISI'));
    assert.ok(previewHtml.includes('DAFTAR TABEL'));
    assert.ok(previewHtml.includes('D. Perbandingan Segmen (Cross-Tab)'));
    assert.ok(previewHtml.includes('E. Analisis Statistik Lanjutan'));
    assert.ok(!previewHtml.includes('D. Analisis Statistik Lanjutan'), 'Must not duplicate section letter D.');

    // 2. Word (.docx) with embedded charts & logo
    const png = makeFakePng();
    const docxBytes = buildSingleAcademicDocxBytes({
      format: 'academic',
      data,
      analytics,
      meta,
      sections,
      charts: { logo: png, susRuler: png, taskSuccess: png, taskDuration: png, susDiagnostics: png },
    });
    const docXml = validateDocxStrictOoxml(docxBytes, {
      expectTitlePg: true,
      expectKampusMargin: true,
    });

    const mustContainInWord = [
      'Kelompok 4',
      'Sabil Ahmad',
      '240104040129',
      'Dr. Budi Santoso',
      'PROGRAM STUDI SISTEM INFORMASI',
      'DAFTAR ISI',
      'DAFTAR TABEL',
      'DAFTAR GAMBAR',
      'LATAR BELAKANG',
      'PENDAHULUAN',
      'PEMBAHASAN',
      'A. Task Scenario',
      'Anda ingin membeli buku referensi mata kuliah.',
      'B. Usability Testing',
      '1. Data Kuantitatif',
      'a. Learnability',
      'b. Efficiency',
      'c. Error',
      '2. Data Kualitatif',
      '[Label Kurang Jelas, Kontras]',
      'Tombol bayar agak tersembunyi di bawah.',
      'a. Temuan Masalah',
      'Tombol Bayar Tersembunyi di Mobile',
      'Masalah 1 (Tombol Bayar Tersembunyi di Mobile):',
      'C. System Usability Scale (SUS)',
      'Skala Likert',
      'Daftar Pertanyaan Kuesioner SUS',
      'Hasil Skor Responden',
      'Hasil Perhitungan SUS',
      'SUS Score Grade Scale',
      'Diagnostik per Butir SUS',
      'Ringkasan Pertanyaan Tambahan',
      'Ringkasan ongkir otomatis',
      'Profil Responden',
      'D. Perbandingan Segmen (Cross-Tab)',
      'E. Analisis Statistik Lanjutan',
      'Hasil Perhitungan Metrik',
      'PENUTUP',
      'DAFTAR PUSTAKA',
    ];
    for (const needle of mustContainInWord) {
      assert.ok(docXml.includes(needle), `Single Academic Word missing: ${needle}`);
    }

    // 3. Markdown & PDF
    const md = buildSingleAcademicMarkdown({ format: 'academic', data, analytics, meta, sections });
    assert.ok(md.includes('Ringkasan Pertanyaan Tambahan'));
    assert.ok(md.includes('Masalah 1 (Tombol Bayar Tersembunyi di Mobile)'));

    const pdfBlob = await generateStudyReportPdf({
      format: 'academic',
      data,
      analytics,
      meta,
      sections,
    });
    const pdfText = new TextDecoder('latin1').decode(await pdfBlob.arrayBuffer());
    assert.ok(pdfText.startsWith('%PDF-1.4'));
    assert.ok(pdfText.includes('D. Perbandingan Segmen'));
    assert.ok(pdfText.includes('E. Analisis Statistik Lanjutan'));
  });

  it('exports complete Summary and Executive formats in Word, Markdown, and PDF', async () => {
    const { data, analytics, sections } = makeRichStudyFixtures();
    const meta = createDefaultAcademicMeta(data.study.title);

    // Summary Word & PDF must include ALL tables (not drop them!)
    const summaryDocx = validateDocxStrictOoxml(
      buildSingleAcademicDocxBytes({ format: 'summary', data, analytics, meta, sections }),
    );
    for (const needle of [
      'Ringkasan Narasi',
      'Skenario Task',
      'Funnel Keberhasilan per Task',
      'Hasil Kuantitatif per Task',
      'Temuan Kualitatif',
      'Sintesis Isu UX',
      'Tabel Skor Mentah SUS',
      'Tabel Perhitungan SUS',
      'Ringkasan Pertanyaan Tambahan',
      'Profil Responden',
      'Perbandingan Segmen (Cross-Tab)',
    ]) {
      assert.ok(summaryDocx.includes(needle), `Summary Word missing: ${needle}`);
    }

    const summaryPdf = await generateStudyReportPdf({
      format: 'summary',
      data,
      analytics,
      meta,
      sections,
    });
    const summaryPdfText = new TextDecoder('latin1').decode(await summaryPdf.arrayBuffer());
    assert.ok(summaryPdfText.includes('SKENARIO TASK'));
    assert.ok(summaryPdfText.includes('HASIL KUANTITATIF PER TASK'));
    assert.ok(summaryPdfText.includes('SINTESIS ISU UX'));
    assert.ok(summaryPdfText.includes('RINGKASAN PERTANYAAN TAMBAHAN'));

    // Executive Preview, Word & PDF include SUS Benchmark & Subscale summary
    const metrics = computeUsabilityMetrics([]);
    const execHtml = renderToStaticMarkup(
      <ExecutiveReportPreview
        data={data}
        metrics={metrics}
        meta={meta}
        sections={sections}
        printDate={meta.reportDate}
      />,
    );
    assert.ok(execHtml.includes('Matriks Prioritas Perbaikan'));

    const execDocx = validateDocxStrictOoxml(
      buildSingleAcademicDocxBytes({ format: 'executive', data, analytics, meta, sections }),
    );
    assert.ok(execDocx.includes('Sub-Skala Usability vs Learnability'));
    assert.ok(execDocx.includes('Matriks Prioritas Perbaikan'));

    const execPdf = await generateStudyReportPdf({
      format: 'executive',
      data,
      analytics,
      meta,
      sections,
    });
    const execPdfText = new TextDecoder('latin1').decode(await execPdf.arrayBuffer());
    assert.ok(execPdfText.includes('Sub-Skala Usability / Learnability'));
  });

  it('maintains 100% parity between Combined Preview, Combined Word, and Combined PDF (Merged & Separated)', async () => {
    const { data: d1, analytics: a1, sections } = makeRichStudyFixtures();
    const d2: PrintReportData = {
      ...d1,
      study: { ...d1.study, id: 'st-2', title: 'Toko Kampus V2' },
      sus: {
        ...d1.sus,
        avgSusScore: 86.3,
        interpretation: { acceptability: 'Acceptable', grade: 'A', adjective: 'Best Imaginable' },
      },
    };
    const bundles: MergeableReportBundle[] = [
      {
        study: d1.study,
        analytics: { ...a1, avgSusScore: d1.sus.avgSusScore, susInterpretation: d1.sus.interpretation },
        tables: {
          taskScenarios: d1.taskScenarios,
          profiles: d1.profiles,
          tasks: d1.tasks,
          sus: d1.sus,
          issues: d1.issues,
        },
      },
      {
        study: d2.study,
        analytics: { ...a1, avgSusScore: d2.sus.avgSusScore, susInterpretation: d2.sus.interpretation },
        tables: {
          taskScenarios: d2.taskScenarios,
          profiles: d2.profiles,
          tasks: d2.tasks,
          sus: d2.sus,
          issues: d2.issues,
        },
      },
    ];

    const meta = {
      ...createDefaultAcademicMeta('Evaluasi Gabungan Toko Kampus'),
      groupName: 'Tim UX Riset',
      authorsText: 'Sabil Ahmad | 240104040129',
      supervisorName: 'Prof. Siti',
      institutionLines: 'FAKULTAS ILMU KOMPUTER',
      marginPreset: 'kampus_4433' as const,
    };

    for (const preset of ['merged_all', 'separated_by_study'] as const) {
      const merged = mergeReportBundles(
        bundles,
        ['S1', 'S2'],
        createCombinedOptionsFromPreset(preset),
      );

      // 1. Combined Preview SSR HTML must include ALL elements previously only in Combined PDF!
      const previewHtml = renderToStaticMarkup(
        <CombinedAcademicReportPreview merged={merged} meta={meta} sections={sections} />,
      );
      for (const needle of [
        'DAFTAR ISI',
        'DAFTAR TABEL',
        'DAFTAR GAMBAR',
        'Daftar Studi yang Digabungkan',
        'Daftar Pertanyaan Kuesioner SUS',
        'Hasil Skor Responden SUS',
        'Hasil Perhitungan SUS',
        'SUS Score Grade Scale',
        'Profil Responden',
        'Analisis Statistik Lanjutan',
        'Masalah 1',
        'Label Kurang Jelas',
        'DAFTAR PUSTAKA',
      ]) {
        assert.ok(previewHtml.includes(needle), `Combined Preview (${preset}) missing: ${needle}`);
      }
      if (preset === 'merged_all') {
        assert.ok(previewHtml.includes('a. Learnability'), 'Combined Preview merged missing Learnability steps');
        assert.ok(previewHtml.includes('b. Efficiency'), 'Combined Preview merged missing Efficiency steps');
        assert.ok(previewHtml.includes('c. Error'), 'Combined Preview merged missing Error steps');
      }

      // 2. Combined Word (.docx) must match Combined Preview & Combined PDF 100%!
      const png = makeFakePng();
      const docxBytes = buildCombinedAcademicDocxBytes({
        merged,
        meta,
        sections,
        charts: { logo: png, susRuler: png, taskSuccess: png, taskDuration: png, susDiagnostics: png },
      });
      const docXml = validateDocxStrictOoxml(docxBytes, {
        expectTitlePg: true,
        expectKampusMargin: true,
      });
      for (const needle of [
        'Tim UX Riset',
        'Sabil Ahmad',
        'Prof. Siti',
        'FAKULTAS ILMU KOMPUTER',
        'DAFTAR ISI',
        'DAFTAR TABEL',
        'DAFTAR GAMBAR',
        'Daftar Studi yang Digabungkan',
        '1. Data Kuantitatif',
        '2. Data Kualitatif',
        'Label Kurang Jelas',
        'Masalah 1',
        'Skala Likert',
        'Daftar Pertanyaan Kuesioner SUS',
        'Hasil Skor Responden SUS',
        'Hasil Perhitungan SUS',
        'SUS Score Grade Scale',
        'Diagnostik per Butir SUS',
        'Profil Responden',
        'Analisis Statistik Lanjutan',
        'DAFTAR PUSTAKA',
      ]) {
        assert.ok(docXml.includes(needle), `Combined Word (${preset}) missing: ${needle}`);
      }

      // 3. Combined Markdown & Combined PDF
      const md = buildCombinedAcademicMarkdown({ merged, meta, sections });
      assert.ok(md.includes('Hasil Skor Responden SUS'));
      assert.ok(md.includes('2. Data Kualitatif'));

      const pdfBlob = await generateCombinedAcademicReportPdf({ merged, meta, sections });
      const pdfText = new TextDecoder('latin1').decode(await pdfBlob.arrayBuffer());
      assert.ok(pdfText.startsWith('%PDF-1.4'));
      assert.ok(pdfText.includes('Analisis Statistik Lanjutan'));
      assert.ok(pdfText.includes('DAFTAR PUSTAKA'));
    }

    // 4. Before vs After Preview, Word, Markdown & PDF
    const baHtml = renderToStaticMarkup(
      <BeforeAfterComparisonPreview
        bundles={bundles}
        baselineId="st-1"
        followupId="st-2"
        onSelectBaseline={() => {}}
        onSelectFollowup={() => {}}
        onSwap={() => {}}
      />,
    );
    assert.ok(baHtml.includes('Tabel Rincian Delta per Task'));

    const baDocx = validateDocxStrictOoxml(
      buildBeforeAfterDocxBytes({
        baseline: bundles[0],
        followup: bundles[1],
        reportDate: meta.reportDate,
        chart: makeFakePng(),
      }),
    );
    assert.ok(baDocx.includes('Komparasi Iterasi (Before vs After)'));
    assert.ok(baDocx.includes('Perbandingan 4 Metrik Utama'));
    assert.ok(baDocx.includes('Tabel Rincian Delta per Task'));

    const baMd = buildBeforeAfterMarkdown({
      baseline: bundles[0],
      followup: bundles[1],
      reportDate: meta.reportDate,
    });
    assert.ok(baMd.includes('Perbandingan 4 Metrik Utama'));

    const baPdf = await generateBeforeAfterPdf({
      baseline: bundles[0],
      followup: bundles[1],
      reportDate: meta.reportDate,
    });
    const baPdfText = new TextDecoder('latin1').decode(await baPdf.arrayBuffer());
    assert.ok(baPdfText.startsWith('%PDF-1.4'));
    assert.ok(baPdfText.includes('TABEL RINCIAN DELTA PER TASK'));
  });
});
