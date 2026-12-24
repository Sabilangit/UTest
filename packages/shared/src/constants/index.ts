import type {
  MissionGuardrailConfig,
  MissionSuccessType,
  NielsenSeverity,
  ProfileFieldDef,
  SusQuestionItem,
} from '../types/index.js';

export const SUS_QUESTIONS_ID: SusQuestionItem[] = [
  {
    index: 1,
    code: 'Q1',
    polarity: 'positive',
    text: 'Saya berpikir akan menggunakan sistem ini lagi.',
  },
  {
    index: 2,
    code: 'Q2',
    polarity: 'negative',
    text: 'Saya merasa sistem ini rumit untuk digunakan.',
  },
  {
    index: 3,
    code: 'Q3',
    polarity: 'positive',
    text: 'Saya merasa sistem ini mudah digunakan.',
  },
  {
    index: 4,
    code: 'Q4',
    polarity: 'negative',
    text: 'Saya membutuhkan bantuan dari orang lain atau teknisi dalam menggunakan sistem ini.',
  },
  {
    index: 5,
    code: 'Q5',
    polarity: 'positive',
    text: 'Saya merasa fitur-fitur sistem ini berjalan dengan semestinya.',
  },
  {
    index: 6,
    code: 'Q6',
    polarity: 'negative',
    text: 'Saya merasa ada banyak hal yang tidak konsisten (tidak serasi) pada sistem ini.',
  },
  {
    index: 7,
    code: 'Q7',
    polarity: 'positive',
    text: 'Saya merasa orang lain akan memahami cara menggunakan sistem ini dengan cepat.',
  },
  {
    index: 8,
    code: 'Q8',
    polarity: 'negative',
    text: 'Saya merasa sistem ini membingungkan.',
  },
  {
    index: 9,
    code: 'Q9',
    polarity: 'positive',
    text: 'Saya merasa tidak ada hambatan dalam menggunakan sistem ini.',
  },
  {
    index: 10,
    code: 'Q10',
    polarity: 'negative',
    text: 'Saya perlu membiasakan diri terlebih dahulu sebelum menggunakan sistem ini.',
  },
];

export const DEFAULT_GUARDRAIL_CONFIG: MissionGuardrailConfig = {
  strictGuardEnabled: false,
  strictGuardMode: 'block_list',
  blockedSelectors: [],
  allowedSelectors: [],
  strictGuardMessage: 'Ups, bukan tombol ini. Coba lihat petunjuk.',
  smartFrictionEnabled: false,
  triggerOnRageClick: true,
  deadClickThreshold: 2,
  maxClicksBeforeHint: 0,
  idleHintSeconds: 0,
  offPathGuardEnabled: false,
  allowedUrlPatterns: [],
  visualHintEnabled: true,
  visualHintSelector: '',
  autoNavigateStartUrl: true,
  showBriefingBeforeStart: true,
  checkpoints: [],
  checkpointEnforce: true,
  checkpointOrder: 'any',
  showCheckpointsInBar: false,
};

export function normalizeGuardrailConfig(
  raw?: Partial<MissionGuardrailConfig> | null,
): MissionGuardrailConfig {
  const rawCheckpoints = Array.isArray(raw?.checkpoints) ? raw.checkpoints : [];
  return {
    ...DEFAULT_GUARDRAIL_CONFIG,
    ...(raw ?? {}),
    blockedSelectors: Array.isArray(raw?.blockedSelectors) ? raw.blockedSelectors : [],
    allowedSelectors: Array.isArray(raw?.allowedSelectors) ? raw.allowedSelectors : [],
    allowedUrlPatterns: Array.isArray(raw?.allowedUrlPatterns) ? raw.allowedUrlPatterns : [],
    checkpoints: rawCheckpoints.map((cp) => ({
      ...cp,
      required: cp.required !== false,
      expectedText: typeof cp.expectedText === 'string' ? cp.expectedText : undefined,
    })),
    checkpointEnforce:
      typeof raw?.checkpointEnforce === 'boolean'
        ? raw.checkpointEnforce
        : DEFAULT_GUARDRAIL_CONFIG.checkpointEnforce,
    checkpointOrder: raw?.checkpointOrder === 'strict' ? 'strict' : 'any',
    showCheckpointsInBar:
      typeof raw?.showCheckpointsInBar === 'boolean'
        ? raw.showCheckpointsInBar
        : DEFAULT_GUARDRAIL_CONFIG.showCheckpointsInBar,
    idleHintSeconds:
      typeof raw?.idleHintSeconds === 'number' && raw.idleHintSeconds >= 0
        ? raw.idleHintSeconds
        : DEFAULT_GUARDRAIL_CONFIG.idleHintSeconds,
    visualHintEnabled:
      typeof raw?.visualHintEnabled === 'boolean'
        ? raw.visualHintEnabled
        : DEFAULT_GUARDRAIL_CONFIG.visualHintEnabled,
    visualHintSelector:
      typeof raw?.visualHintSelector === 'string'
        ? raw.visualHintSelector
        : DEFAULT_GUARDRAIL_CONFIG.visualHintSelector,
    autoNavigateStartUrl:
      typeof raw?.autoNavigateStartUrl === 'boolean'
        ? raw.autoNavigateStartUrl
        : DEFAULT_GUARDRAIL_CONFIG.autoNavigateStartUrl,
    showBriefingBeforeStart: true,
  };
}

