import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  MousePointerClick,
  PanelLeft,
  Pin,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Button } from '../ui/index.js';

interface WarmupSandboxCardProps {
  studyTitle: string;
  targetType: 'web' | 'prototype';
  missionCount: number;
  onContinue: () => void;
}

/**
 * Optional interactive 5-second practice card shown right before Task 1.
 * Lets first-time respondents try the Mission Bar (Konteks Awal, Hint, Selesai)
 * in an isolated sandbox without contaminating Task 1 duration or click metrics.
 */
export function WarmupSandboxCard({
  studyTitle,
  targetType,
  missionCount,
  onContinue,
}: WarmupSandboxCardProps) {
  const [contextOpen, setContextOpen] = useState(true);
  const [hintOpened, setHintOpened] = useState(false);
  const [pinTried, setPinTried] = useState(false);
  const [clickedTarget, setClickedTarget] = useState(false);

  return (
    <main
      id="main-content"
      className="min-h-dvh mz-workspace bg-mz-canvas mz-dot-grid flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-2xl bg-mz-surface border border-mz-border rounded-2xl shadow-[0_16px_44px_rgba(15,23,42,0.08)] overflow-hidden mz-tab-enter">
        {/* Top Banner */}
        <div className="px-6 py-4 bg-mz-tile/70 border-b border-mz-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-mz-accent text-white text-[11px] font-semibold">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              Latihan 5 Detik
            </span>
            <span className="text-xs font-medium text-mz-muted truncate max-w-[260px]">
              {studyTitle}
            </span>
          </div>
          <button
            type="button"
            onClick={onContinue}
            className="text-xs font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
          >
            Lewati Latihan →
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-xl font-bold text-mz-ink tracking-tight">
              Kenali Panel Panduan Sebelum Task 1
            </h1>
            <p className="text-xs sm:text-sm text-mz-muted">
              Latihan ini <strong>tidak dicatat</strong> ke hasil tes Anda. Coba panel panduan di bawah lalu klik tombol latihan.
            </p>
          </div>

          {/* Interactive Miniature Mission Bar Sandbox */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
            {/* Miniature Mission Bar */}
            <div className="md:col-span-6 rounded-xl border border-mz-border bg-mz-surface shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-1 bg-mz-tile">
                  <div
                    className={`h-full transition-all duration-300 ${
                      clickedTarget ? 'w-full bg-emerald-500' : 'w-1/2 bg-mz-accent'
                    }`}
                  />
                </div>
                <div className="px-3.5 py-2.5 border-b border-mz-border flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-mz-accent text-white text-[10px] font-semibold">
                    Contoh · Task 0/{missionCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-mz-muted">
                    {targetType === 'prototype' ? (
                      <>
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        Panel Samping
                      </>
                    ) : (
                      <>
                        <PanelLeft className="w-3 h-3" aria-hidden="true" />
                        Mission Bar · Auto-Ringkas
                      </>
                    )}
                  </span>
                </div>
                <div className="p-3.5 space-y-2.5">
                  <div className="rounded-lg border border-mz-border border-l-[3px] border-l-mz-accent bg-mz-canvas/80 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-mz-muted">
                        Konteks Awal
                      </span>
                      <button
                        type="button"
                        onClick={() => setContextOpen((v) => !v)}
                        className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
                      >
                        {contextOpen ? (
                          <>
                            Tutup <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          </>
                        ) : (
                          <>
                            Buka <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                    {contextOpen && (
                      <p className="text-[11.5px] text-mz-muted mt-1 leading-relaxed">
                        Skenario latar belakang tugas selalu tampil di sini dan bisa dilipat kapan saja.
                      </p>
                    )}
                  </div>

                  <p className="text-xs font-medium text-mz-ink leading-relaxed">
                    Coba klik <strong>Tombol Latihan</strong> di sebelah kanan untuk menyelesaikan pemanasan.
                  </p>

                  {hintOpened && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 mz-pop-enter">
                      <strong>Petunjuk:</strong> Tombol berwarna biru ada di kotak latihan sebelah kanan.
                    </div>
                  )}

                  {pinTried && (
                    <div className="rounded-lg border border-violet-200 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/15 px-2.5 py-2 text-[11px] text-violet-900 dark:text-violet-200 mz-pop-enter">
                      <strong>Tandai Kendala:</strong> Saat tes berlangsung, tombol ini mencatat bagian yang membingungkan ke peneliti.
                    </div>
                  )}
                </div>
              </div>

              <div className="px-3.5 py-2.5 border-t border-mz-border bg-mz-canvas/50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHintOpened((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      hintOpened
                        ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-300'
                        : 'bg-mz-surface border-mz-border text-mz-ink hover:bg-mz-tile'
                    }`}
                  >
                    <HelpCircle className="w-3 h-3" aria-hidden="true" />
                    {hintOpened ? 'Tutup Petunjuk' : 'Coba Petunjuk'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinTried((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      pinTried
                        ? 'bg-violet-50 border-violet-300 text-violet-800 dark:bg-violet-500/15 dark:border-violet-500/40 dark:text-violet-300'
                        : 'bg-mz-surface border-mz-border text-mz-ink hover:bg-mz-tile'
                    }`}
                  >
                    <Pin className="w-3 h-3" aria-hidden="true" />
                    Tandai
                  </button>
                </div>
                <span className="text-[10.5px] text-mz-muted">
                  {clickedTarget ? '✓ Siap!' : '1 langkah'}
                </span>
              </div>
            </div>

            {/* Practice Target Canvas */}
            <div className="md:col-span-6 rounded-xl border border-dashed border-mz-border bg-mz-canvas/70 p-5 flex flex-col items-center justify-center text-center gap-3.5">
              {!clickedTarget ? (
                <>
                  <div className="w-11 h-11 rounded-2xl bg-mz-accent-soft border border-mz-accent-border text-mz-accent flex items-center justify-center">
                    <MousePointerClick className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-mz-ink">Area Layar Latihan</div>
                    <p className="text-[11.5px] text-mz-muted">
                      Klik tombol di bawah seperti saat mengerjakan tugas sesungguhnya.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setClickedTarget(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-mz-accent hover:bg-mz-accent-hover text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors utest-pressable"
                  >
                    <MousePointerClick className="w-3.5 h-3.5" aria-hidden="true" />
                    Klik Tombol Latihan Ini
                  </button>
                </>
              ) : (
                <div className="space-y-2.5 mz-pop-enter">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center mx-auto">
                    <svg viewBox="0 0 24 24" className="w-6 h-6 text-emerald-600 dark:text-emerald-400" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="mz-check-draw"
                      />
                    </svg>
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      Bagus! Anda sudah siap.
                    </div>
                    <p className="text-xs text-mz-muted">
                      Saat tugas selesai, centang hijau akan muncul otomatis seperti ini.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Action Footer */}
          <div className="pt-2 border-t border-mz-border flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-mz-muted">
              Timer Task 1 baru berjalan setelah Anda masuk ke layar tes.
            </span>
            <Button
              type="button"
              variant="primary"
              onClick={onContinue}
              className="bg-mz-accent hover:bg-mz-accent-hover text-white border-transparent"
            >
              <span>{clickedTarget ? 'Mulai Task 1 Sekarang' : 'Lanjut ke Task 1'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}
