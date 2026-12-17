import { useEffect, useRef, useState } from 'react';
import type {
  PrototypeActionType,
  PrototypeHotspotDto,
  PrototypeOverlayPosition,
  PrototypeScreenDto,
  PrototypeTransitionType,
} from '@utest/shared';
import { Crosshair, MousePointer, PlusSquare, Trash2, X } from 'lucide-react';

export type CanvasPickMode =
  | null
  | { type: 'target_hotspot' }
  | { type: 'guardrail_hotspot' }
  | { type: 'visual_hint' };

interface PrototypeCanvasEditorProps {
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
  activeScreenId: string | null;
  onSelectScreen: (screenId: string) => void;
  pickMode?: CanvasPickMode;
  onPickHotspot?: (hotspot: PrototypeHotspotDto) => void;
  onCancelPick?: () => void;
  highlightedHotspotIds?: string[];
  onCreateHotspot: (input: {
    screenId: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    actionType: PrototypeActionType;
    targetScreenId: string | null;
    label: string;
  }) => Promise<void>;
  onUpdateHotspot: (
    hotspotId: string,
    patch: Partial<
      Pick<
        PrototypeHotspotDto,
        'label' | 'actionType' | 'targetScreenId' | 'transitionType' | 'overlayPosition'
      >
    >,
  ) => Promise<void>;
  onDeleteHotspot: (hotspotId: string) => Promise<void>;
}