export const GUARDRAIL_PRESETS = {
  off: {
    label: 'Bebas',
    config: { ...DEFAULT_GUARDRAIL_CONFIG },
  },
  balanced: {
    label: 'Ramah Pemula',
    config: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      smartFrictionEnabled: true,
      triggerOnRageClick: true,
      deadClickThreshold: 2,
      idleHintSeconds: 35,
      offPathGuardEnabled: true,
    },
  },
  strict: {
    label: 'Terarah Ketat',
    config: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      strictGuardEnabled: true,
      strictGuardMode: 'block_list' as const,
      smartFrictionEnabled: true,
      triggerOnRageClick: true,
      deadClickThreshold: 2,
      idleHintSeconds: 25,
      offPathGuardEnabled: true,
      visualHintEnabled: true,
    },
  },
};

export interface TaskPresetDef extends StudyTemplateMission {
  id: string;
  label: string;
}

export const TASK_PRESETS: TaskPresetDef[] = [
  {
    id: 'login',
    label: 'Login ke Akun',
    title: 'Masuk ke Akun',
    contextText: 'Anda pengguna baru yang ingin masuk memakai akun demo yang tersedia.',
    instruction: 'Masuk ke aplikasi menggunakan kredensial pada tombol Akun Demo.',
    hintText: 'Klik ikon kunci Akun Demo lalu tekan Isi Otomatis atau salin email dan password.',
    startUrl: '/login',
    successType: 'url_contains',
    successValue: '/dashboard',
    guardrailConfig: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      smartFrictionEnabled: true,
      idleHintSeconds: 30,
    },
  },
  {
    id: 'search_filter',
    label: 'Cari & Filter Item',
    title: 'Cari dan Filter Produk',
    contextText: 'Anda sedang mencari item tertentu di halaman katalog.',
    instruction: 'Cari produk atau terapkan filter kategori yang sesuai hingga hasilnya tampil.',
    hintText: 'Gunakan kolom pencarian atau pilih filter di bagian atas katalog.',
    startUrl: '/products',
    successType: 'text_visible',
    successValue: 'Menampilkan hasil',
    guardrailConfig: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      smartFrictionEnabled: true,
      triggerOnRageClick: true,
      deadClickThreshold: 2,
    },
  },
  {
    id: 'submit_form',
    label: 'Isi & Kirim Form',
    title: 'Lengkapi Formulir',
    contextText: 'Anda diminta mengisi data singkat pada formulir yang tersedia.',
    instruction: 'Isi seluruh kolom wajib lalu klik tombol kirim atau simpan.',
    hintText: 'Pastikan semua kolom bertanda wajib terisi sebelum menekan Simpan.',
    startUrl: '/form',
    successType: 'text_visible',
    successValue: 'Berhasil disimpan',
    guardrailConfig: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      smartFrictionEnabled: true,
      idleHintSeconds: 35,
    },
  },
  {
    id: 'checkout',
    label: 'Proses Checkout',
    title: 'Selesaikan Pemesanan',
    contextText: 'Barang sudah dipilih dan Anda ingin menuntaskan pembayaran.',
    instruction: 'Buka halaman checkout dan selesaikan pesanan hingga konfirmasi muncul.',
    hintText: 'Klik tombol Checkout lalu tekan Konfirmasi Pesanan.',
    startUrl: '/checkout',
    successType: 'url_contains',
    successValue: '/order-confirmed',
    guardrailConfig: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      offPathGuardEnabled: true,
      allowedUrlPatterns: ['/cart', '/checkout', '/order-confirmed'],
    },
  },
  {
    id: 'find_info',
    label: 'Temukan Informasi',
    title: 'Temukan Informasi Penting',
    contextText: 'Anda ingin mengetahui detail layanan sebelum mendaftar.',
    instruction: 'Cari bagian informasi yang diminta lalu klik tombol konfirmasi Selesai.',
    hintText: 'Periksa menu navigasi utama atau bagian FAQ di halaman.',
    startUrl: '/',
    successType: 'manual',
    successValue: '',
    guardrailConfig: {
      ...DEFAULT_GUARDRAIL_CONFIG,
      showBriefingBeforeStart: true,
    },
  },
];

