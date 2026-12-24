import { useEffect } from 'react';
import type {
  PrototypeActionType,
  PrototypeHotspotDto,
  PrototypeScreenDto,
} from '@utest/shared';
import { CheckCircle2, ExternalLink, Trash2, X } from 'lucide-react';

interface BrokenHotspotsModalProps {
  open: boolean;
  onClose: () => void;
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
  onJumpToScreen: (screenId: string) => void;
  onUpdateHotspot: (
    hotspotId: string,
    patch: Partial<Pick<PrototypeHotspotDto, 'actionType' | 'targetScreenId'>>,
  ) => Promise<void>;
  onDeleteHotspot: (hotspotId: string) => Promise<void>;
}

export function BrokenHotspotsModal({
  open,
  onClose,
  screens,
  hotspots,
  onJumpToScreen,
  onUpdateHotspot,
  onDeleteHotspot,
}: BrokenHotspotsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const screenById = new Map(screens.map((s) => [s.id, s]));
  const brokenHotspots = hotspots
    .filter((hs) => {
      if (
        hs.actionType !== 'navigate' &&
        hs.actionType !== 'overlay' &&
        hs.actionType !== 'swap_overlay'
      ) {
        return false;
      }
      if (!screenById.has(hs.screenId)) return false;
      const missingTarget = !hs.targetScreenId || !screenById.has(hs.targetScreenId);
      const isSelfLoop = hs.targetScreenId === hs.screenId;
      return missingTarget || isSelfLoop;
    })
    .sort((a, b) => {
      const sa = screenById.get(a.screenId)?.orderIndex ?? 0;
      const sb = screenById.get(b.screenId)?.orderIndex ?? 0;
      return sa - sb;
    });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="broken-hotspots-title"
        className="w-full max-w-2xl bg-ios-surface border border-ios-sep rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-ios-sep flex items-center justify-between gap-2">
          <div>
            <h2
              id="broken-hotspots-title"
              className="text-sm font-semibold text-ios-ink tabular-nums"
            >
              Perbaiki Hotspot Tanpa Tujuan ({brokenHotspots.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 rounded-lg text-ios-secondary hover:text-ios-ink hover:bg-ios-fill cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-ios-sep">
          {brokenHotspots.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-medium text-ios-ink">Semua hotspot sudah terhubung</p>
            </div>
          ) : (
            brokenHotspots.map((hs) => {
              const origin = screenById.get(hs.screenId)!;
              return (
                <div
                  key={hs.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5 text-xs"
                >
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="font-medium text-ios-ink truncate">
                      {hs.label || 'Hotspot'}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToScreen(origin.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-ios-secondary hover:text-ios-ink cursor-pointer tabular-nums"
                      >
                        {origin.orderIndex}. {origin.name}
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                      {hs.targetScreenId === hs.screenId ? (
                        <span className="text-amber-700 dark:text-amber-300">
                          · Self-loop (ke screen sendiri)
                        </span>
                      ) : hs.targetFigmaNodeId ? (
                        <span className="text-amber-700 dark:text-amber-300 font-mono text-[10px]">
                          · Target Figma {hs.targetFigmaNodeId} belum terimpor
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300">
                          · Tujuan kosong
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
                    <select
                      aria-label="Aksi hotspot"
                      value={hs.actionType}
                      onChange={(e) => {
                        const nextAction = e.target.value as PrototypeActionType;
                        void onUpdateHotspot(hs.id, {
                          actionType: nextAction,
                          targetScreenId:
                            nextAction === 'back' || nextAction === 'close_overlay'
                              ? null
                              : hs.targetScreenId,
                        });
                      }}
                      className="px-2 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
                    >
                      <option value="navigate">Pindah Screen</option>
                      <option value="overlay">Buka Overlay</option>
                      <option value="swap_overlay">Ganti Overlay (Swap)</option>
                      <option value="back">Back</option>
                      <option value="close_overlay">Tutup Overlay</option>
                    </select>

                    <select
                      aria-label="Pilih screen tujuan"
                      value=""
                      onChange={(e) => {
                        if (!e.target.value) return;
                        void onUpdateHotspot(hs.id, { targetScreenId: e.target.value });
                      }}
                      className="px-2 py-1.5 border border-amber-500 rounded-lg bg-ios-surface text-ios-ink max-w-[180px]"
                    >
                      <option value="">Pilih tujuan...</option>
                      {screens
                        .filter((s) => s.id !== hs.screenId)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.orderIndex}. {s.name}
                          </option>
                        ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => void onDeleteHotspot(hs.id)}
                      aria-label="Hapus hotspot"
                      className="p-1.5 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-ios-sep bg-ios-fill-secondary flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl bg-ios-primary text-ios-primary-fg text-xs font-medium hover:bg-ios-primary-hover cursor-pointer utest-pressable"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
