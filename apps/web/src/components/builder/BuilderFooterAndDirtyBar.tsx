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
      <div className="mt-8 pt-4 border-t border-zinc-200 flex items-center justify-between">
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
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] sm:w-auto justify-between bg-zinc-900/95 backdrop-blur-sm border border-zinc-800 text-white rounded-lg px-4 py-2.5 flex items-center gap-4 text-xs shadow-lg utest-scale-in"
        >
          <div className="flex items-center gap-2">
            <span>Ada perubahan belum disimpan</span>
            {showShortcutHint && (
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] font-mono bg-zinc-800 text-zinc-300 border border-zinc-700 rounded">
                Ctrl+S
              </kbd>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDiscard}
              className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="px-3 py-1 rounded bg-white text-zinc-900 font-medium hover:bg-zinc-100 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