export interface StudyTemplateMission {
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  startUrl: string;
  successType: MissionSuccessType;
  successValue: string;
  guardrailConfig: MissionGuardrailConfig;
}

export interface StudyTemplateDef {
  id: 'blank' | 'web_sus_3tasks' | 'prototype_sus_3tasks';
  label: string;
  enableSus: boolean;
  profileFields: ProfileFieldDef[];
  missions: StudyTemplateMission[];
}

export const STUDY_TEMPLATES: Record<
  'blank' | 'web_sus_3tasks' | 'prototype_sus_3tasks',
  StudyTemplateDef
> = {
  blank: {
    id: 'blank',
    label: 'Kosong (Blank)',
    enableSus: true,
    profileFields: [],
    missions: [],
  },
  web_sus_3tasks: {
    id: 'web_sus_3tasks',
    label: 'Template Evaluasi Web + SUS (3 Task)',
    enableSus: true,
    profileFields: [
      {
        id: 'role',
        label: 'Peran',
        fieldType: 'select',
        options: ['Mahasiswa', 'Desainer', 'Developer', 'Produk / Bisnis', 'Lainnya'],
        required: true,
      },
      {
        id: 'age_group',
        label: 'Rentang Usia',
        fieldType: 'select',
        options: ['< 20 tahun', '20–29 tahun', '30–39 tahun', '>= 40 tahun'],
        required: true,
      },
    ],
    missions: [
      {
        title: 'Masuk ke Akun',
        contextText:
          'Anda adalah pengguna baru yang ingin mencoba berbelanja. Gunakan kredensial pada tombol Akun Demo untuk masuk.',
        instruction: 'Masuk ke aplikasi hingga halaman daftar produk terbuka.',
        hintText: 'Salin email dan password dari tombol Akun Demo di bilah ini.',
        startUrl: '/login',
        successType: 'url_contains',
        successValue: '/products',
        guardrailConfig: { ...DEFAULT_GUARDRAIL_CONFIG },
      },
      {
        title: 'Tambah Produk ke Keranjang',
        contextText:
          'Anda sudah berada di halaman katalog dan ingin membeli satu item pilihan Anda.',
        instruction: 'Pilih satu produk dan tambahkan ke keranjang belanja.',
        hintText: 'Klik tombol "Tambah ke Keranjang" pada salah satu kartu produk.',
        startUrl: '/products',
        successType: 'element_visible',
        successValue: '.toast-cart-success',
        guardrailConfig: {
          ...DEFAULT_GUARDRAIL_CONFIG,
          smartFrictionEnabled: true,
          triggerOnRageClick: true,
          deadClickThreshold: 2,
        },
      },
      {
        title: 'Selesaikan Checkout',
        contextText:
          'Produk sudah ada di keranjang. Anda ingin menyelesaikan pesanan sampai halaman konfirmasi.',
        instruction: 'Buka halaman checkout dan selesaikan pemesanan.',
        hintText: 'Klik tombol Checkout lalu konfirmasi pesanan.',
        startUrl: '/checkout',
        successType: 'url_contains',
        successValue: '/order-confirmed',
        guardrailConfig: { ...DEFAULT_GUARDRAIL_CONFIG },
      },
    ],
  },
  prototype_sus_3tasks: {
    id: 'prototype_sus_3tasks',
    label: 'Template Prototype + SUS (3 Task)',
    enableSus: true,
    profileFields: [
      {
        id: 'role',
        label: 'Peran',
        fieldType: 'select',
        options: ['Mahasiswa', 'Desainer', 'Developer', 'Produk / Bisnis', 'Lainnya'],
        required: true,
      },
      {
        id: 'age_group',
        label: 'Rentang Usia',
        fieldType: 'select',
        options: ['< 20 tahun', '20–29 tahun', '30–39 tahun', '>= 40 tahun'],
        required: true,
      },
    ],
    missions: [
      {
        title: 'Eksplorasi Layar Utama',
        contextText: 'Anda baru membuka aplikasi ini dan ingin memahami navigasi utamanya.',
        instruction: 'Temukan menu atau tombol utama untuk memulai alur fitur yang diminta.',
        hintText: 'Perhatikan tombol ajakan utama (CTA) di layar awal.',
        startUrl: '',
        successType: 'manual',
        successValue: '',
        guardrailConfig: {
          ...DEFAULT_GUARDRAIL_CONFIG,
          smartFrictionEnabled: true,
          deadClickThreshold: 2,
          idleHintSeconds: 30,
        },
      },
      {
        title: 'Lakukan Aksi Inti',
        contextText: 'Anda sudah masuk ke halaman fitur utama.',
        instruction: 'Pilih item atau isi langkah inti hingga menuju layar ringkasan.',
        hintText: 'Klik area interaktif di tengah layar untuk melanjutkan.',
        startUrl: '',
        successType: 'manual',
        successValue: '',
        guardrailConfig: {
          ...DEFAULT_GUARDRAIL_CONFIG,
          smartFrictionEnabled: true,
          deadClickThreshold: 2,
          idleHintSeconds: 30,
        },
      },
      {
        title: 'Selesaikan Alur Akhir',
        contextText: 'Anda berada di tahap konfirmasi sebelum menyelesaikan proses.',
        instruction: 'Tuntaskan konfirmasi akhir hingga halaman sukses muncul.',
        hintText: 'Tekan tombol konfirmasi utama di bagian bawah layar.',
        startUrl: '',
        successType: 'manual',
        successValue: '',
        guardrailConfig: {
          ...DEFAULT_GUARDRAIL_CONFIG,
          smartFrictionEnabled: true,
          deadClickThreshold: 2,
        },
      },
    ],
  },
};

