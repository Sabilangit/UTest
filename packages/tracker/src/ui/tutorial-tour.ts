export const WEB_TOUR_STORAGE_KEY = '__utest_web_tour_seen_v1';

export interface WebTourContext {
  isSplitActive: boolean;
  isMobile: boolean;
  hasContext: boolean;
  hasHint: boolean;
  demoAccountEnabled: boolean;
  isManualSuccess: boolean;
}

export interface WebTourStep {
  id: string;
  tourTargetId: string;
  title: string;
  description: string;
}

export function buildWebTourSteps(ctx: WebTourContext): WebTourStep[] {
  const steps: WebTourStep[] = [];

  if (ctx.isSplitActive) {
    steps.push({
      id: 'split',
      tourTargetId: 'split',
      title: 'Panel Kiri & Auto-Ringkas',
      description:
        'Klik Mengambang untuk melepas panel. Saat pop-up atau tab mengambang dari web muncul di sisi kiri, panel otomatis meringkas jadi strip lalu kembali ke kiri setelah ditutup.',
    });
  } else if (!ctx.isMobile) {
    steps.push({
      id: 'move',
      tourTargetId: 'drag',
      title: 'Geser & Ringkaskan Panel',
      description:
        'Tarik bagian atas untuk memindahkan panel, gunakan tombol sudut untuk berpindah cepat, atau klik — (Alt+M) agar jadi strip ringkas.',
    });
  } else {
    steps.push({
      id: 'mobile-bar',
      tourTargetId: 'mobile-min',
      title: 'Bar Ringkas & Detail Tugas',
      description:
        'Tutup detail ini kapan saja agar layar web lega. Anda dapat mengetuk Detail di bar atas/bawah untuk membaca tugas kembali.',
    });
  }

  if (ctx.hasContext) {
    steps.push({
      id: 'context',
      tourTargetId: 'ctx',
      title: 'Konteks Awal Tugas',
      description:
        'Skenario latar belakang tugas selalu tersedia di sini dan dapat dilipat atau dibuka ulang kapan saja.',
    });
  }

  if (ctx.demoAccountEnabled) {
    steps.push({
      id: 'demo',
      tourTargetId: 'demo',
      title: 'Akun Demo Siap Pakai',
      description:
        'Klik ikon kunci untuk menyalin email & sandi uji coba, atau klik Isi Otomatis saat berada di halaman login.',
    });
  }

  if (ctx.hasHint) {
    steps.push({
      id: 'hint',
      tourTargetId: 'hint',
      title: 'Tombol Petunjuk',
      description:
        'Klik Petunjuk bila Anda ragu atau butuh bantuan. Jika tersedia, lokasi tombol tujuan juga akan disorot di halaman.',
    });
  }

  steps.push({
    id: 'pin',
    tourTargetId: 'pin',
    title: 'Tandai Kendala',
    description:
      'Klik Tandai kapan pun Anda menemui bagian yang membingungkan agar momen tersebut langsung tercatat untuk peneliti.',
  });

  if (ctx.isManualSuccess) {
    steps.push({
      id: 'done',
      tourTargetId: 'done',
      title: 'Tombol Selesai',
      description:
        'Klik Selesai begitu Anda merasa sudah menuntaskan instruksi pada tugas ini.',
    });
  }

  steps.push({
    id: 'skip',
    tourTargetId: 'skip',
    title: 'Lewati Tugas',
    description:
      'Merasa buntu? Klik Lewati (2x klik untuk konfirmasi) untuk melanjutkan ke tugas berikutnya tanpa kendala.',
  });

  return steps;
}

export function hasSeenWebTour(): boolean {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(WEB_TOUR_STORAGE_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage access errors
  }
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(WEB_TOUR_STORAGE_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage access errors
  }
  return false;
}

export function markWebTourSeen(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEB_TOUR_STORAGE_KEY, '1');
    }
  } catch {
    // ignore
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(WEB_TOUR_STORAGE_KEY, '1');
    }
  } catch {
    // ignore
  }
}
