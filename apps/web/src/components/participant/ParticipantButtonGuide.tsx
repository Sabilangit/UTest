import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  HelpCircle,
  KeyRound,
  Lightbulb,
  PanelLeft,
  Pin,
  RotateCcw,
  SkipForward,
  Sparkles,
} from 'lucide-react';

export const WELCOME_GUIDE_STORAGE_KEY = '__utest_welcome_guide_seen_v1';
export const PROTO_TOUR_STORAGE_KEY = '__utest_proto_tour_seen_v1';

export type GuideButtonKey =
  | 'layout'
  | 'context'
  | 'demo'
  | 'hint'
  | 'pin'
  | 'reset'
  | 'done'
  | 'skip';

export interface ButtonGuideCapabilities {
  targetType: 'web' | 'prototype';
  demoAccountEnabled?: boolean;
  hasAnyHint?: boolean;
  hasManualMission?: boolean;
  hasContextText?: boolean;
}

export interface ButtonGuideItem {
  id: GuideButtonKey;
  label: string;
  title: string;
  description: string;
  shortcut?: string;
}

export function buildParticipantButtonGuideItems(
  caps: ButtonGuideCapabilities,
): ButtonGuideItem[] {
  const items: ButtonGuideItem[] = [];
  const showContext = caps.hasContextText !== false;
  const showHint = caps.hasAnyHint !== false;
  const showDemo = Boolean(caps.demoAccountEnabled);
  const showDone = Boolean(caps.hasManualMission);

  if (caps.targetType === 'web') {
    items.push({
      id: 'layout',
      label: 'Mengambang',
      title: 'Panel Kiri & Auto-Ringkas',
      description:
        'Di layar lebar, panel menempel di kiri atau bisa dilepas jadi mengambang. Saat pop-up atau tab mengambang web muncul di kiri, panel otomatis meringkas jadi strip lalu kembali ke kiri saat ditutup.',
    });
  } else {
    items.push({
      id: 'reset',
      label: 'Ulang layar',
      title: 'Ulang Layar Awal',
      description:
        'Kembali ke layar awal tugas kapan saja bila Anda salah tekan atau ingin mengulang dari awal.',
      shortcut: 'R',
    });
  }

  if (showContext) {
    items.push({
      id: 'context',
      label: 'Konteks Awal',
      title: 'Konteks Awal Tugas',
      description:
        'Latar belakang skenario selalu tersedia di bagian atas panel dan bisa dilipat atau dibuka ulang kapan saja.',
    });
  }

  if (showDemo) {
    items.push({
      id: 'demo',
      label: 'Akun Demo',
      title: 'Akun Demo Siap Pakai',
      description:
        caps.targetType === 'web'
          ? 'Lihat, salin, atau isi otomatis email & sandi uji coba tanpa mengetik manual.'
          : 'Lihat dan salin email & sandi uji coba yang disiapkan peneliti.',
    });
  }

  if (showHint) {
    items.push({
      id: 'hint',
      label: 'Petunjuk',
      title: 'Petunjuk & Sorotan',
      description:
        'Klik Petunjuk saat ragu atau bingung. Jika tersedia, area tombol tujuan akan ikut disorot.',
      shortcut: caps.targetType === 'prototype' ? 'H' : undefined,
    });
  }

  items.push({
    id: 'pin',
    label: 'Tandai',
    title: 'Tandai Kendala',
    description:
      'Klik Tandai kapan pun Anda menemukan bagian yang membingungkan agar langsung tercatat untuk peneliti.',
  });

  if (showDone) {
    items.push({
      id: 'done',
      label: 'Selesai',
      title: 'Konfirmasi Selesai',
      description:
        'Untuk tugas manual, klik Selesai begitu Anda merasa instruksi sudah tuntas dikerjakan.',
    });
  }

  items.push({
    id: 'skip',
    label: 'Lewati',
    title: 'Lewati Tugas',
    description:
      'Jika benar-benar buntu, klik Lewati (2x klik untuk konfirmasi) agar langsung lanjut ke tugas berikutnya.',
  });

  return items;
}

function readStorageFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(key) === '1') return true;
  } catch {
    // ignore storage errors
  }
  try {
    if (window.sessionStorage.getItem(key) === '1') return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

function writeStorageFlag(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // ignore
  }
}

export function hasSeenWelcomeGuide(): boolean {
  return readStorageFlag(WELCOME_GUIDE_STORAGE_KEY);
}

export function markWelcomeGuideSeen(): void {
  writeStorageFlag(WELCOME_GUIDE_STORAGE_KEY);
}

export function hasSeenProtoTour(): boolean {
  return readStorageFlag(PROTO_TOUR_STORAGE_KEY);
}

export function markProtoTourSeen(): void {
  writeStorageFlag(PROTO_TOUR_STORAGE_KEY);
}

function GuideItemIcon({ id, className }: { id: GuideButtonKey; className?: string }) {
  const cls = className ?? 'w-3.5 h-3.5';
  switch (id) {
    case 'layout':
      return <PanelLeft className={cls} aria-hidden="true" />;
    case 'context':
      return <ChevronUp className={cls} aria-hidden="true" />;
    case 'demo':
      return <KeyRound className={cls} aria-hidden="true" />;
    case 'hint':
      return <Lightbulb className={cls} aria-hidden="true" />;
    case 'pin':
      return <Pin className={cls} aria-hidden="true" />;
    case 'reset':
      return <RotateCcw className={cls} aria-hidden="true" />;
    case 'done':
      return <Check className={cls} aria-hidden="true" />;
    case 'skip':
      return <SkipForward className={cls} aria-hidden="true" />;
  }
}

interface WelcomeButtonGuideCardProps extends ButtonGuideCapabilities {
  studyTitle: string;
  missionCount: number;
  variant: 'desktop-pane' | 'mobile-inline';
}

/**
 * Interactive button-function guide shown when a respondent opens a study link.
 * Highlights each real control on a miniature task panel so first-time users
 * understand what every button does before Task 1 starts.
 */