export const DEFAULT_CONSENT_TEXT =
  'Saya menyetujui aktivitas klik, navigasi, dan masukan saya direkam untuk keperluan evaluasi usability. Input sensitif seperti kata sandi disamarkan secara otomatis.';

export const UTEST_ATTRIBUTION = {
  platformName: 'UTest',
  developerName: 'Sabil Ahmad',
  shortLabel: 'UTest (dikembangkan oleh Sabil Ahmad)',
  footerText: 'Pengujian dilaksanakan menggunakan UTest · Dikembangkan oleh Sabil Ahmad',
  pdfFooterText: 'Pengujian menggunakan UTest - Dikembangkan oleh Sabil Ahmad',
  narrativeClause:
    'Pengujian dan perekaman data interaksi dilaksanakan menggunakan platform UTest yang dikembangkan oleh Sabil Ahmad',
  apaCitation:
    'Ahmad, S. (2026). UTest: Platform unmoderated web dan prototype usability testing [Perangkat lunak komputer]. Dikembangkan oleh Sabil Ahmad.',
} as const;

export const PARTICIPANT_PIN_TAG_PREFIX = 'Pin Responden' as const;

export const PARTICIPANT_PIN_CHIPS = [
  'Tombol tidak jelas',
  'Bingung langkahnya',
  'Teks sulit dipahami',
  'Ada error / bug',
] as const;

export const DEFAULT_POST_TASK_FEEDBACK_TAGS = [
  'Tombol sulit ditemukan',
  'Teks membingungkan',
  'Alur terlalu panjang',
  'Tampilan kurang jelas',
  'Lancar & jelas',
] as const;

export const DEFAULT_ISSUE_TAGS = [
  'Navigasi',
  'Label/Teks',
  'Tombol/CTA',
  'Formulir',
  'Tata Letak',
  'Performa/Bug',
] as const;

export interface NielsenSeverityMeta {
  level: NielsenSeverity;
  code: string;
  shortLabel: string;
  label: string;
  description: string;
}

export const NIELSEN_SEVERITY_LEVELS: readonly NielsenSeverityMeta[] = [
  {
    level: 4,
    code: 'S4',
    shortLabel: 'Katastrofik',
    label: 'S4 — Katastrofik',
    description: 'Wajib diperbaiki segera sebelum rilis; menghalangi task selesai.',
  },
  {
    level: 3,
    code: 'S3',
    shortLabel: 'Major',
    label: 'S3 — Major',
    description: 'Masalah serius yang sangat menghambat pengguna; prioritas tinggi.',
  },
  {
    level: 2,
    code: 'S2',
    shortLabel: 'Minor',
    label: 'S2 — Minor',
    description: 'Masalah ringan; menghambat sebagian kecil namun masih bisa dilewati.',
  },
  {
    level: 1,
    code: 'S1',
    shortLabel: 'Kosmetik',
    label: 'S1 — Kosmetik',
    description: 'Hanya gangguan visual kecil; diperbaiki jika waktu tersedia.',
  },
  {
    level: 0,
    code: 'S0',
    shortLabel: 'Bukan Isu',
    label: 'S0 — Bukan Isu',
    description: 'Bukan masalah usability yang berdampak pada pengguna.',
  },
];

export function getNielsenSeverityMeta(level: number): NielsenSeverityMeta {
  const found = NIELSEN_SEVERITY_LEVELS.find((item) => item.level === level);
  return found ?? NIELSEN_SEVERITY_LEVELS[2];
}