export function PrototypeCanvasEditor({
  screens,
  hotspots,
  activeScreenId,
  onSelectScreen,
  pickMode = null,
  onPickHotspot,
  onCancelPick,
  highlightedHotspotIds = [],
  onCreateHotspot,
  onUpdateHotspot,
  onDeleteHotspot,
}: PrototypeCanvasEditorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);
  const [imgRetry, setImgRetry] = useState(0);

  const activeScreen = screens.find((s) => s.id === activeScreenId) ?? screens[0] ?? null;

  useEffect(() => {
    setImgRetry(0);
  }, [activeScreen?.id]);
  const screenHotspots = activeScreen
    ? hotspots.filter((h) => h.screenId === activeScreen.id)
    : [];
  const selectedHotspot = screenHotspots.find((h) => h.id === selectedHotspotId) ?? null;

  const toStagePct = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { x, y };
  };

  const draftRect =
    dragStart && dragCurrent
      ? {
          xPct: Math.min(dragStart.x, dragCurrent.x),
          yPct: Math.min(dragStart.y, dragCurrent.y),
          wPct: Math.abs(dragCurrent.x - dragStart.x),
          hPct: Math.abs(dragCurrent.y - dragStart.y),
        }
      : null;

  const handlePointerUp = async () => {
    if (!drawMode || !dragStart || !dragCurrent || !activeScreen) {
      setDragStart(null);
      setDragCurrent(null);
      return;
    }
    const rect = {
      xPct: Math.round(Math.min(dragStart.x, dragCurrent.x) * 100) / 100,
      yPct: Math.round(Math.min(dragStart.y, dragCurrent.y) * 100) / 100,
      wPct: Math.round(Math.abs(dragCurrent.x - dragStart.x) * 100) / 100,
      hPct: Math.round(Math.abs(dragCurrent.y - dragStart.y) * 100) / 100,
    };
    setDragStart(null);
    setDragCurrent(null);

    if (rect.wPct < 2 || rect.hPct < 2) return;
    const defaultTarget = screens.find((s) => s.id !== activeScreen.id)?.id ?? null;
    await onCreateHotspot({
      screenId: activeScreen.id,
      ...rect,
      actionType: defaultTarget ? 'navigate' : 'back',
      targetScreenId: defaultTarget,
      label: `Hotspot ${screenHotspots.length + 1}`,
    });
    setDrawMode(false);
  };

  if (!activeScreen) {
    return (
      <div className="bg-white border border-zinc-200 rounded-lg p-8 text-center text-xs text-zinc-500">
        Impor atau unggah screen terlebih dahulu di Step 1.
      </div>
    );
  }

  return (
    <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
      {/* Canvas Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-zinc-200 bg-zinc-50/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        <select
          value={activeScreen.id}
          onChange={(e) => {
            setSelectedHotspotId(null);
            onSelectScreen(e.target.value);
          }}
          aria-label="Pilih screen di kanvas"
          className="px-2.5 py-1 border border-zinc-200 rounded bg-white text-xs font-medium max-w-[200px]"
        >
          {screens.map((s) => (
            <option key={s.id} value={s.id}>
              {s.orderIndex}. {s.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          {pickMode ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-900 text-white text-[11px] font-medium">
              <Crosshair className="w-3 h-3" />
              Klik kotak hotspot
              {onCancelPick && (
                <button
                  type="button"
                  onClick={onCancelPick}
                  aria-label="Batal pilih"
                  className="ml-1 hover:text-zinc-300 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ) : (
            <>
              <button
                type="button"
                aria-pressed={!drawMode}
                onClick={() => setDrawMode(false)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                  !drawMode
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                <MousePointer className="w-3 h-3" />
                Pilih
              </button>
              <button
                type="button"
                aria-pressed={drawMode}
                onClick={() => {
                  setSelectedHotspotId(null);
                  setDrawMode(true);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                  drawMode
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                <PlusSquare className="w-3 h-3" />
                Gambar Hotspot
              </button>
            </>
          )}
        </div>
      </div>

      {/* Dot-grid Viewport */}
      <div className="utest-dot-grid p-4 flex justify-center overflow-y-auto max-h-[540px]">
        <div
          ref={stageRef}
          onPointerDown={(e) => {
            if (!drawMode) return;
            e.preventDefault();
            const pt = toStagePct(e.clientX, e.clientY);
            setDragStart(pt);
            setDragCurrent(pt);
          }}
          onPointerMove={(e) => {
            if (!drawMode || !dragStart) return;
            setDragCurrent(toStagePct(e.clientX, e.clientY));
          }}
          onPointerUp={() => void handlePointerUp()}
          className={`relative border border-zinc-200 bg-white shadow-sm select-none ${
            drawMode ? 'cursor-crosshair' : ''
          }`}
          style={{
            width: activeScreen.width > activeScreen.height ? '100%' : '260px',
            maxWidth: '100%',
            aspectRatio: `${activeScreen.width} / ${activeScreen.height}`,
          }}
        >
          <img
            src={imgRetry > 0 ? `${activeScreen.imageUrl}?r=${imgRetry}` : activeScreen.imageUrl}
            alt={activeScreen.name}
            draggable={false}
            onError={() => {
              if (imgRetry < 1) {
                window.setTimeout(() => setImgRetry((r) => r + 1), 800);
              }
            }}
            className="w-full h-full object-fill block pointer-events-none"
          />

          {screenHotspots.map((hs) => {
            const isSelected = hs.id === selectedHotspotId;
            const isHighlighted = highlightedHotspotIds.includes(hs.id);
            return (
              <button
                key={hs.id}
                type="button"
                title={hs.label || 'Hotspot'}
                onClick={(e) => {
                  e.stopPropagation();
                  if (drawMode) return;
                  if (pickMode && onPickHotspot) {
                    onPickHotspot(hs);
                    return;
                  }
                  setSelectedHotspotId(hs.id);
                }}
                className={`absolute rounded-[3px] border-2 transition-colors cursor-pointer ${
                  isHighlighted
                    ? 'border-emerald-600 bg-emerald-500/20'
                    : isSelected
                      ? 'border-zinc-900 bg-zinc-900/20'
                      : pickMode
                        ? 'border-amber-500 bg-amber-400/25 hover:bg-amber-400/40'
                        : 'border-zinc-900/70 bg-zinc-900/10 hover:bg-zinc-900/20'
                }`}
                style={{
                  left: `${hs.xPct}%`,
                  top: `${hs.yPct}%`,
                  width: `${hs.wPct}%`,
                  height: `${hs.hPct}%`,
                }}
              />
            );
          })}

          {draftRect && (
            <div
              className="absolute border-2 border-dashed border-zinc-900 bg-zinc-900/15 pointer-events-none"
              style={{
                left: `${draftRect.xPct}%`,
                top: `${draftRect.yPct}%`,
                width: `${draftRect.wPct}%`,
                height: `${draftRect.hPct}%`,
              }}
            />
          )}
        </div>
      </div>

      {/* Selected Hotspot Inspector */}
      {selectedHotspot && !pickMode && (
        <div className="p-3 border-t border-zinc-200 bg-zinc-50 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-zinc-900">Edit Hotspot</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteHotspot(selectedHotspot.id);
                  setSelectedHotspotId(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Hapus
              </button>
              <button
                type="button"
                onClick={() => setSelectedHotspotId(null)}
                aria-label="Tutup inspector"
                className="p-1 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={selectedHotspot.label}
              onChange={(e) =>
                void onUpdateHotspot(selectedHotspot.id, { label: e.target.value })
              }
              placeholder="Label hotspot"
              className="px-2.5 py-1.5 border border-zinc-200 rounded bg-white"
            />
            <select
              value={selectedHotspot.actionType}
              onChange={(e) =>
                void onUpdateHotspot(selectedHotspot.id, {
                  actionType: e.target.value as PrototypeActionType,
                })
              }
              className="px-2.5 py-1.5 border border-zinc-200 rounded bg-white"
            >
              <option value="navigate">Pindah Screen</option>
              <option value="overlay">Buka Overlay</option>
              <option value="back">Kembali (Back)</option>
              <option value="close_overlay">Tutup Overlay</option>
            </select>

            {(selectedHotspot.actionType === 'navigate' ||
              selectedHotspot.actionType === 'overlay') && (
              <select
                value={selectedHotspot.targetScreenId ?? ''}
                onChange={(e) =>
                  void onUpdateHotspot(selectedHotspot.id, {
                    targetScreenId: e.target.value || null,
                  })
                }
                className="px-2.5 py-1.5 border border-zinc-200 rounded bg-white"
              >
                <option value="">Pilih screen tujuan...</option>
                {screens.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.orderIndex}. {s.name}
                  </option>
                ))}
              </select>
            )}

            {selectedHotspot.actionType === 'navigate' ? (
              <select
                value={selectedHotspot.transitionType}
                onChange={(e) =>
                  void onUpdateHotspot(selectedHotspot.id, {
                    transitionType: e.target.value as PrototypeTransitionType,
                  })
                }
                className="px-2.5 py-1.5 border border-zinc-200 rounded bg-white"
              >
                <option value="instant">Instan</option>
                <option value="dissolve">Dissolve</option>
                <option value="slide_left">Slide Kiri</option>
                <option value="slide_right">Slide Kanan</option>
                <option value="slide_up">Slide Atas</option>
                <option value="slide_down">Slide Bawah</option>
              </select>
            ) : selectedHotspot.actionType === 'overlay' ? (
              <select
                value={selectedHotspot.overlayPosition}
                onChange={(e) =>
                  void onUpdateHotspot(selectedHotspot.id, {
                    overlayPosition: e.target.value as PrototypeOverlayPosition,
                  })
                }
                className="px-2.5 py-1.5 border border-zinc-200 rounded bg-white"
              >
                <option value="center">Tengah (Modal)</option>
                <option value="bottom">Bawah (Sheet)</option>
                <option value="top_left">Atas Kiri</option>
              </select>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
