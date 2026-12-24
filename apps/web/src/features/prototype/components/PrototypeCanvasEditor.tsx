import { useEffect, useRef, useState } from 'react';
import type {
  PrototypeActionType,
  PrototypeFlowHealth,
  PrototypeHotspotDto,
  PrototypeOverlayPosition,
  PrototypeScreenDto,
  PrototypeTransitionType,
  PrototypeTriggerType,
} from '@utest/shared';
import {
  AlertTriangle,
  Crosshair,
  Minus,
  MousePointer,
  Plus,
  PlusSquare,
  Trash2,
  X,
} from 'lucide-react';

export type CanvasPickMode =
  | null
  | { type: 'target_hotspot' }
  | { type: 'guardrail_hotspot' }
  | { type: 'visual_hint' };

type BoxRect = { xPct: number; yPct: number; wPct: number; hPct: number };
type EditMode = 'move' | 'resize-nw' | 'resize-ne' | 'resize-sw' | 'resize-se';

interface PrototypeCanvasEditorProps {
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
  activeScreenId: string | null;
  onSelectScreen: (screenId: string) => void;
  pickMode?: CanvasPickMode;
  onPickHotspot?: (hotspot: PrototypeHotspotDto) => void;
  onCancelPick?: () => void;
  highlightedHotspotIds?: string[];
  flowHealth?: PrototypeFlowHealth;
  onOpenBulkFix?: () => void;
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
        | 'label'
        | 'triggerType'
        | 'actionType'
        | 'targetScreenId'
        | 'transitionType'
        | 'overlayPosition'
        | 'xPct'
        | 'yPct'
        | 'wPct'
        | 'hPct'
      >
    >,
  ) => Promise<void>;
  onDeleteHotspot: (hotspotId: string) => Promise<void>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function isMissingHotspotTarget(
  hs: PrototypeHotspotDto,
  screenMap: Map<string, PrototypeScreenDto>,
): boolean {
  return (
    (hs.actionType === 'navigate' ||
      hs.actionType === 'overlay' ||
      hs.actionType === 'swap_overlay') &&
    (!hs.targetScreenId || !screenMap.has(hs.targetScreenId))
  );
}

function isSelfLoopHotspot(hs: PrototypeHotspotDto): boolean {
  return (
    (hs.actionType === 'navigate' ||
      hs.actionType === 'overlay' ||
      hs.actionType === 'swap_overlay') &&
    Boolean(hs.targetScreenId) &&
    hs.targetScreenId === hs.screenId
  );
}

const TRIGGER_BADGES: Partial<Record<PrototypeTriggerType, string>> = {
  after_timeout: '⏱ Delay',
  on_hover: '◌ Hover',
  mouse_enter: '→ Enter',
  mouse_leave: '← Leave',
  on_press: '◉ Press',
  on_drag: '↔ Drag',
  on_key_down: '⌨ Key',
  mouse_down: '↓ Down',
  mouse_up: '↑ Up',
  touch_down: '↓ Touch',
  touch_up: '↑ Touch',
};

