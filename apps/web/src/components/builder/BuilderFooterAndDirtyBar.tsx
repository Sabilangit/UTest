import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '../ui/index.js';

interface BuilderFooterAndDirtyBarProps {
  step: 1 | 2 | 3 | 4;
  onSelectStep: (step: 1 | 2 | 3 | 4) => void;
  anyDirty: boolean;
  saving: boolean;
  showShortcutHint?: boolean;
  hideStepNav?: boolean;
  onDiscard: () => void;
  onSave: () => void;
}

export function BuilderFooterAndDirtyBar({
  step,
  onSelectStep,
  anyDirty,
  saving,
  showShortcutHint = false,
  hideStepNav = false,
  onDiscard,
  onSave,
}: BuilderFooterAndDirtyBarProps) {
  return (
    <>
      {!hideStepNav && (
        <div className="mt-8 pt-4 border-t border-ios-sep flex items-center justify-between">
          <div>
            {step > 1 && (
              <Button
                variant="secondary"
                size="sm"
                className="py-2"
                onClick={() => onSelectStep((step - 1) as 1 | 2 | 3 | 4)}
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Sebelumnya
              </Button>
            )}
          </div>
          <div>
            {step < 4 && (
              <Button
                variant="primary"
                size="sm"
                className="py-2"
                onClick={() => onSelectStep((step + 1) as 1 | 2 | 3 | 4)}
              >
                Lanjut
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      )}

      {anyDirty && (
        <div
          role="region"
          aria-label="Perubahan belum disimpan"
          className="ios-dirty-bar fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto justify-between bg-[#111827] dark:bg-zinc-100 border border-white/10 dark:border-zinc-200 text-white dark:text-zinc-900 rounded-xl px-4 py-2.5 flex items-center gap-4 text-xs shadow-[var(--ios-shadow-sheet)]"
        >
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            <span className="font-medium">Ada perubahan belum disimpan</span>
            {showShortcutHint && (
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono bg-white/10 dark:bg-zinc-200 text-zinc-200 dark:text-zinc-800 border border-white/15 dark:border-zinc-300 rounded">
                Ctrl+S
              </kbd>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDiscard}
              className="px-3 py-1.5 rounded-lg bg-white/10 dark:bg-zinc-200 hover:bg-white/20 dark:hover:bg-zinc-300 text-white dark:text-zinc-900 utest-pressable cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-[#0068FF] hover:bg-[#0055D4] text-white font-semibold disabled:opacity-50 utest-pressable cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
