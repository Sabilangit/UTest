import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '../ui/index.js';

interface BuilderFooterAndDirtyBarProps {
  step: 1 | 2 | 3 | 4;
  onSelectStep: (step: 1 | 2 | 3 | 4) => void;
  anyDirty: boolean;
  saving: boolean;
  showShortcutHint?: boolean;
  onDiscard: () => void;
  onSave: () => void;
}

export function BuilderFooterAndDirtyBar({
  step,
  onSelectStep,
  anyDirty,
  saving,
  showShortcutHint = false,
  onDiscard,
  onSave,
}: BuilderFooterAndDirtyBarProps) {
  return (
    <>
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

      {anyDirty && (
        <div
          role="region"
          aria-label="Perubahan belum disimpan"
          className="ios-dirty-bar fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto justify-between bg-zinc-900 dark:bg-zinc-100 border border-zinc-800 dark:border-zinc-200 text-white dark:text-zinc-900 rounded-2xl px-4 py-2.5 flex items-center gap-4 text-xs shadow-[var(--ios-shadow-sheet)]"
        >
          <div className="flex items-center gap-2">
            <span className="font-medium">Ada perubahan belum disimpan</span>
            {showShortcutHint && (
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono bg-zinc-800 dark:bg-zinc-200 text-zinc-200 dark:text-zinc-800 border border-zinc-700 dark:border-zinc-300 rounded-md">
                Ctrl+S
              </kbd>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDiscard}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 dark:bg-zinc-200 hover:bg-zinc-700 dark:hover:bg-zinc-300 text-zinc-100 dark:text-zinc-900 utest-pressable cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white font-semibold hover:opacity-90 disabled:opacity-50 utest-pressable cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