function formatHotspotFlowTag(
  hs: PrototypeHotspotDto,
  screenMap: Map<string, PrototypeScreenDto>,
): string {
  const trigPrefix =
    hs.triggerType && hs.triggerType !== 'on_click'
      ? `${TRIGGER_BADGES[hs.triggerType] ?? hs.triggerType} · `
      : '';
  if (hs.actionType === 'back') return `${trigPrefix}↩ Back`;
  if (hs.actionType === 'close_overlay') return `${trigPrefix}× Tutup Overlay`;
  if (hs.actionType === 'change_to') return `${trigPrefix}⚡ Ubah State`;
  if (hs.actionType === 'scroll_to') return `${trigPrefix}↓ Scroll`;
  if (hs.actionType === 'open_url') return `${trigPrefix}↗ Link`;
  if (hs.actionType === 'set_variable') return `${trigPrefix}ƒ Variabel`;
  if (hs.actionType === 'set_variable_mode') return `${trigPrefix}◐ Mode Variabel`;
  if (hs.actionType === 'conditional') return `${trigPrefix}⑂ Kondisi`;
  if (hs.actionType === 'multi_action') {
    const target = hs.targetScreenId ? screenMap.get(hs.targetScreenId) : null;
    return target ? `${trigPrefix}⋯ → ${target.orderIndex}. ${target.name}` : `${trigPrefix}⋯ Multi-aksi`;
  }
  if (isSelfLoopHotspot(hs)) return `${trigPrefix}⚠ Self-loop`;
  if (isMissingHotspotTarget(hs, screenMap)) {
    return `${trigPrefix}${hs.actionType === 'overlay' || hs.actionType === 'swap_overlay' ? '⚠ Overlay tanpa tujuan' : '⚠ Pilih tujuan'}`;
  }
  const target = screenMap.get(hs.targetScreenId!);
  const label = target ? `${target.orderIndex}. ${target.name}` : 'Screen';
  if (hs.actionType === 'swap_overlay') return `${trigPrefix}⇄ ${label}`;
  return `${trigPrefix}${hs.actionType === 'overlay' ? `⊞ ${label}` : `→ ${label}`}`;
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
  flowHealth,
  onOpenBulkFix,
  onCreateHotspot,
  onUpdateHotspot,
  onDeleteHotspot,
}: PrototypeCanvasEditorProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [drawMode, setDrawMode] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);
  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [imgRetry, setImgRetry] = useState(0);

  const [editState, setEditState] = useState<{
    hotspotId: string;
    mode: EditMode;
    startPt: { x: number; y: number };
    initialBox: BoxRect;
    liveBox: BoxRect;
    moved: boolean;
  } | null>(null);

  const activeScreen = screens.find((s) => s.id === activeScreenId) ?? screens[0] ?? null;

  useEffect(() => {
    setImgRetry(0);
    setEditState(null);
  }, [activeScreen?.id]);

  const screenById = new Map(screens.map((s) => [s.id, s]));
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

  useEffect(() => {
    if (!editState) return;

    const onMove = (e: PointerEvent) => {
      const pt = toStagePct(e.clientX, e.clientY);
      const dx = pt.x - editState.startPt.x;
      const dy = pt.y - editState.startPt.y;
      const init = editState.initialBox;
      const minSize = 2;

      let nextBox: BoxRect = { ...init };
      if (editState.mode === 'move') {
        nextBox.xPct = round2(Math.max(0, Math.min(100 - init.wPct, init.xPct + dx)));
        nextBox.yPct = round2(Math.max(0, Math.min(100 - init.hPct, init.yPct + dy)));
      } else {
        let left = init.xPct;
        let top = init.yPct;
        let right = init.xPct + init.wPct;
        let bottom = init.yPct + init.hPct;

        if (editState.mode === 'resize-nw' || editState.mode === 'resize-sw') {
          left = Math.max(0, Math.min(right - minSize, init.xPct + dx));
        }
        if (editState.mode === 'resize-ne' || editState.mode === 'resize-se') {
          right = Math.min(100, Math.max(left + minSize, init.xPct + init.wPct + dx));
        }
        if (editState.mode === 'resize-nw' || editState.mode === 'resize-ne') {
          top = Math.max(0, Math.min(bottom - minSize, init.yPct + dy));
        }
        if (editState.mode === 'resize-sw' || editState.mode === 'resize-se') {
          bottom = Math.min(100, Math.max(top + minSize, init.yPct + init.hPct + dy));
        }

        nextBox = {
          xPct: round2(left),
          yPct: round2(top),
          wPct: round2(right - left),
          hPct: round2(bottom - top),
        };
      }

      const moved =
        editState.moved || Math.abs(dx) > 0.3 || Math.abs(dy) > 0.3;
      setEditState((prev) => (prev ? { ...prev, liveBox: nextBox, moved } : null));
    };

    const onUp = () => {
      const current = editState;
      setEditState(null);
      if (current.moved) {
        void onUpdateHotspot(current.hotspotId, current.liveBox);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [editState, onUpdateHotspot]);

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
      xPct: round2(Math.min(dragStart.x, dragCurrent.x)),
      yPct: round2(Math.min(dragStart.y, dragCurrent.y)),
      wPct: round2(Math.abs(dragCurrent.x - dragStart.x)),
      hPct: round2(Math.abs(dragCurrent.y - dragStart.y)),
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
      <div className="bg-ios-surface border border-ios-sep rounded-2xl p-8 text-center text-xs text-ios-secondary shadow-[var(--ios-shadow-card)]">
        Impor atau unggah screen terlebih dahulu di Step 1.
      </div>
    );
  }

  const baseWidthPx = activeScreen.width > activeScreen.height ? 440 : 260;
  const stageWidthStyle =
    zoomMode === 'fit'
      ? activeScreen.width > activeScreen.height
        ? '100%'
        : '260px'
      : `${Math.round((baseWidthPx * zoomMode) / 100)}px`;

  const deadEnds = (flowHealth?.deadEndScreenIds ?? [])
    .map((id) => screenById.get(id))
    .filter((s): s is PrototypeScreenDto => Boolean(s));
  const orphans = (flowHealth?.orphanScreenIds ?? [])
    .map((id) => screenById.get(id))
    .filter((s): s is PrototypeScreenDto => Boolean(s));
  const overlaysWithoutClose = (flowHealth?.overlayWithoutCloseScreenIds ?? [])
    .map((id) => screenById.get(id))
    .filter((s): s is PrototypeScreenDto => Boolean(s));
  const issueMap = new Map<string, number>();
  const selfLoopMap = new Map<string, number>();
  for (const hs of hotspots) {
    if (!screenById.has(hs.screenId)) continue;
    if (isMissingHotspotTarget(hs, screenById)) {
      issueMap.set(hs.screenId, (issueMap.get(hs.screenId) ?? 0) + 1);
    } else if (isSelfLoopHotspot(hs)) {
      selfLoopMap.set(hs.screenId, (selfLoopMap.get(hs.screenId) ?? 0) + 1);
    }
  }
  const missingTargetScreens = Array.from(issueMap.entries())
    .map(([id, count]) => ({ screen: screenById.get(id)!, count }))
    .sort((a, b) => a.screen.orderIndex - b.screen.orderIndex);
  const selfLoopScreens = Array.from(selfLoopMap.entries())
    .map(([id, count]) => ({ screen: screenById.get(id)!, count }))
    .sort((a, b) => a.screen.orderIndex - b.screen.orderIndex);

  const stepZoom = (dir: -1 | 1) => {
    const current = zoomMode === 'fit' ? 100 : zoomMode;
    const next = Math.max(50, Math.min(200, current + dir * 25));
    setZoomMode(next);
  };

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]">
      {/* Canvas Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center justify-between gap-2 text-xs">
        <select
          value={activeScreen.id}
          onChange={(e) => {
            setSelectedHotspotId(null);
            onSelectScreen(e.target.value);
          }}
          aria-label="Pilih screen di kanvas"
          className="px-2.5 py-1 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink text-xs font-medium max-w-[180px]"
        >
          {screens.map((s) => (
            <option key={s.id} value={s.id}>
              {s.orderIndex}. {s.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Zoom Controls */}
          <div className="inline-flex items-center rounded-lg border border-ios-sep bg-ios-surface overflow-hidden">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              aria-label="Perkecil kanvas"
              title="Perkecil"
              className="p-1 text-ios-secondary hover:bg-ios-fill cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setZoomMode('fit')}
              title="Reset zoom ke Fit"
              className="px-1.5 py-0.5 text-[11px] font-medium text-ios-ink hover:bg-ios-fill border-x border-ios-sep tabular-nums cursor-pointer"
            >
              {zoomMode === 'fit' ? 'Fit' : `${zoomMode}%`}
            </button>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              aria-label="Perbesar kanvas"
              title="Perbesar"
              className="p-1 text-ios-secondary hover:bg-ios-fill cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          {pickMode ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-ios-primary text-ios-primary-fg text-[11px] font-medium">
              <Crosshair className="w-3 h-3" />
              Klik kotak hotspot
              {onCancelPick && (
                <button
                  type="button"
                  onClick={onCancelPick}
                  aria-label="Batal pilih"
                  className="ml-1 opacity-75 hover:opacity-100 cursor-pointer"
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
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer utest-pressable ${
                  !drawMode
                    ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                    : 'bg-ios-surface text-ios-secondary border-ios-sep hover:bg-ios-fill hover:text-ios-ink'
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
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer utest-pressable ${
                  drawMode
                    ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                    : 'bg-ios-surface text-ios-secondary border-ios-sep hover:bg-ios-fill hover:text-ios-ink'
                }`}
              >
                <PlusSquare className="w-3 h-3" />
                Gambar Hotspot
              </button>
            </>
          )}
        </div>
      </div>

      {/* Flow Health Strip */}
      {(deadEnds.length > 0 ||
        orphans.length > 0 ||
        missingTargetScreens.length > 0 ||
        selfLoopScreens.length > 0) && (
        <div className="px-3.5 py-2 border-b border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/40 flex flex-wrap items-center gap-1.5 text-[11px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          {(missingTargetScreens.length > 0 || selfLoopScreens.length > 0) && onOpenBulkFix && (
            <button
              type="button"
              onClick={onOpenBulkFix}
              className="px-1.5 py-0.5 rounded-md bg-amber-600 text-white hover:bg-amber-700 font-medium cursor-pointer"
            >
              Perbaiki Semua
            </button>
          )}
          {missingTargetScreens.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1">
              <span
                className="font-medium"
                title="Hotspot navigasi/overlay belum punya tujuan (target di Figma kosong, gagal render, atau berada di halaman lain)."
              >
                Tanpa tujuan:
              </span>
              {missingTargetScreens.map(({ screen: s, count }) => (
                <button
                  key={`missing-${s.id}`}
                  type="button"
                  onClick={() => onSelectScreen(s.id)}
                  className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer tabular-nums"
                >
                  {s.orderIndex}. {s.name} ({count})
                </button>
              ))}
            </span>
          )}
          {selfLoopScreens.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1">
              <span
                className="font-medium"
                title="Hotspot mengarah kembali ke screen yang sama (tidak memindahkan pengguna)."
              >
                Self-loop:
              </span>
              {selfLoopScreens.map(({ screen: s, count }) => (
                <button
                  key={`self-${s.id}`}
                  type="button"
                  onClick={() => onSelectScreen(s.id)}
                  className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer tabular-nums"
                >
                  {s.orderIndex}. {s.name} ({count})
                </button>
              ))}
            </span>
          )}
          {deadEnds.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1">
              <span
                className="font-medium"
                title="Tidak punya hotspot keluar (bukan overlay, bukan tujuan Task). Periksa apakah screen ini memang akhir alur atau belum diberi link di Figma."
              >
                Buntu:
              </span>
              {deadEnds.map((s) => (
                <button
                  key={`dead-${s.id}`}
                  type="button"
                  onClick={() => onSelectScreen(s.id)}
                  className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                >
                  {s.orderIndex}. {s.name}
                </button>
              ))}
            </span>
          )}
          {orphans.length > 0 && (
            <span className="inline-flex flex-wrap items-center gap-1">
              <span
                className="font-medium"
                title="Tidak ada hotspot lain yang menuju ke screen ini (dan bukan Screen Mulai / Flow Starting Point)."
              >
                Tak terhubung:
              </span>
              {orphans.map((s) => (
                <button
                  key={`orphan-${s.id}`}
                  type="button"
                  onClick={() => onSelectScreen(s.id)}
                  className="px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                >
                  {s.orderIndex}. {s.name}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      {overlaysWithoutClose.length > 0 && (
        <div className="px-3.5 py-1.5 border-b border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center gap-1 text-[11px] text-ios-secondary">
          <span>Overlay (klik luar untuk tutup):</span>
          {overlaysWithoutClose.map((s) => (
            <button
              key={`ov-${s.id}`}
              type="button"
              onClick={() => onSelectScreen(s.id)}
              className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep hover:text-ios-ink cursor-pointer"
            >
              {s.orderIndex}. {s.name}
            </button>
          ))}
        </div>
      )}
      {(() => {
        const meta = activeScreen.screenMeta;
        const nComp = meta?.interactiveInstances?.length ?? 0;
        const nVar = meta?.variableBindings?.length ?? 0;
        const nScroll = meta?.nestedScrollLayers?.length ?? 0;
        const nFixed = meta?.fixedLayers?.length ?? 0;
        if (nComp + nVar + nScroll + nFixed === 0) return null;
        return (
          <div className="px-3.5 py-1.5 border-b border-ios-sep bg-ios-fill-secondary/70 flex flex-wrap items-center gap-1.5 text-[11px] text-ios-secondary tabular-nums">
            <span className="font-medium text-ios-ink">Interaksi Figma aktif:</span>
            {nComp > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep">
                Komponen: {nComp}
              </span>
            )}
            {nVar > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep">
                Variabel: {nVar}
              </span>
            )}
            {nScroll > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep">
                Scroll dalam: {nScroll}
              </span>
            )}
            {nFixed > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep">
                Fixed bar: {nFixed}
              </span>
            )}
            <span className="text-ios-tertiary ml-auto">Coba di tab Uji Live</span>
          </div>
        );
      })()}

      {/* Dot-grid Viewport */}
      <div className="utest-dot-grid p-4 flex justify-center overflow-auto max-h-[540px]">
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
          className={`relative border border-zinc-200 bg-white shadow-sm select-none shrink-0 ${
            drawMode ? 'cursor-crosshair' : ''
          }`}
          style={{
            width: stageWidthStyle,
            maxWidth: zoomMode === 'fit' ? '100%' : 'none',
            aspectRatio: `${activeScreen.width} / ${activeScreen.height}`,
          }}
        >
          <img
            src={
              imgRetry > 0
                ? `${activeScreen.imageUrl}${activeScreen.imageUrl.includes('?') ? '&' : '?'}r=${imgRetry}`
                : activeScreen.imageUrl
            }
            alt={activeScreen.name}
            width={activeScreen.width}
            height={activeScreen.height}
            fetchPriority="high"
            decoding="async"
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
            const isMissingTarget =
              isMissingHotspotTarget(hs, screenById) || isSelfLoopHotspot(hs);
            const activeBox =
              editState && editState.hotspotId === hs.id
                ? editState.liveBox
                : { xPct: hs.xPct, yPct: hs.yPct, wPct: hs.wPct, hPct: hs.hPct };
            const flowTag = formatHotspotFlowTag(hs, screenById);

            return (
              <div
                key={hs.id}
                title={`${hs.label || 'Hotspot'} (${flowTag})`}
                onPointerDown={(e) => {
                  if (drawMode || pickMode) return;
                  e.stopPropagation();
                  setSelectedHotspotId(hs.id);
                  const pt = toStagePct(e.clientX, e.clientY);
                  setEditState({
                    hotspotId: hs.id,
                    mode: 'move',
                    startPt: pt,
                    initialBox: { xPct: hs.xPct, yPct: hs.yPct, wPct: hs.wPct, hPct: hs.hPct },
                    liveBox: { xPct: hs.xPct, yPct: hs.yPct, wPct: hs.wPct, hPct: hs.hPct },
                    moved: false,
                  });
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (drawMode) return;
                  if (pickMode && onPickHotspot) {
                    onPickHotspot(hs);
                    return;
                  }
                  setSelectedHotspotId(hs.id);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (drawMode || pickMode) return;
                  if (hs.targetScreenId && screenById.has(hs.targetScreenId)) {
                    setSelectedHotspotId(null);
                    onSelectScreen(hs.targetScreenId);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (pickMode && onPickHotspot) onPickHotspot(hs);
                    else setSelectedHotspotId(hs.id);
                  }
                }}
                className={`group absolute rounded-[3px] border-2 transition-colors ${
                  isHighlighted
                    ? 'border-emerald-600 bg-emerald-500/20'
                    : isSelected
                      ? isMissingTarget
                        ? 'border-amber-600 ring-1 ring-amber-500/40 bg-amber-400/25 cursor-move z-10'
                        : 'border-zinc-900 bg-zinc-900/20 cursor-move z-10'
                      : pickMode
                        ? 'border-amber-500 bg-amber-400/25 hover:bg-amber-400/40 cursor-pointer'
                        : isMissingTarget
                          ? 'border-amber-500 border-dashed bg-amber-400/20 hover:bg-amber-400/30 cursor-pointer'
                          : 'border-zinc-900/70 bg-zinc-900/10 hover:bg-zinc-900/20 cursor-pointer'
                }`}
                style={{
                  left: `${activeBox.xPct}%`,
                  top: `${activeBox.yPct}%`,
                  width: `${activeBox.wPct}%`,
                  height: `${activeBox.hPct}%`,
                }}
              >
                {!drawMode && (
                  <span
                    className={`pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap shadow-xs transition-opacity ${
                      isMissingTarget ? 'bg-amber-600 text-white' : 'bg-zinc-900 text-white'
                    } ${isSelected || isMissingTarget ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                  >
                    {flowTag}
                  </span>
                )}

                {isSelected && !drawMode && !pickMode && (
                  <>
                    {(
                      [
                        { mode: 'resize-nw' as const, cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                        { mode: 'resize-ne' as const, cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                        { mode: 'resize-sw' as const, cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                        { mode: 'resize-se' as const, cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                      ] as const
                    ).map((h) => (
                      <span
                        key={h.mode}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          const pt = toStagePct(e.clientX, e.clientY);
                          setEditState({
                            hotspotId: hs.id,
                            mode: h.mode,
                            startPt: pt,
                            initialBox: {
                              xPct: hs.xPct,
                              yPct: hs.yPct,
                              wPct: hs.wPct,
                              hPct: hs.hPct,
                            },
                            liveBox: {
                              xPct: hs.xPct,
                              yPct: hs.yPct,
                              wPct: hs.wPct,
                              hPct: hs.hPct,
                            },
                            moved: false,
                          });
                        }}
                        className={`absolute w-2.5 h-2.5 rounded-[2px] bg-white border border-zinc-900 ${h.cls}`}
                      />
                    ))}
                  </>
                )}
              </div>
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
        <div className="p-3 border-t border-ios-sep bg-ios-fill-secondary space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-ios-ink">
              Edit Hotspot
              <span className="ml-1.5 font-normal text-[11px] text-ios-secondary">
                (Geser / tarik sudut · Klik 2x untuk buka tujuan)
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteHotspot(selectedHotspot.id);
                  setSelectedHotspotId(null);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Hapus
              </button>
              <button
                type="button"
                onClick={() => setSelectedHotspotId(null)}
                aria-label="Tutup inspector"
                className="p-1 text-ios-secondary hover:text-ios-ink cursor-pointer"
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
              className="px-2.5 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
            />
            <select
              aria-label="Trigger interaksi"
              value={selectedHotspot.triggerType || 'on_click'}
              onChange={(e) =>
                void onUpdateHotspot(selectedHotspot.id, {
                  triggerType: e.target.value as PrototypeTriggerType,
                })
              }
              className="px-2.5 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
            >
              <option value="on_click">On Click / Tap</option>
              <option value="on_hover">While Hovering</option>
              <option value="mouse_enter">Mouse Enter</option>
              <option value="mouse_leave">Mouse Leave</option>
              <option value="on_press">While Pressing</option>
              <option value="on_drag">On Drag</option>
              <option value="after_timeout">After Delay</option>
              <option value="on_key_down">Key Press</option>
              <option value="mouse_down">Mouse Down</option>
              <option value="mouse_up">Mouse Up</option>
              <option value="touch_down">Touch Down</option>
              <option value="touch_up">Touch Up</option>
            </select>
            <select
              value={selectedHotspot.actionType}
              onChange={(e) =>
                void onUpdateHotspot(selectedHotspot.id, {
                  actionType: e.target.value as PrototypeActionType,
                })
              }
              className="px-2.5 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
            >
              <option value="navigate">Pindah Screen</option>
              <option value="overlay">Buka Overlay</option>
              <option value="swap_overlay">Ganti Overlay (Swap)</option>
              <option value="back">Kembali (Back)</option>
              <option value="close_overlay">Tutup Overlay</option>
              <option value="change_to">Ubah State (Variant)</option>
              <option value="scroll_to">Scroll ke Area</option>
              <option value="open_url">Buka Link Eksternal</option>
              <option value="set_variable">Set Variabel</option>
              <option value="set_variable_mode">Set Mode Variabel</option>
              <option value="conditional">Kondisional (If/Else)</option>
              <option value="multi_action">Multi-Aksi</option>
            </select>

            {(selectedHotspot.actionType === 'navigate' ||
              selectedHotspot.actionType === 'overlay' ||
              selectedHotspot.actionType === 'swap_overlay') && (
              <div className="space-y-1">
                <select
                  value={selectedHotspot.targetScreenId ?? ''}
                  onChange={(e) =>
                    void onUpdateHotspot(selectedHotspot.id, {
                      targetScreenId: e.target.value || null,
                    })
                  }
                  className={`w-full px-2.5 py-1.5 border rounded-lg bg-ios-surface text-ios-ink ${
                    isMissingHotspotTarget(selectedHotspot, screenById) ||
                    isSelfLoopHotspot(selectedHotspot)
                      ? 'border-amber-500'
                      : 'border-ios-sep'
                  }`}
                >
                  <option value="">Pilih screen tujuan...</option>
                  {screens
                    .filter((s) => s.id !== activeScreen.id || s.id === selectedHotspot.targetScreenId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.orderIndex}. {s.name}
                        {s.id === activeScreen.id ? ' (screen ini)' : ''}
                      </option>
                    ))}
                </select>
                {isSelfLoopHotspot(selectedHotspot) && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    Mengarah ke screen sendiri (self-loop)
                  </p>
                )}
                {isMissingHotspotTarget(selectedHotspot, screenById) && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    {selectedHotspot.targetFigmaNodeId
                      ? `Target Figma (${selectedHotspot.targetFigmaNodeId}) belum terimpor`
                      : 'Tujuan belum terhubung'}
                  </p>
                )}
              </div>
            )}

            {selectedHotspot.actionType === 'navigate' ? (
              <select
                value={selectedHotspot.transitionType}
                onChange={(e) =>
                  void onUpdateHotspot(selectedHotspot.id, {
                    transitionType: e.target.value as PrototypeTransitionType,
                  })
                }
                className="px-2.5 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
              >
                <option value="instant">Instan</option>
                <option value="dissolve">Dissolve</option>
                <option value="slide_left">Slide Kiri</option>
                <option value="slide_right">Slide Kanan</option>
                <option value="slide_up">Slide Atas</option>
                <option value="slide_down">Slide Bawah</option>
              </select>
            ) : selectedHotspot.actionType === 'overlay' ||
              selectedHotspot.actionType === 'swap_overlay' ? (
              <select
                value={selectedHotspot.overlayPosition}
                onChange={(e) =>
                  void onUpdateHotspot(selectedHotspot.id, {
                    overlayPosition: e.target.value as PrototypeOverlayPosition,
                  })
                }
                className="px-2.5 py-1.5 border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
              >
                <option value="center">Tengah (Modal)</option>
                <option value="bottom">Bawah Tengah (Sheet)</option>
                <option value="bottom_left">Bawah Kiri</option>
                <option value="bottom_right">Bawah Kanan</option>
                <option value="top_left">Atas Kiri</option>
                <option value="top_center">Atas Tengah</option>
                <option value="top_right">Atas Kanan</option>
                <option value="manual">Posisi Manual (Figma)</option>
              </select>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