export function WelcomeButtonGuideCard({
  studyTitle,
  missionCount,
  targetType,
  demoAccountEnabled,
  hasAnyHint,
  hasManualMission,
  hasContextText,
  variant,
}: WelcomeButtonGuideCardProps) {
  const items = useMemo(
    () =>
      buildParticipantButtonGuideItems({
        targetType,
        demoAccountEnabled,
        hasAnyHint,
        hasManualMission,
        hasContextText,
      }),
    [targetType, demoAccountEnabled, hasAnyHint, hasManualMission, hasContextText],
  );

  const [stepIdx, setStepIdx] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(true);

  useEffect(() => {
    const seen = hasSeenWelcomeGuide();
    if (seen) {
      setCompleted(true);
      setMobileOpen(false);
    }
  }, []);

  const safeIdx = Math.min(stepIdx, Math.max(0, items.length - 1));
  const activeItem = items[safeIdx] ?? items[0];

  const handleSelectStep = (idx: number) => {
    setStepIdx(idx);
    setCompleted(false);
  };

  const handleNext = () => {
    if (safeIdx + 1 < items.length) {
      setStepIdx(safeIdx + 1);
    } else {
      markWelcomeGuideSeen();
      setCompleted(true);
      if (variant === 'mobile-inline') {
        setMobileOpen(false);
      }
    }
  };

  const handleSkip = () => {
    markWelcomeGuideSeen();
    setCompleted(true);
    if (variant === 'mobile-inline') {
      setMobileOpen(false);
    }
  };

  const highlightRing = (key: GuideButtonKey) =>
    !completed && activeItem?.id === key
      ? 'ring-2 ring-mz-accent ring-offset-2 ring-offset-mz-surface border-mz-accent text-mz-accent bg-mz-accent-soft'
      : '';

  if (variant === 'mobile-inline') {
    return (
      <section
        aria-label="Panduan fungsi tombol panel tugas"
        className="md:hidden rounded-xl border border-mz-border bg-mz-surface overflow-hidden"
      >
        <button
          type="button"
          onClick={() => {
            setMobileOpen((v) => !v);
            if (!mobileOpen) setCompleted(false);
          }}
          aria-expanded={mobileOpen}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-mz-tile/60 hover:bg-mz-tile cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-mz-ink">
            <HelpCircle className="w-3.5 h-3.5 text-mz-accent shrink-0" aria-hidden="true" />
            <span>Kenali Fungsi Tombol Tes</span>
            {!completed && (
              <span className="px-1.5 py-0.5 rounded-full bg-mz-accent text-white text-[10px] font-semibold">
                Baru
              </span>
            )}
          </span>
          {mobileOpen ? (
            <ChevronUp className="w-3.5 h-3.5 text-mz-muted shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-mz-muted shrink-0" aria-hidden="true" />
          )}
        </button>

        {mobileOpen && activeItem && (
          <div className="p-3.5 space-y-3 border-t border-mz-border">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Daftar tombol">
              {items.map((item, idx) => {
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => handleSelectStep(idx)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-mz-accent text-white border-mz-accent'
                        : 'bg-mz-canvas text-mz-muted border-mz-border hover:text-mz-ink'
                    }`}
                  >
                    <GuideItemIcon id={item.id} className="w-3 h-3" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg bg-mz-canvas border border-mz-border p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-mz-ink">{activeItem.title}</span>
                <span className="text-[10.5px] font-medium text-mz-muted tabular-nums">
                  {safeIdx + 1}/{items.length}
                </span>
              </div>
              <p className="text-[11.5px] text-mz-muted leading-relaxed">
                {activeItem.description}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSkip}
                className="text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
              >
                Tutup panduan
              </button>
              <div className="flex items-center gap-1.5">
                {safeIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSelectStep(safeIdx - 1)}
                    className="px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink hover:bg-mz-tile cursor-pointer"
                  >
                    Sebelumnya
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNext}
                  className="px-2.5 py-1 rounded-lg bg-mz-accent hover:bg-mz-accent-hover text-white text-[11px] font-semibold cursor-pointer"
                >
                  {safeIdx === items.length - 1 ? 'Mengerti' : 'Lanjut'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="w-full max-w-md space-y-4">
      {/* Study Header Summary */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-mz-ink truncate">{studyTitle}</p>
          <p className="text-xs text-mz-muted tabular-nums">
            {targetType === 'prototype' ? 'Prototype Interaktif' : 'Website Live'} · {missionCount}{' '}
            Task
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-mz-surface border border-mz-border text-[11px] font-semibold text-mz-ink shrink-0">
          <Sparkles className="w-3 h-3 text-mz-accent" aria-hidden="true" />
          Panduan Tombol
        </span>
      </div>

      {/* Interactive Miniature Task Panel */}
      <div className="bg-mz-surface border border-mz-border rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.06)] overflow-hidden">
        <div className="h-1 bg-mz-tile">
          <div
            className="h-full bg-mz-accent transition-all duration-300"
            style={{ width: `${Math.round(((safeIdx + 1) / Math.max(1, items.length)) * 100)}%` }}
          />
        </div>

        {/* Miniature Header */}
        <div className="px-4 py-3 border-b border-mz-border flex items-center justify-between gap-2">
          <span className="px-2 py-0.5 rounded-full bg-mz-accent-soft border border-mz-accent-border text-mz-accent text-[10.5px] font-semibold tabular-nums">
            Task 1/{missionCount}
          </span>
          <div className="flex items-center gap-1.5">
            {demoAccountEnabled && (
              <button
                type="button"
                onClick={() => {
                  const idx = items.findIndex((i) => i.id === 'demo');
                  if (idx >= 0) handleSelectStep(idx);
                }}
                title="Akun Demo"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer transition-all ${highlightRing('demo')}`}
              >
                <KeyRound className="w-3 h-3" aria-hidden="true" />
                <span>Demo</span>
              </button>
            )}
            {targetType === 'web' ? (
              <button
                type="button"
                onClick={() => {
                  const idx = items.findIndex((i) => i.id === 'layout');
                  if (idx >= 0) handleSelectStep(idx);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer transition-all ${highlightRing('layout')}`}
              >
                <PanelLeft className="w-3 h-3" aria-hidden="true" />
                <span>Mengambang</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const idx = items.findIndex((i) => i.id === 'reset');
                  if (idx >= 0) handleSelectStep(idx);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer transition-all ${highlightRing('reset')}`}
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Ulang layar</span>
              </button>
            )}
          </div>
        </div>

        {/* Miniature Body */}
        <div className="p-4 space-y-3">
          {hasContextText !== false && (
            <button
              type="button"
              onClick={() => {
                const idx = items.findIndex((i) => i.id === 'context');
                if (idx >= 0) handleSelectStep(idx);
              }}
              className={`w-full text-left rounded-lg border border-mz-border border-l-[3px] border-l-mz-accent bg-mz-canvas/80 px-3 py-2 cursor-pointer transition-all ${highlightRing('context')}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-mz-muted">
                  Konteks Awal
                </span>
                <span className="inline-flex items-center gap-0.5 text-[10.5px] text-mz-muted">
                  Tutup <ChevronUp className="w-3 h-3" aria-hidden="true" />
                </span>
              </div>
              <p className="text-[11.5px] text-mz-muted mt-1">
                Skenario singkat tugas tampil di sini.
              </p>
            </button>
          )}

          <p className="text-xs text-mz-ink leading-relaxed">
            Klik tombol mana pun pada pratinjau panel ini untuk melihat fungsinya sebelum tes
            dimulai.
          </p>
        </div>

        {/* Miniature Footer Actions */}
        <div className="px-4 py-3 border-t border-mz-border bg-mz-canvas/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {hasManualMission && (
              <button
                type="button"
                onClick={() => {
                  const idx = items.findIndex((i) => i.id === 'done');
                  if (idx >= 0) handleSelectStep(idx);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mz-accent text-white text-[11px] font-semibold cursor-pointer transition-all ${
                  !completed && activeItem?.id === 'done'
                    ? 'ring-2 ring-mz-accent ring-offset-2 ring-offset-mz-surface'
                    : ''
                }`}
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                Selesai
              </button>
            )}
            {hasAnyHint !== false && (
              <button
                type="button"
                onClick={() => {
                  const idx = items.findIndex((i) => i.id === 'hint');
                  if (idx >= 0) handleSelectStep(idx);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink hover:bg-mz-tile cursor-pointer transition-all ${highlightRing('hint')}`}
              >
                <Lightbulb className="w-3 h-3" aria-hidden="true" />
                Petunjuk
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const idx = items.findIndex((i) => i.id === 'pin');
                if (idx >= 0) handleSelectStep(idx);
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink hover:bg-mz-tile cursor-pointer transition-all ${highlightRing('pin')}`}
            >
              <Pin className="w-3 h-3" aria-hidden="true" />
              Tandai
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              const idx = items.findIndex((i) => i.id === 'skip');
              if (idx >= 0) handleSelectStep(idx);
            }}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer transition-all ${highlightRing('skip')}`}
          >
            Lewati
          </button>
        </div>
      </div>

      {/* Interactive Step Explanation Card */}
      {activeItem && (
        <div
          aria-live="polite"
          className="bg-mz-surface border border-mz-border rounded-2xl p-4 shadow-xs space-y-3"
        >
          {completed ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-mz-ink">Panduan tombol siap!</p>
                  <p className="text-[11px] text-mz-muted">
                    Klik tombol di pratinjau atas atau ikon <strong className="text-mz-ink">?</strong>{' '}
                    saat tes kapan saja.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStepIdx(0);
                  setCompleted(false);
                }}
                className="text-[11px] font-semibold text-mz-accent hover:underline cursor-pointer shrink-0"
              >
                Lihat ulang
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-mz-accent bg-mz-accent-soft border border-mz-accent-border px-2 py-0.5 rounded-full tabular-nums">
                  <GuideItemIcon id={activeItem.id} className="w-3 h-3" />
                  Langkah {safeIdx + 1}/{items.length}
                </span>
                <button
                  type="button"
                  onClick={handleSkip}
                  className="text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
                >
                  Lewati panduan
                </button>
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-mz-ink">{activeItem.title}</h2>
                  {activeItem.shortcut && (
                    <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border font-mono text-[10px] text-mz-ink">
                      {activeItem.shortcut}
                    </kbd>
                  )}
                </div>
                <p className="text-xs text-mz-muted leading-relaxed">{activeItem.description}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1" aria-hidden="true">
                  {items.map((item, idx) => (
                    <span
                      key={item.id}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === safeIdx ? 'w-4 bg-mz-accent' : 'w-1.5 bg-mz-border-strong'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {safeIdx > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSelectStep(safeIdx - 1)}
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-xs font-medium text-mz-ink hover:bg-mz-tile cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Sebelumnya
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-0.5 px-3 py-1 rounded-lg bg-mz-accent hover:bg-mz-accent-hover text-white text-xs font-semibold cursor-pointer"
                  >
                    {safeIdx === items.length - 1 ? 'Mengerti' : 'Lanjut'}
                    {safeIdx < items.length - 1 && (
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface PrototypePanelTourCardProps {
  items: ButtonGuideItem[];
  stepIndex: number;
  onStepChange: (idx: number) => void;
  onClose: () => void;
}

export function PrototypePanelTourCard({
  items,
  stepIndex,
  onStepChange,
  onClose,
}: PrototypePanelTourCardProps) {
  const safeIdx = Math.min(stepIndex, Math.max(0, items.length - 1));
  const step = items[safeIdx];
  if (!step) return null;

  return (
    <div
      role="dialog"
      aria-label="Panduan fungsi tombol prototype"
      className="rounded-xl border border-mz-accent-border bg-mz-accent-soft/45 dark:bg-mz-accent/10 p-3.5 space-y-2 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-mz-accent-soft border border-mz-accent-border text-[10.5px] font-semibold text-mz-accent tabular-nums">
          <HelpCircle className="w-3 h-3" aria-hidden="true" />
          Panduan {safeIdx + 1}/{items.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] font-medium text-mz-muted hover:text-mz-ink cursor-pointer"
        >
          Tutup
        </button>
      </div>
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold text-mz-ink">{step.title}</p>
          {step.shortcut && (
            <kbd className="px-1.5 py-0.5 rounded bg-mz-surface border border-mz-border font-mono text-[10px] text-mz-ink">
              {step.shortcut}
            </kbd>
          )}
        </div>
        <p className="text-[11.5px] text-mz-muted leading-relaxed">{step.description}</p>
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1" aria-hidden="true">
          {items.map((item, idx) => (
            <span
              key={item.id}
              className={`h-1.5 rounded-full transition-all ${
                idx === safeIdx ? 'w-3.5 bg-mz-accent' : 'w-1.5 bg-mz-border-strong'
              }`}
            />
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {safeIdx > 0 && (
            <button
              type="button"
              onClick={() => onStepChange(safeIdx - 1)}
              className="px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink hover:bg-mz-tile cursor-pointer"
            >
              Sebelumnya
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (safeIdx + 1 < items.length) {
                onStepChange(safeIdx + 1);
              } else {
                onClose();
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-mz-accent hover:bg-mz-accent-hover text-white text-[11px] font-semibold cursor-pointer"
          >
            {safeIdx === items.length - 1 ? 'Mengerti' : 'Lanjut'}
          </button>
        </div>
      </div>
    </div>
  );
}
