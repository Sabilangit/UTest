import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  calculateSusBreakdown,
  type MissionGuardrailConfig,
  type ProfileFieldDef,
} from '@utest/shared';
import { db, pool } from './index.js';
import {
  users,
  studies,
  missions,
  sessions,
  missionResults,
  clickEvents,
} from './schema.js';

const DEMO_EMAIL = 'demo@utest.local';
const DEMO_PASSWORD = 'Password123!';
const DEMO_STUDY_SHORT_CODE = 'demo-shop';

async function seedDemo() {
  console.log('Running idempotent demo seed...');

  let [demoUser] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL));
  if (!demoUser) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const [inserted] = await db
      .insert(users)
      .values({
        email: DEMO_EMAIL,
        passwordHash,
        name: 'Peneliti Demo',
      })
      .returning();
    demoUser = inserted;
    console.log(`Created demo user: ${DEMO_EMAIL}`);
  } else {
    console.log(`Demo user already exists: ${DEMO_EMAIL}`);
  }

  let [demoStudy] = await db
    .select()
    .from(studies)
    .where(eq(studies.shortCode, DEMO_STUDY_SHORT_CODE));

  if (!demoStudy) {
    const profileFields: ProfileFieldDef[] = [
      {
        id: 'peran',
        label: 'Peran',
        fieldType: 'select',
        options: ['Mahasiswa', 'Desainer', 'Developer', 'Produk / Bisnis', 'Lainnya'],
        required: true,
      },
      {
        id: 'usia',
        label: 'Usia',
        fieldType: 'select',
        options: ['< 20 tahun', '20–29 tahun', '30–39 tahun', '>= 40 tahun'],
        required: true,
      },
    ];

    const [insertedStudy] = await db
      .insert(studies)
      .values({
        userId: demoUser.id,
        shortCode: DEMO_STUDY_SHORT_CODE,
        title: 'Uji Usability Toko Online Demo',
        description: 'Studi contoh untuk menguji alur login, keranjang, dan checkout.',
        baseUrl: 'http://localhost:5500',
        targetOrigin: 'http://localhost:5500',
        status: 'active',
        maxRespondents: 10,
        welcomeTitle: 'Selamat datang di Uji Usability Toko Online',
        welcomeMessage: 'Selesaikan 3 tugas singkat lalu isi kuesioner SUS di akhir.',
        collectParticipantName: true,
        profileFields,
        thankYouTitle: 'Terima kasih atas partisipasi Anda!',
        thankYouMessage: 'Seluruh jawaban dan rekaman interaksi Anda telah tersimpan.',
        demoAccountEnabled: true,
        demoAccountLabel: 'Akun Demo',
        demoAccountEmail: 'pembeli@demo.local',
        demoAccountPassword: 'DemoUser123!',
        demoAccountNote: 'Gunakan akun ini untuk masuk pada Task 1.',
        enableClickTracking: true,
        enableSessionReplay: true,
        enableSus: true,
        verifiedAt: new Date(),
      })
      .returning();
    demoStudy = insertedStudy;
    console.log(`Created demo study: ${demoStudy.title}`);
  } else {
    console.log(`Demo study already exists: ${demoStudy.title}`);
  }

  let studyMissions = await db
    .select()
    .from(missions)
    .where(eq(missions.studyId, demoStudy.id));

  if (studyMissions.length === 0) {
    const task1Guardrail: MissionGuardrailConfig = {
      ...DEFAULT_GUARDRAIL_CONFIG,
      offPathGuardEnabled: true,
      allowedUrlPatterns: ['/login', '/products'],
    };

    const task2Guardrail: MissionGuardrailConfig = {
      ...DEFAULT_GUARDRAIL_CONFIG,
      strictGuardEnabled: true,
      strictGuardMode: 'block_list',
      blockedSelectors: ['#btn-logout-trap'],
      strictGuardMessage: 'Ups, itu tombol keluar. Fokus tambahkan produk ke keranjang.',
      smartFrictionEnabled: true,
      triggerOnRageClick: true,
      deadClickThreshold: 2,
      maxClicksBeforeHint: 8,
      offPathGuardEnabled: true,
      allowedUrlPatterns: ['/products', '/checkout'],
    };

    const task3Guardrail: MissionGuardrailConfig = {
      ...DEFAULT_GUARDRAIL_CONFIG,
      smartFrictionEnabled: true,
      triggerOnRageClick: true,
      deadClickThreshold: 2,
      offPathGuardEnabled: true,
      allowedUrlPatterns: ['/checkout', '/order-confirmed'],
    };

    studyMissions = await db
      .insert(missions)
      .values([
        {
          studyId: demoStudy.id,
          orderIndex: 1,
          title: 'Masuk ke Akun Pembeli',
          contextText:
            'Anda adalah pembeli baru yang ingin masuk ke aplikasi menggunakan kredensial Akun Demo.',
          instruction: 'Masuk ke akun hingga halaman daftar produk tampil.',
          hintText: 'Klik tombol Akun Demo di bilah ini untuk menyalin email & password.',
          guardrailConfig: task1Guardrail,
          startUrl: '/login',
          successType: 'url_contains',
          successValue: '/products',
          postSeqEnabled: true,
          postSeqPrompt: 'Seberapa mudah tugas ini?',
          postTextEnabled: true,
          postTextPrompt: 'Ada kendala atau saran?',
        },
        {
          studyId: demoStudy.id,
          orderIndex: 2,
          title: 'Tambah Produk ke Keranjang',
          contextText:
            'Anda sedang melihat katalog produk dan ingin memasukkan satu barang ke keranjang.',
          instruction: 'Tambahkan satu produk ke keranjang hingga muncul notifikasi berhasil.',
          hintText: 'Klik tombol "Tambah ke Keranjang" di bawah kartu produk, bukan banner promo.',
          guardrailConfig: task2Guardrail,
          startUrl: '/products',
          successType: 'element_visible',
          successValue: '.toast-cart-success',
          postSeqEnabled: true,
          postSeqPrompt: 'Seberapa mudah tugas ini?',
          postTextEnabled: true,
          postTextPrompt: 'Ada kendala atau saran?',
        },
        {
          studyId: demoStudy.id,
          orderIndex: 3,
          title: 'Selesaikan Checkout',
          contextText:
            'Barang sudah masuk keranjang. Anda ingin menyelesaikan pembayaran sampai konfirmasi.',
          instruction: 'Buka halaman checkout dan selesaikan pesanan.',
          hintText: 'Klik tombol Checkout lalu tekan Konfirmasi Pesanan.',
          guardrailConfig: task3Guardrail,
          startUrl: '/checkout',
          successType: 'url_contains',
          successValue: '/order-confirmed',
          postSeqEnabled: true,
          postSeqPrompt: 'Seberapa mudah tugas ini?',
          postTextEnabled: true,
          postTextPrompt: 'Ada kendala atau saran?',
        },
      ])
      .returning();
    console.log(`Created ${studyMissions.length} demo missions.`);
  }

  const existingSessions = await db
    .select()
    .from(sessions)
    .where(eq(sessions.studyId, demoStudy.id));

  if (existingSessions.length === 0) {
    const [m1, m2, m3] = [...studyMissions].sort((a, b) => a.orderIndex - b.orderIndex);
    const now = Date.now();

    const seedRespondents = [
      {
        seq: 1,
        name: 'Andi Pratama',
        profile: { peran: 'Mahasiswa', usia: '20–29 tahun' },
        viewportW: 1440,
        viewportH: 900,
        viewportBucket: 'desktop' as const,
        susAnswers: [5, 1, 5, 1, 4, 2, 5, 1, 5, 1],
        status: 'completed' as const,
        results: [
          {
            missionId: m1.id,
            status: 'success' as const,
            durationMs: 11200,
            clickCount: 3,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 7,
            feedbackText: 'Sangat cepat dengan tombol Akun Demo.',
            usabilityIssue: '',
            researcherNote: 'Lancar tanpa hambatan.',
          },
          {
            missionId: m2.id,
            status: 'success' as const,
            durationMs: 14800,
            clickCount: 2,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 6,
            feedbackText: 'Langsung terlihat tombol keranjangnya.',
            usabilityIssue: '',
            researcherNote: '',
          },
          {
            missionId: m3.id,
            status: 'success' as const,
            durationMs: 13500,
            clickCount: 3,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 7,
            feedbackText: 'Alur checkout jelas.',
            usabilityIssue: '',
            researcherNote: '',
          },
        ],
      },
      {
        seq: 2,
        name: 'Budi Santoso',
        profile: { peran: 'Desainer', usia: '20–29 tahun' },
        viewportW: 1280,
        viewportH: 800,
        viewportBucket: 'desktop' as const,
        susAnswers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
        status: 'completed' as const,
        results: [
          {
            missionId: m1.id,
            status: 'success' as const,
            durationMs: 16400,
            clickCount: 4,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: true,
            hintSource: 'manual' as const,
            seqScore: 6,
            feedbackText: 'Sempat buka petunjuk untuk cek akun demo.',
            usabilityIssue: '',
            researcherNote: 'Buka hint manual di awal.',
          },
          {
            missionId: m2.id,
            status: 'success' as const,
            durationMs: 28900,
            clickCount: 7,
            wrongClickCount: 2,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 1,
            usedHint: true,
            hintSource: 'auto_strict_guard' as const,
            seqScore: 4,
            feedbackText: 'Tadi hampir kepencet tombol keluar karena posisinya mirip.',
            usabilityIssue: 'Hirarki tombol keluar terlalu menonjol',
            researcherNote: 'Terpicu Strict Guard 2x di #btn-logout-trap.',
          },
          {
            missionId: m3.id,
            status: 'success' as const,
            durationMs: 18200,
            clickCount: 4,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 6,
            feedbackText: 'Oke.',
            usabilityIssue: '',
            researcherNote: '',
          },
        ],
      },
      {
        seq: 3,
        name: 'Citra Lestari',
        profile: { peran: 'Produk / Bisnis', usia: '30–39 tahun' },
        viewportW: 390,
        viewportH: 844,
        viewportBucket: 'mobile' as const,
        susAnswers: [3, 3, 3, 3, 4, 3, 3, 3, 3, 3],
        status: 'completed' as const,
        results: [
          {
            missionId: m1.id,
            status: 'success' as const,
            durationMs: 15100,
            clickCount: 3,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 6,
            feedbackText: 'Cukup jelas di HP.',
            usabilityIssue: '',
            researcherNote: '',
          },
          {
            missionId: m2.id,
            status: 'success' as const,
            durationMs: 36700,
            clickCount: 9,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 2,
            deadClickCount: 3,
            usedHint: true,
            hintSource: 'auto_friction' as const,
            seqScore: 2,
            feedbackText: 'Saya kira banner promo bisa diklik untuk beli.',
            usabilityIssue: 'Banner promo statis terlihat seperti CTA',
            researcherNote: 'Rage click + dead click di .promo-banner-static.',
          },
          {
            missionId: m3.id,
            status: 'success' as const,
            durationMs: 21500,
            clickCount: 4,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 5,
            feedbackText: 'Berhasil checkout.',
            usabilityIssue: '',
            researcherNote: '',
          },
        ],
      },
      {
        seq: 4,
        name: 'Dimas Wijaya',
        profile: { peran: 'Developer', usia: '20–29 tahun' },
        viewportW: 1366,
        viewportH: 768,
        viewportBucket: 'desktop' as const,
        susAnswers: [4, 2, 4, 2, 4, 3, 4, 2, 4, 2],
        status: 'completed' as const,
        results: [
          {
            missionId: m1.id,
            status: 'success' as const,
            durationMs: 10800,
            clickCount: 3,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 7,
            feedbackText: 'Mudah.',
            usabilityIssue: '',
            researcherNote: '',
          },
          {
            missionId: m2.id,
            status: 'success' as const,
            durationMs: 24300,
            clickCount: 6,
            wrongClickCount: 0,
            offPathCount: 2,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: true,
            hintSource: 'auto_off_path' as const,
            seqScore: 5,
            feedbackText: 'Sempat nyasar ke halaman Tentang sebelum kembali.',
            usabilityIssue: 'Link off-path mengalihkan perhatian',
            researcherNote: 'Terbantu tombol Kembali Mode C.',
          },
          {
            missionId: m3.id,
            status: 'success' as const,
            durationMs: 14200,
            clickCount: 3,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 6,
            feedbackText: 'Lancar.',
            usabilityIssue: '',
            researcherNote: '',
          },
        ],
      },
      {
        seq: 5,
        name: 'Eka Putri',
        profile: { peran: 'Mahasiswa', usia: '< 20 tahun' },
        viewportW: 768,
        viewportH: 1024,
        viewportBucket: 'tablet' as const,
        susAnswers: [2, 4, 3, 4, 3, 3, 3, 4, 2, 4],
        status: 'completed' as const,
        results: [
          {
            missionId: m1.id,
            status: 'success' as const,
            durationMs: 19200,
            clickCount: 4,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 0,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 5,
            feedbackText: 'Oke.',
            usabilityIssue: '',
            researcherNote: '',
          },
          {
            missionId: m2.id,
            status: 'give_up' as const,
            durationMs: 42500,
            clickCount: 11,
            wrongClickCount: 1,
            offPathCount: 1,
            rageClickCount: 1,
            deadClickCount: 2,
            usedHint: true,
            hintSource: 'auto_strict_guard' as const,
            seqScore: 2,
            feedbackText: 'Bingung membedakan banner promo dan kartu produk.',
            usabilityIssue: 'Kontras tombol keranjang kurang kuat',
            researcherNote: 'Menyerah setelah beberapa kali salah klik.',
          },
          {
            missionId: m3.id,
            status: 'success' as const,
            durationMs: 22000,
            clickCount: 5,
            wrongClickCount: 0,
            offPathCount: 0,
            rageClickCount: 0,
            deadClickCount: 1,
            usedHint: false,
            hintSource: 'none' as const,
            seqScore: 4,
            feedbackText: 'Agak ragu tombol konfirmasinya.',
            usabilityIssue: '',
            researcherNote: '',
          },
        ],
      },
    ];

    for (const r of seedRespondents) {
      const sus = calculateSusBreakdown(r.susAnswers);
      const startedAt = new Date(now - (6 - r.seq) * 3600_000);
      const completedAt = new Date(startedAt.getTime() + 90_000);

      const [insertedSession] = await db
        .insert(sessions)
        .values({
          studyId: demoStudy.id,
          isPreview: false,
          participantSeq: r.seq,
          participantName: r.name,
          participantProfile: r.profile,
          sessionToken: `demo-seed-token-r${r.seq}`,
          status: r.status,
          currentMissionIndex: 3,
          viewportW: r.viewportW,
          viewportH: r.viewportH,
          viewportBucket: r.viewportBucket,
          userAgent: 'Mozilla/5.0 (Demo Seed)',
          susAnswers: r.susAnswers,
          susScore: sus.totalScore,
          startedAt,
          lastActivityAt: completedAt,
          completedAt,
        })
        .returning();

      for (const res of r.results) {
        const resStart = startedAt;
        const resEnd = new Date(startedAt.getTime() + res.durationMs);
        await db.insert(missionResults).values({
          sessionId: insertedSession.id,
          missionId: res.missionId,
          status: res.status,
          startedAt: resStart,
          endedAt: resEnd,
          durationMs: res.durationMs,
          clickCount: res.clickCount,
          wrongClickCount: res.wrongClickCount,
          offPathCount: res.offPathCount,
          rageClickCount: res.rageClickCount,
          deadClickCount: res.deadClickCount,
          usedHint: res.usedHint,
          hintSource: res.hintSource,
          hintUsedAt: res.usedHint ? new Date(resStart.getTime() + 5000) : null,
          seqScore: res.seqScore,
          feedbackText: res.feedbackText,
          usabilityIssue: res.usabilityIssue,
          researcherNote: res.researcherNote,
        });
      }

      // Add sample click events for heatmap preview
      await db.insert(clickEvents).values([
        {
          studyId: demoStudy.id,
          sessionId: insertedSession.id,
          missionId: m2.id,
          pageUrl: '/products',
          viewportBucket: r.viewportBucket,
          xPct: 52.5,
          yPct: 44.0,
          pageX: Math.round(r.viewportW * 0.525),
          pageY: Math.round(r.viewportH * 0.44),
          docW: r.viewportW,
          docH: r.viewportH,
          isWrongClick: false,
          isRageClick: false,
          isDeadClick: false,
          cssSelector: '.btn-add-cart',
          elementTag: 'BUTTON',
          elementText: 'Tambah ke Keranjang',
          timestampMs: startedAt.getTime() + 10000,
        },
        ...(r.seq === 3
          ? [
              {
                studyId: demoStudy.id,
                sessionId: insertedSession.id,
                missionId: m2.id,
                pageUrl: '/products',
                viewportBucket: r.viewportBucket,
                xPct: 48.0,
                yPct: 24.0,
                pageX: Math.round(r.viewportW * 0.48),
                pageY: Math.round(r.viewportH * 0.24),
                docW: r.viewportW,
                docH: r.viewportH,
                isWrongClick: false,
                isRageClick: true,
                isDeadClick: true,
                cssSelector: '.promo-banner-static',
                elementTag: 'DIV',
                elementText: 'Promo Spesial',
                timestampMs: startedAt.getTime() + 15000,
              },
            ]
          : []),
      ]);
    }

    console.log('Seeded 5 demo respondent sessions (R1–R5).');
  } else {
    console.log(`Demo sessions already exist (${existingSessions.length}), skipping.`);
  }

  console.log('Demo seed completed.');
}

seedDemo()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
