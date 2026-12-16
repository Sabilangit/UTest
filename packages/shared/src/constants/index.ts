import type {
  MissionGuardrailConfig,
  MissionSuccessType,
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
  offPathGuardEnabled: false,
  allowedUrlPatterns: [],
};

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
  id: 'blank' | 'web_sus_3tasks';
  label: string;
  enableSus: boolean;
  profileFields: ProfileFieldDef[];
  missions: StudyTemplateMission[];
}

export const STUDY_TEMPLATES: Record<'blank' | 'web_sus_3tasks', StudyTemplateDef> = {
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
};
