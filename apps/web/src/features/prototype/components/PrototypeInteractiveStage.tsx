import { useEffect, useMemo, useRef, useState } from 'react';
import {
  matchesFigmaKeyCodes,
  type PrototypeHotspotDto,
  type PrototypeOverlayPosition,
  type PrototypeScreenDto,
  type PrototypeVariableValue,
} from '@utest/shared';
import { ArrowDown, ArrowUp, RotateCcw, ShieldAlert, X } from 'lucide-react';
import {
  getTransitionClassName,
  type OverlayEntry,
  type PrototypeRuntimeState,
} from '../engine/prototypeRuntime.js';

export interface HotspotTriggerMeta {
  sourceScreenId: string;
  overrideInstanceNodeId?: string;
  transientKind?: 'hover' | 'press';
  clientX: number;
  clientY: number;
  isOverlaySurface: boolean;
  surfaceRect?: DOMRect | null;
}

export interface MissClickMeta {
  screenId: string;
  clientX: number;
  clientY: number;
  surfaceRect: DOMRect | null;
}

interface PrototypeInteractiveStageProps {
  screen: PrototypeScreenDto;
  runtime: PrototypeRuntimeState;
  screensById: Map<string, PrototypeScreenDto>;
  hotspotsByScreen: Map<string, PrototypeHotspotDto[]>;
  interactiveEnabled: boolean;
  mode: 'player' | 'live';
  showHotspots?: boolean;
  hotspotFlash?: boolean;
  hintOpen?: boolean;
  hintText?: string;
  spotlightHotspotId?: string | null;
  isHotspotBlocked?: (hs: PrototypeHotspotDto) => boolean;
  missRipple?: { x: number; y: number; key: number } | null;
  stageRef?: React.RefObject<HTMLDivElement | null>;
  scrollContainerClassName?: string;
  stageStyle?: React.CSSProperties;
  decodedUrls?: Set<string>;
  onTriggerHotspot: (hs: PrototypeHotspotDto, meta: HotspotTriggerMeta) => void;
  onRevertTransient: (hotspotId: string) => void;
  onMissClick?: (meta: MissClickMeta) => void;
  onCloseTopOverlay?: () => void;
}

function getOverlayFlexAlignment(pos: PrototypeOverlayPosition): string {
  switch (pos) {
    case 'top_left':
      return 'items-start justify-start';
    case 'top_center':
      return 'items-start justify-center';
    case 'top_right':
      return 'items-start justify-end';
    case 'bottom':
    case 'bottom_center':
      return 'items-end justify-center';
    case 'bottom_left':
      return 'items-end justify-start';
    case 'bottom_right':
      return 'items-end justify-end';
    default:
      return 'items-center justify-center';
  }
}

function isBrokenNavHotspot(
  hs: PrototypeHotspotDto,
  screensById: Map<string, PrototypeScreenDto>,
): boolean {
  return (
    (hs.actionType === 'navigate' ||
      hs.actionType === 'overlay' ||
      hs.actionType === 'swap_overlay') &&
    (!hs.targetScreenId || !screensById.has(hs.targetScreenId))
  );
}

interface SurfaceHotspotsProps {
  surfaceScreen: PrototypeScreenDto;
  hotspots: PrototypeHotspotDto[];
  runtime: PrototypeRuntimeState;
  screensById: Map<string, PrototypeScreenDto>;
  hotspotsByScreen: Map<string, PrototypeHotspotDto[]>;
  interactiveEnabled: boolean;
  mode: 'player' | 'live';
  showHotspots: boolean;
  hotspotFlash: boolean;
  hintOpen: boolean;
  hintText: string;
  spotlightHotspotId: string | null;
  isHotspotBlocked?: (hs: PrototypeHotspotDto) => boolean;
  isOverlaySurface: boolean;
  overrideInstanceNodeId?: string;
  surfaceRef: React.RefObject<HTMLDivElement | null>;
  onTriggerHotspot: (hs: PrototypeHotspotDto, meta: HotspotTriggerMeta) => void;
  onRevertTransient: (hotspotId: string) => void;
}

function SurfaceInteractiveLayer({
  surfaceScreen,
  hotspots,
  runtime,
  screensById,
  hotspotsByScreen,
  interactiveEnabled,
  mode,
  showHotspots,
  hotspotFlash,
  hintOpen,
  hintText,
  spotlightHotspotId,
  isHotspotBlocked,
  isOverlaySurface,
  overrideInstanceNodeId,
  surfaceRef,
  onTriggerHotspot,
  onRevertTransient,
}: SurfaceHotspotsProps) {
  const dragOriginRef = useRef<{
    hotspotId: string;
    x: number;
    y: number;
    fired: boolean;
  } | null>(null);
  const delayTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = delayTimersRef.current;
    return () => {
      for (const id of timers.values()) window.clearTimeout(id);
      timers.clear();
    };
  }, [surfaceScreen.id]);

  // Schedule AFTER_TIMEOUT (After Delay) triggers mounted on this surface
  useEffect(() => {
    if (!interactiveEnabled) return;
    const timeoutHotspots = hotspots.filter((h) => h.triggerType === 'after_timeout');
    if (timeoutHotspots.length === 0) return;

    const ids: number[] = [];
    for (const hs of timeoutHotspots) {
      const ms = Math.max(50, Math.min(120_000, hs.triggerConfig?.timeoutMs ?? 800));
      const tid = window.setTimeout(() => {
        const rect = surfaceRef.current?.getBoundingClientRect() ?? null;
        onTriggerHotspot(hs, {
          sourceScreenId: surfaceScreen.id,
          overrideInstanceNodeId,
          clientX: rect ? rect.left + rect.width / 2 : 0,
          clientY: rect ? rect.top + rect.height / 2 : 0,
          isOverlaySurface,
          surfaceRect: rect,
        });
      }, ms);
      ids.push(tid);
    }

    return () => {
      for (const tid of ids) window.clearTimeout(tid);
    };
  }, [
    interactiveEnabled,
    hotspots,
    surfaceScreen.id,
    overrideInstanceNodeId,
    isOverlaySurface,
    surfaceRef,
    onTriggerHotspot,
  ]);

  // Schedule ON_KEY_DOWN triggers mounted on this surface
  useEffect(() => {
    if (!interactiveEnabled) return;
    const keyHotspots = hotspots.filter((h) => h.triggerType === 'on_key_down');
    if (keyHotspots.length === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      for (const hs of keyHotspots) {
        if (matchesFigmaKeyCodes(e, hs.triggerConfig?.keyCodes)) {
          e.preventDefault();
          const rect = surfaceRef.current?.getBoundingClientRect() ?? null;
          onTriggerHotspot(hs, {
            sourceScreenId: surfaceScreen.id,
            overrideInstanceNodeId,
            clientX: rect ? rect.left + rect.width / 2 : 0,
            clientY: rect ? rect.top + rect.height / 2 : 0,
            isOverlaySurface,
            surfaceRect: rect,
          });
          break;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    interactiveEnabled,
    hotspots,
    surfaceScreen.id,
    overrideInstanceNodeId,
    isOverlaySurface,
    surfaceRef,
    onTriggerHotspot,
  ]);

  const fireWithOptionalDelay = (
    hs: PrototypeHotspotDto,
    clientX: number,
    clientY: number,
    transientKind?: 'hover' | 'press',
  ) => {
    const rect = surfaceRef.current?.getBoundingClientRect() ?? null;
    const run = () =>
      onTriggerHotspot(hs, {
        sourceScreenId: surfaceScreen.id,
        overrideInstanceNodeId,
        transientKind,
        clientX,
        clientY,
        isOverlaySurface,
        surfaceRect: rect,
      });

    const delayMs = hs.triggerConfig?.delayMs ?? 0;
    if (delayMs > 0) {
      const prev = delayTimersRef.current.get(hs.id);
      if (prev !== undefined) window.clearTimeout(prev);
      const tid = window.setTimeout(() => {
        delayTimersRef.current.delete(hs.id);
        run();
      }, delayMs);
      delayTimersRef.current.set(hs.id, tid);
    } else {
      run();
    }
  };

  const cancelDelay = (hotspotId: string) => {
    const prev = delayTimersRef.current.get(hotspotId);
    if (prev !== undefined) {
      window.clearTimeout(prev);
      delayTimersRef.current.delete(hotspotId);
    }
  };

  const meta = surfaceScreen.screenMeta ?? {};
  const nestedScrollLayers = meta.nestedScrollLayers ?? [];
  const interactiveInstances = meta.interactiveInstances ?? [];
  const variableBindings = meta.variableBindings ?? [];
  const inferredSurfaceBg = useMemo(() => {
    const rootFill = variableBindings.find(
      (b) => b.kind === 'fill_color' && b.wPct >= 99 && b.hPct >= 99 && b.defaultColor,
    );
    return rootFill?.defaultColor || '#ffffff';
  }, [variableBindings]);

  return (
    <>
      {/* 1. Nested Scrollable Sub-Layers (carousels / inner vertical feeds) */}
      {nestedScrollLayers.map((layer) => {
        const layerScreen = layer.layerScreenId ? screensById.get(layer.layerScreenId) : null;
        if (!layerScreen) return null;
        const layerHotspots = hotspotsByScreen.get(layerScreen.id) ?? [];
        const overflowCls =
          layer.scrollDirection === 'horizontal'
            ? 'overflow-x-auto overflow-y-hidden'
            : layer.scrollDirection === 'vertical'
              ? 'overflow-y-auto overflow-x-hidden'
              : 'overflow-auto';
        const wRatioPct = (layerScreen.width / Math.max(1, surfaceScreen.width * (layer.wPct / 100))) * 100;
        const hRatioPct = (layerScreen.height / Math.max(1, surfaceScreen.height * (layer.hPct / 100))) * 100;
        const layerBgColor = layer.bgColor || inferredSurfaceBg;
        const imgSizingCls =
          layer.scrollDirection === 'horizontal'
            ? 'h-full w-auto max-w-none block select-none pointer-events-none'
            : layer.scrollDirection === 'vertical'
              ? 'w-full h-auto block select-none pointer-events-none'
              : 'w-full h-full object-contain object-left-top block select-none pointer-events-none';

        return (
          <div
            key={layer.layerNodeId}
            onClick={(e) => e.stopPropagation()}
            className={`absolute overscroll-contain ${overflowCls}`}
            style={{
              left: `${layer.xPct}%`,
              top: `${layer.yPct}%`,
              width: `${layer.wPct}%`,
              height: `${layer.hPct}%`,
              backgroundColor: layerBgColor,
              WebkitOverflowScrolling: 'touch',
              zIndex: 5,
            }}
          >
            <div
              className="relative"
              style={{
                width: `${Math.max(100, wRatioPct)}%`,
                height: `${Math.max(100, hRatioPct)}%`,
                ...(layer.scrollDirection === 'both'
                  ? { aspectRatio: `${layerScreen.width} / ${layerScreen.height}` }
                  : {}),
              }}
            >
              <img
                src={layerScreen.imageUrl}
                alt={layerScreen.name}
                draggable={false}
                className={imgSizingCls}
              />
              <SurfaceInteractiveLayer
                surfaceScreen={layerScreen}
                hotspots={layerHotspots}
                runtime={runtime}
                screensById={screensById}
                hotspotsByScreen={hotspotsByScreen}
                interactiveEnabled={interactiveEnabled}
                mode={mode}
                showHotspots={showHotspots}
                hotspotFlash={hotspotFlash}
                hintOpen={hintOpen}
                hintText={hintText}
                spotlightHotspotId={spotlightHotspotId}
                isHotspotBlocked={isHotspotBlocked}
                isOverlaySurface={isOverlaySurface}
                surfaceRef={surfaceRef}
                onTriggerHotspot={onTriggerHotspot}
                onRevertTransient={onRevertTransient}
              />
            </div>
          </div>
        );
      })}

      {/* 2. Surface Hotspots (strictly in zIndex ASC order) */}
      {hotspots.map((hs) => {
        // Non-pointer triggers run via useEffect (after_timeout / on_key_down)
        if (hs.triggerType === 'after_timeout' || hs.triggerType === 'on_key_down') {
          return null;
        }
        // Hide/disable hotspots nested inside a visibility-bound container that is currently hidden
        const visVarId = hs.actionPayload?.visibilityVariableId;
        if (
          visVarId &&
          Object.prototype.hasOwnProperty.call(runtime.variables, visVarId) &&
          !runtime.variables[visVarId]
        ) {
          return null;
        }

        const isSpotlit = mode === 'player' && interactiveEnabled && spotlightHotspotId === hs.id;
        const blocked = isHotspotBlocked ? isHotspotBlocked(hs) : false;
        const showHintPulse =
          mode === 'player' &&
          interactiveEnabled &&
          !isSpotlit &&
          !blocked &&
          (hotspotFlash || (hintOpen && !spotlightHotspotId));
        const broken = mode === 'live' && isBrokenNavHotspot(hs, screensById);
        const calloutBelow = hs.yPct < 22;
        const spotLabel = (hintText || hs.label || 'Klik di sini').slice(0, 90);
        const trig = hs.triggerType || 'on_click';

        return (
          <div
            key={hs.id}
            className="absolute"
            style={{
              left: `${hs.xPct}%`,
              top: `${hs.yPct}%`,
              width: `${hs.wPct}%`,
              height: `${hs.hPct}%`,
              zIndex: 10,
            }}
          >
            <button
              type="button"
              tabIndex={interactiveEnabled ? 0 : -1}
              title={
                mode === 'live'
                  ? broken
                    ? `${hs.label || 'Hotspot'} (tanpa tujuan)`
                    : `${hs.label || 'Hotspot'}${trig !== 'on_click' ? ` [${trig}]` : ''}`
                  : undefined
              }
              aria-label={hs.label || 'Area interaktif'}
              onClick={(e) => {
                e.stopPropagation();
                if (!interactiveEnabled) return;
                if (trig === 'on_click') {
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                }
              }}
              onPointerDown={(e) => {
                if (!interactiveEnabled) return;
                if (trig === 'mouse_down' || trig === 'touch_down') {
                  e.stopPropagation();
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                } else if (trig === 'on_press') {
                  e.stopPropagation();
                  fireWithOptionalDelay(hs, e.clientX, e.clientY, 'press');
                } else if (trig === 'on_drag') {
                  e.stopPropagation();
                  dragOriginRef.current = {
                    hotspotId: hs.id,
                    x: e.clientX,
                    y: e.clientY,
                    fired: false,
                  };
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore capture failures
                  }
                }
              }}
              onPointerMove={(e) => {
                if (!interactiveEnabled || trig !== 'on_drag') return;
                const drag = dragOriginRef.current;
                if (!drag || drag.hotspotId !== hs.id || drag.fired) return;
                const dx = e.clientX - drag.x;
                const dy = e.clientY - drag.y;
                const dist = Math.hypot(dx, dy);
                if (dist < 22) return;
                const dir = hs.triggerConfig?.dragDirection ?? 'any';
                const matchesDir =
                  dir === 'any' ||
                  (dir === 'left' && dx <= -18) ||
                  (dir === 'right' && dx >= 18) ||
                  (dir === 'up' && dy <= -18) ||
                  (dir === 'down' && dy >= 18);
                if (matchesDir) {
                  drag.fired = true;
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                }
              }}
              onPointerUp={(e) => {
                if (!interactiveEnabled) return;
                if (trig === 'mouse_up' || trig === 'touch_up') {
                  e.stopPropagation();
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                } else if (trig === 'on_press') {
                  e.stopPropagation();
                  onRevertTransient(hs.id);
                } else if (trig === 'on_drag') {
                  dragOriginRef.current = null;
                }
              }}
              onPointerEnter={(e) => {
                if (!interactiveEnabled) return;
                if (trig === 'on_hover') {
                  fireWithOptionalDelay(hs, e.clientX, e.clientY, 'hover');
                } else if (trig === 'mouse_enter') {
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                }
              }}
              onPointerLeave={(e) => {
                if (!interactiveEnabled) return;
                cancelDelay(hs.id);
                if (trig === 'on_hover' || trig === 'on_press') {
                  onRevertTransient(hs.id);
                } else if (trig === 'mouse_leave') {
                  fireWithOptionalDelay(hs, e.clientX, e.clientY);
                }
              }}
              onPointerCancel={() => {
                cancelDelay(hs.id);
                if (trig === 'on_press') onRevertTransient(hs.id);
                if (trig === 'on_drag') dragOriginRef.current = null;
              }}
              className={`w-full h-full transition-all duration-150 focus-visible:outline-2 focus-visible:outline-mz-accent ${
                trig === 'on_drag' ? 'cursor-grab active:cursor-grabbing touch-none' : 'cursor-pointer'
              } ${
                mode === 'live'
                  ? showHotspots
                    ? broken
                      ? 'rounded-[3px] border border-dashed border-amber-500 bg-amber-400/20'
                      : 'rounded-[3px] border border-zinc-900/45 bg-zinc-900/10 hover:bg-zinc-900/25'
                    : 'border border-transparent bg-transparent hover:bg-zinc-900/10'
                  : isSpotlit
                    ? 'ring-4 ring-amber-400/80 bg-amber-300/20 rounded utest-ring-notice'
                    : showHintPulse
                      ? 'ring-2 ring-mz-accent/70 bg-mz-accent/14 rounded-md animate-pulse'
                      : 'bg-transparent'
              }`}
            />
            {isSpotlit && (
              <div
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 w-max max-w-[220px] ${
                  calloutBelow
                    ? 'top-[calc(100%+8px)] flex-col-reverse'
                    : 'bottom-[calc(100%+8px)] flex-col'
                }`}
              >
                <span className="bg-zinc-900 text-white text-[11px] font-semibold leading-snug px-2.5 py-1 rounded-md shadow-md text-center">
                  {spotLabel}
                </span>
                {calloutBelow ? (
                  <ArrowUp
                    className="w-4 h-4 text-amber-500 drop-shadow utest-nudge-down"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowDown
                    className="w-4 h-4 text-amber-500 drop-shadow utest-nudge-up"
                    aria-hidden="true"
                  />
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* 3. Interactive Component Variant Sprites (CHANGE_TO live in-place rendering!) */}
      {interactiveInstances.map((inst) => {
        const stateKey = `${surfaceScreen.id}::${inst.instanceNodeId}`;
        const activeVarId = runtime.activeVariants[stateKey];
        if (!activeVarId || activeVarId === inst.initialVariantScreenId) {
          return null;
        }
        const activeVarScreen = screensById.get(activeVarId);
        if (!activeVarScreen) return null;

        const initVarScreen = inst.initialVariantScreenId
          ? screensById.get(inst.initialVariantScreenId)
          : null;
        const wRatio =
          initVarScreen && initVarScreen.width > 0
            ? activeVarScreen.width / initVarScreen.width
            : 1;
        const hRatio =
          initVarScreen && initVarScreen.height > 0
            ? activeVarScreen.height / initVarScreen.height
            : 1;
        const renderWPct = Math.min(100 - inst.xPct + 40, inst.wPct * wRatio);
        const renderHPct = inst.hPct * hRatio;
        const varHotspots = hotspotsByScreen.get(activeVarScreen.id) ?? [];

        return (
          <div
            key={inst.instanceNodeId}
            onClick={(e) => e.stopPropagation()}
            className="absolute utest-dissolve"
            style={{
              left: `${inst.xPct}%`,
              top: `${inst.yPct}%`,
              width: `${renderWPct}%`,
              height: `${renderHPct}%`,
              zIndex: 18,
            }}
          >
            <img
              src={activeVarScreen.imageUrl}
              alt={activeVarScreen.name}
              draggable={false}
              className="w-full h-full object-fill block select-none pointer-events-none"
            />
            <SurfaceInteractiveLayer
              surfaceScreen={activeVarScreen}
              hotspots={varHotspots}
              runtime={runtime}
              screensById={screensById}
              hotspotsByScreen={hotspotsByScreen}
              interactiveEnabled={interactiveEnabled}
              mode={mode}
              showHotspots={showHotspots}
              hotspotFlash={hotspotFlash}
              hintOpen={hintOpen}
              hintText={hintText}
              spotlightHotspotId={spotlightHotspotId}
              isHotspotBlocked={isHotspotBlocked}
              isOverlaySurface={isOverlaySurface}
              overrideInstanceNodeId={inst.instanceNodeId}
              surfaceRef={surfaceRef}
              onTriggerHotspot={onTriggerHotspot}
              onRevertTransient={onRevertTransient}
            />
          </div>
        );
      })}

      {/* 4. Variable Text, Visibility, Fill/Stroke & Dynamic Size Bindings */}
      {variableBindings.map((b) => {
        const hasVal = Object.prototype.hasOwnProperty.call(runtime.variables, b.variableId);
        const currentVal: PrototypeVariableValue | undefined = hasVal
          ? runtime.variables[b.variableId]
          : undefined;
        // Scale typography proportionally to the rendered stage width using container query units (cqw)
        const cqwFontSize = b.fontSizePx
          ? `${Math.max(0.5, (b.fontSizePx / Math.max(1, surfaceScreen.width)) * 100)}cqw`
          : `${Math.max(0.7, (14 / Math.max(1, surfaceScreen.width)) * 100)}cqw`;
        const maskBg = b.bgColor || '#ffffff';
        const radiusPx = b.borderRadiusPx ? `${b.borderRadiusPx}px` : undefined;

        if (b.kind === 'text') {
          const dynColor =
            b.colorVariableId &&
            Object.prototype.hasOwnProperty.call(runtime.variables, b.colorVariableId) &&
            typeof runtime.variables[b.colorVariableId] === 'string'
              ? String(runtime.variables[b.colorVariableId])
              : undefined;
          const displayText = currentVal !== undefined ? String(currentVal) : (b.defaultText ?? '');
          const textChanged = currentVal !== undefined && displayText !== (b.defaultText ?? '');
          const colorChanged = Boolean(dynColor && dynColor !== (b.color ?? ''));
          if (!textChanged && !colorChanged) return null;

          const maxAvailWPct = Math.max(b.wPct, Math.min(100 - b.xPct - 0.5, 98));
          return (
            <div
              key={`${b.nodeId}-text`}
              className={`pointer-events-none absolute flex ${b.multiline ? 'items-start' : 'items-center'}`}
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                ...(b.multiline
                  ? { width: `${b.wPct}%`, minHeight: `${b.hPct}%` }
                  : {
                      minWidth: `${b.wPct}%`,
                      maxWidth: `${maxAvailWPct}%`,
                      height: `${b.hPct}%`,
                    }),
                zIndex: 16,
                backgroundColor: maskBg,
                fontSize: cqwFontSize,
                lineHeight: 1.25,
                fontWeight: b.fontWeight ?? 400,
                color: dynColor ?? b.color ?? '#111827',
                justifyContent:
                  b.textAlign === 'center'
                    ? 'center'
                    : b.textAlign === 'right'
                      ? 'flex-end'
                      : 'flex-start',
              }}
            >
              <span className={b.multiline ? 'whitespace-pre-wrap break-words w-full' : 'whitespace-nowrap'}>
                {displayText}
              </span>
            </div>
          );
        }

        if (b.kind === 'visible_text') {
          const isNowVisible =
            currentVal !== undefined ? Boolean(currentVal) : Boolean(b.initialVisible);
          if (isNowVisible === Boolean(b.initialVisible)) return null;
          if (!isNowVisible) {
            return (
              <div
                key={`${b.nodeId}-hide`}
                className="pointer-events-none absolute"
                style={{
                  left: `${b.xPct}%`,
                  top: `${b.yPct}%`,
                  width: `${b.wPct}%`,
                  height: `${b.hPct}%`,
                  zIndex: 16,
                  backgroundColor: maskBg,
                }}
              />
            );
          }
          const maxAvailWPct = Math.max(b.wPct, Math.min(100 - b.xPct - 0.5, 98));
          return (
            <div
              key={`${b.nodeId}-show`}
              className={`pointer-events-none absolute flex ${b.multiline ? 'items-start' : 'items-center'}`}
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                ...(b.multiline
                  ? { width: `${b.wPct}%`, minHeight: `${b.hPct}%` }
                  : {
                      minWidth: `${b.wPct}%`,
                      maxWidth: `${maxAvailWPct}%`,
                      height: `${b.hPct}%`,
                    }),
                zIndex: 16,
                fontSize: cqwFontSize,
                lineHeight: 1.25,
                fontWeight: b.fontWeight ?? 400,
                color: b.color ?? '#111827',
                justifyContent:
                  b.textAlign === 'center'
                    ? 'center'
                    : b.textAlign === 'right'
                      ? 'flex-end'
                      : 'flex-start',
              }}
            >
              <span className={b.multiline ? 'whitespace-pre-wrap break-words w-full' : 'whitespace-nowrap'}>
                {b.defaultText ?? ''}
              </span>
            </div>
          );
        }

        if (b.kind === 'visible_layer') {
          const isNowVisible =
            currentVal !== undefined ? Boolean(currentVal) : Boolean(b.initialVisible);
          if (isNowVisible === Boolean(b.initialVisible)) return null;

          // Initially visible -> now hidden: mask with parent background fill color
          if (!isNowVisible) {
            return (
              <div
                key={`${b.nodeId}-layer-hide`}
                className="pointer-events-none absolute"
                style={{
                  left: `${b.xPct}%`,
                  top: `${b.yPct}%`,
                  width: `${b.wPct}%`,
                  height: `${b.hPct}%`,
                  zIndex: 15,
                  backgroundColor: maskBg,
                  borderRadius: radiusPx,
                }}
              />
            );
          }

          // Initially hidden -> now visible: render exported PNG sprite WITH interactive hotspots & bindings!
          const layerScreen = b.layerScreenId ? screensById.get(b.layerScreenId) : null;
          if (!layerScreen) return null;
          const layerHotspots = hotspotsByScreen.get(layerScreen.id) ?? [];
          const hasInteractiveInside =
            layerHotspots.length > 0 || (layerScreen.screenMeta?.variableBindings?.length ?? 0) > 0;
          return (
            <div
              key={`${b.nodeId}-layer`}
              onClick={hasInteractiveInside ? (e) => e.stopPropagation() : undefined}
              className={`absolute utest-dissolve ${hasInteractiveInside ? '' : 'pointer-events-none'}`}
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                width: `${b.wPct}%`,
                height: `${b.hPct}%`,
                zIndex: 17,
                containerType: 'inline-size',
              }}
            >
              <img
                src={layerScreen.imageUrl}
                alt={layerScreen.name}
                draggable={false}
                className="w-full h-full object-fill block select-none pointer-events-none"
              />
              {hasInteractiveInside && (
                <SurfaceInteractiveLayer
                  surfaceScreen={layerScreen}
                  hotspots={layerHotspots}
                  runtime={runtime}
                  screensById={screensById}
                  hotspotsByScreen={hotspotsByScreen}
                  interactiveEnabled={interactiveEnabled}
                  mode={mode}
                  showHotspots={showHotspots}
                  hotspotFlash={hotspotFlash}
                  hintOpen={hintOpen}
                  hintText={hintText}
                  spotlightHotspotId={spotlightHotspotId}
                  isHotspotBlocked={isHotspotBlocked}
                  isOverlaySurface={isOverlaySurface}
                  surfaceRef={surfaceRef}
                  onTriggerHotspot={onTriggerHotspot}
                  onRevertTransient={onRevertTransient}
                />
              )}
            </div>
          );
        }

        if (b.kind === 'fill_color') {
          if (typeof currentVal !== 'string' || !currentVal || currentVal === (b.defaultColor ?? '')) {
            return null;
          }
          return (
            <div
              key={`${b.nodeId}-fill`}
              className="pointer-events-none absolute mix-blend-multiply"
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                width: `${b.wPct}%`,
                height: `${b.hPct}%`,
                zIndex: 8,
                backgroundColor: currentVal,
                borderRadius: radiusPx,
              }}
            />
          );
        }

        if (b.kind === 'stroke_color') {
          if (typeof currentVal !== 'string' || !currentVal || currentVal === (b.defaultColor ?? '')) {
            return null;
          }
          return (
            <div
              key={`${b.nodeId}-stroke`}
              className="pointer-events-none absolute"
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                width: `${b.wPct}%`,
                height: `${b.hPct}%`,
                zIndex: 16,
                boxShadow: `inset 0 0 0 1.5px ${currentVal}`,
                borderRadius: radiusPx,
              }}
            />
          );
        }

        if (b.kind === 'width_px' && typeof currentVal === 'number') {
          if (b.defaultPx !== undefined && Math.abs(currentVal - b.defaultPx) < 0.5) return null;
          const newWPct = Math.max(0, Math.min(100 - b.xPct, (currentVal / Math.max(1, surfaceScreen.width)) * 100));
          const maskWPct = Math.max(b.wPct, newWPct);
          return (
            <div
              key={`${b.nodeId}-wpx`}
              className="pointer-events-none absolute"
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                width: `${maskWPct}%`,
                height: `${b.hPct}%`,
                zIndex: 15,
                backgroundColor: maskBg,
                borderRadius: radiusPx,
              }}
            >
              <div
                className="h-full transition-[width] duration-200"
                style={{
                  width: `${maskWPct > 0 ? Math.min(100, (newWPct / maskWPct) * 100) : 0}%`,
                  backgroundColor: b.color || '#18181b',
                  borderRadius: radiusPx,
                }}
              />
            </div>
          );
        }

        if (b.kind === 'height_px' && typeof currentVal === 'number') {
          if (b.defaultPx !== undefined && Math.abs(currentVal - b.defaultPx) < 0.5) return null;
          const newHPct = Math.max(0, Math.min(100 - b.yPct, (currentVal / Math.max(1, surfaceScreen.height)) * 100));
          const maskHPct = Math.max(b.hPct, newHPct);
          return (
            <div
              key={`${b.nodeId}-hpx`}
              className="pointer-events-none absolute"
              style={{
                left: `${b.xPct}%`,
                top: `${b.yPct}%`,
                width: `${b.wPct}%`,
                height: `${maskHPct}%`,
                zIndex: 15,
                backgroundColor: maskBg,
                borderRadius: radiusPx,
              }}
            >
              <div
                className="w-full transition-[height] duration-200"
                style={{
                  height: `${maskHPct > 0 ? Math.min(100, (newHPct / maskHPct) * 100) : 0}%`,
                  backgroundColor: b.color || '#18181b',
                  borderRadius: radiusPx,
                }}
              />
            </div>
          );
        }

        return null;
      })}
    </>
  );
}

export function getEffectiveScrollDirection(
  screen: Pick<PrototypeScreenDto, 'width' | 'height' | 'scrollDirection'>,
): PrototypeScreenDto['scrollDirection'] {
  if (screen.scrollDirection && screen.scrollDirection !== 'none') {
    return screen.scrollDirection;
  }
  if (screen.width > 0 && screen.height > 0) {
    const isTallMobile = screen.width < 900 && screen.height > screen.width * 2.25;
    const isTallDesktop = screen.width >= 900 && screen.height > screen.width * 0.85;
    if (isTallMobile || isTallDesktop) return 'vertical';
  }
  return 'none';
}

export function PrototypeInteractiveStage({
  screen,
  runtime,
  screensById,
  hotspotsByScreen,
  interactiveEnabled,
  mode,
  showHotspots = false,
  hotspotFlash = false,
  hintOpen = false,
  hintText = '',
  spotlightHotspotId = null,
  isHotspotBlocked,
  missRipple = null,
  stageRef,
  scrollContainerClassName = '',
  stageStyle,
  decodedUrls,
  onTriggerHotspot,
  onRevertTransient,
  onMissClick,
  onCloseTopOverlay,
}: PrototypeInteractiveStageProps) {
  const internalStageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const resolvedStageRef = stageRef ?? internalStageRef;

  const [imgRetry, setImgRetry] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgRetry(0);
    setImgFailed(false);
  }, [screen.id]);

  const activeHotspots = useMemo(
    () => hotspotsByScreen.get(screen.id) ?? [],
    [hotspotsByScreen, screen.id],
  );
  const fixedLayers = screen.screenMeta?.fixedLayers ?? [];
  const effectiveScroll = getEffectiveScrollDirection(screen);
  const isScrollable = effectiveScroll !== 'none';
  const isHorizontalScroll = effectiveScroll === 'horizontal' || effectiveScroll === 'both';

  const overflowClasses =
    effectiveScroll === 'vertical'
      ? 'overflow-y-auto overflow-x-hidden'
      : effectiveScroll === 'horizontal'
        ? 'overflow-x-auto overflow-y-hidden'
        : effectiveScroll === 'both'
          ? 'overflow-auto'
          : 'overflow-hidden';

  const transitionCls = getTransitionClassName(runtime.lastTransition.type);
  const transDurationStyle = runtime.lastTransition.durationMs
    ? ({ '--utest-trans-ms': `${runtime.lastTransition.durationMs}ms` } as React.CSSProperties)
    : undefined;

  const viewportAspectStyle: React.CSSProperties | undefined =
    isScrollable && screen.screenMeta?.viewportHeight && screen.screenMeta.viewportHeight > 0
      ? { aspectRatio: `${screen.width} / ${screen.screenMeta.viewportHeight}` }
      : !isScrollable
        ? { aspectRatio: `${screen.width} / ${screen.height}` }
        : undefined;

  return (
    <div
      className={`relative flex flex-col bg-white ${scrollContainerClassName}`}
      style={{ ...viewportAspectStyle, ...stageStyle }}
    >
      {/* Scrollable Main Screen Viewport — flex-auto + min-h-0 guarantees scrolling inside max-h containers */}
      <div
        id={mode === 'player' ? 'utest-proto-stage' : undefined}
        ref={resolvedStageRef}
        onClick={(e) => {
          if (!interactiveEnabled || !onMissClick) return;
          onMissClick({
            screenId: screen.id,
            clientX: e.clientX,
            clientY: e.clientY,
            surfaceRect: contentRef.current?.getBoundingClientRect() ?? null,
          });
        }}
        className={`relative w-full flex-auto min-h-0 min-w-0 overscroll-contain ${overflowClasses}`}
        style={isScrollable ? { WebkitOverflowScrolling: 'touch' } : undefined}
      >
        <div
          key={`${screen.id}-${runtime.lastTransition.seq}`}
          ref={contentRef}
          className={`relative shrink-0 ${isHorizontalScroll ? 'min-w-full' : 'w-full'} ${transitionCls}`}
          style={{
            ...(isHorizontalScroll ? { width: `${screen.width}px` } : {}),
            aspectRatio: `${screen.width} / ${screen.height}`,
            containerType: 'inline-size',
            ...transDurationStyle,
          }}
        >
          {imgFailed ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-50 text-zinc-600 p-4 text-center">
              <ShieldAlert className="w-6 h-6 text-amber-500" aria-hidden="true" />
              <p className="text-xs font-medium">Gambar screen gagal dimuat</p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setImgFailed(false);
                  setImgRetry((r) => r + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-mz-accent text-white text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Muat Ulang
              </button>
            </div>
          ) : (
            <img
              src={
                imgRetry > 0
                  ? `${screen.imageUrl}${screen.imageUrl.includes('?') ? '&' : '?'}r=${imgRetry}`
                  : screen.imageUrl
              }
              alt={screen.name}
              width={screen.width}
              height={screen.height}
              fetchPriority="high"
              decoding={decodedUrls?.has(screen.imageUrl) ? 'sync' : 'async'}
              draggable={false}
              onError={() => {
                if (imgRetry < 1) {
                  window.setTimeout(() => setImgRetry((r) => r + 1), 800);
                } else {
                  setImgFailed(true);
                }
              }}
              className="w-full h-full object-fill block select-none pointer-events-none"
            />
          )}

          <SurfaceInteractiveLayer
            surfaceScreen={screen}
            hotspots={activeHotspots}
            runtime={runtime}
            screensById={screensById}
            hotspotsByScreen={hotspotsByScreen}
            interactiveEnabled={interactiveEnabled}
            mode={mode}
            showHotspots={showHotspots}
            hotspotFlash={hotspotFlash}
            hintOpen={hintOpen}
            hintText={hintText}
            spotlightHotspotId={spotlightHotspotId}
            isHotspotBlocked={isHotspotBlocked}
            isOverlaySurface={false}
            surfaceRef={contentRef}
            onTriggerHotspot={onTriggerHotspot}
            onRevertTransient={onRevertTransient}
          />

          {missRipple && (
            <span
              key={missRipple.key}
              aria-hidden="true"
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-mz-accent/60 bg-mz-accent/10 utest-ripple-once z-30"
              style={{ left: `${missRipple.x}%`, top: `${missRipple.y}%` }}
            />
          )}
        </div>
      </div>

      {/* Viewport-Locked Fixed / Sticky Layers (stay pinned when screen scrolls!) */}
      {fixedLayers.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
          {fixedLayers.map((layer) => {
            const layerScreen = layer.layerScreenId ? screensById.get(layer.layerScreenId) : null;
            if (!layerScreen) return null;
            const layerHotspots = hotspotsByScreen.get(layerScreen.id) ?? [];
            const posStyle: React.CSSProperties =
              layer.pin === 'bottom'
                ? { left: `${layer.xPct}%`, bottom: 0, width: `${layer.wPct}%` }
                : layer.pin === 'top'
                  ? { left: `${layer.xPct}%`, top: 0, width: `${layer.wPct}%` }
                  : { left: `${layer.xPct}%`, top: `${layer.yPct}%`, width: `${layer.wPct}%` };

            return (
              <div
                key={layer.layerNodeId}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute"
                style={{
                  ...posStyle,
                  aspectRatio: `${layerScreen.width} / ${layerScreen.height}`,
                }}
              >
                <img
                  src={layerScreen.imageUrl}
                  alt={layerScreen.name}
                  draggable={false}
                  className="w-full h-full object-fill block select-none pointer-events-none"
                />
                <SurfaceInteractiveLayer
                  surfaceScreen={layerScreen}
                  hotspots={layerHotspots}
                  runtime={runtime}
                  screensById={screensById}
                  hotspotsByScreen={hotspotsByScreen}
                  interactiveEnabled={interactiveEnabled}
                  mode={mode}
                  showHotspots={showHotspots}
                  hotspotFlash={hotspotFlash}
                  hintOpen={hintOpen}
                  hintText={hintText}
                  spotlightHotspotId={spotlightHotspotId}
                  isHotspotBlocked={isHotspotBlocked}
                  isOverlaySurface={false}
                  surfaceRef={contentRef}
                  onTriggerHotspot={onTriggerHotspot}
                  onRevertTransient={onRevertTransient}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Viewport-Locked Overlay Stack (stays inside visible viewport even after scrolling!) */}
      {runtime.overlayStack.map((ov: OverlayEntry, idx: number) => {
        const ovScreen = screensById.get(ov.screenId);
        if (!ovScreen) return null;
        const isTop = idx === runtime.overlayStack.length - 1;
        return (
          <OverlayStackLayer
            key={`${ov.screenId}-${idx}`}
            entry={ov}
            overlayScreen={ovScreen}
            baseScreen={screen}
            isTop={isTop}
            zIndex={30 + idx * 5}
            runtime={runtime}
            screensById={screensById}
            hotspotsByScreen={hotspotsByScreen}
            interactiveEnabled={interactiveEnabled && isTop}
            mode={mode}
            showHotspots={showHotspots}
            hotspotFlash={hotspotFlash}
            hintOpen={hintOpen}
            hintText={hintText}
            spotlightHotspotId={spotlightHotspotId}
            isHotspotBlocked={isHotspotBlocked}
            onTriggerHotspot={onTriggerHotspot}
            onRevertTransient={onRevertTransient}
            onMissClick={onMissClick}
            onCloseTopOverlay={onCloseTopOverlay}
          />
        );
      })}
    </div>
  );
}

interface OverlayStackLayerProps {
  entry: OverlayEntry;
  overlayScreen: PrototypeScreenDto;
  baseScreen: PrototypeScreenDto;
  isTop: boolean;
  zIndex: number;
  runtime: PrototypeRuntimeState;
  screensById: Map<string, PrototypeScreenDto>;
  hotspotsByScreen: Map<string, PrototypeHotspotDto[]>;
  interactiveEnabled: boolean;
  mode: 'player' | 'live';
  showHotspots: boolean;
  hotspotFlash: boolean;
  hintOpen: boolean;
  hintText: string;
  spotlightHotspotId: string | null;
  isHotspotBlocked?: (hs: PrototypeHotspotDto) => boolean;
  onTriggerHotspot: (hs: PrototypeHotspotDto, meta: HotspotTriggerMeta) => void;
  onRevertTransient: (hotspotId: string) => void;
  onMissClick?: (meta: MissClickMeta) => void;
  onCloseTopOverlay?: () => void;
}

function OverlayStackLayer({
  entry,
  overlayScreen,
  baseScreen,
  isTop,
  zIndex,
  runtime,
  screensById,
  hotspotsByScreen,
  interactiveEnabled,
  mode,
  showHotspots,
  hotspotFlash,
  hintOpen,
  hintText,
  spotlightHotspotId,
  isHotspotBlocked,
  onTriggerHotspot,
  onRevertTransient,
  onMissClick,
  onCloseTopOverlay,
}: OverlayStackLayerProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [imgRetry, setImgRetry] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgRetry(0);
    setImgFailed(false);
  }, [overlayScreen.id]);

  const ovHotspots = useMemo(
    () => hotspotsByScreen.get(overlayScreen.id) ?? [],
    [hotspotsByScreen, overlayScreen.id],
  );

  const widthPct = Math.min(
    100,
    Math.max(12, Math.round((overlayScreen.width / Math.max(1, baseScreen.width)) * 1000) / 10),
  );
  const isManual = entry.position === 'manual' && entry.relativeX !== undefined && entry.relativeY !== undefined;
  const backdropBg =
    entry.backdropColor !== null
      ? entry.backdropColor
      : isManual
        ? 'transparent'
        : 'rgba(9, 9, 11, 0.42)';
  const transCls = getTransitionClassName(entry.transitionType);

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        if (isTop && entry.closeOutside && onCloseTopOverlay) {
          onCloseTopOverlay();
        }
      }}
      className={`absolute inset-0 ${isManual ? '' : `flex p-2 ${getOverlayFlexAlignment(entry.position)}`}`}
      style={{
        zIndex,
        backgroundColor: backdropBg,
      }}
    >
      <div
        ref={overlayRef}
        onClick={(e) => {
          e.stopPropagation();
          if (!interactiveEnabled || !onMissClick) return;
          onMissClick({
            screenId: overlayScreen.id,
            clientX: e.clientX,
            clientY: e.clientY,
            surfaceRect: overlayRef.current?.getBoundingClientRect() ?? null,
          });
        }}
        className={`relative rounded-xl overflow-hidden shadow-lg max-w-full max-h-full ${transCls}`}
        style={{
          width: `${widthPct}%`,
          aspectRatio: `${overlayScreen.width} / ${overlayScreen.height}`,
          containerType: 'inline-size',
          ...(isManual
            ? {
                position: 'absolute',
                left: `${Math.max(0, Math.min(100 - widthPct, entry.relativeX ?? 0))}%`,
                top: `${Math.max(0, Math.min(95, entry.relativeY ?? 0))}%`,
              }
            : {}),
        }}
      >
        {mode === 'live' && isTop && onCloseTopOverlay && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseTopOverlay();
            }}
            aria-label="Tutup overlay"
            className="absolute top-1 right-1 z-30 p-1 rounded-full bg-zinc-900/75 text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}

        {imgFailed ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-zinc-50 text-zinc-600 p-4 text-center">
            <ShieldAlert className="w-5 h-5 text-amber-500" aria-hidden="true" />
            <p className="text-xs font-medium">Overlay gagal dimuat</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setImgFailed(false);
                setImgRetry((r) => r + 1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mz-accent text-white text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Muat Ulang
            </button>
          </div>
        ) : (
          <img
            src={
              imgRetry > 0
                ? `${overlayScreen.imageUrl}${overlayScreen.imageUrl.includes('?') ? '&' : '?'}r=${imgRetry}`
                : overlayScreen.imageUrl
            }
            alt={overlayScreen.name}
            width={overlayScreen.width}
            height={overlayScreen.height}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => {
              if (imgRetry < 1) {
                window.setTimeout(() => setImgRetry((r) => r + 1), 800);
              } else {
                setImgFailed(true);
              }
            }}
            className="w-full h-full object-fill block select-none pointer-events-none"
          />
        )}

        <SurfaceInteractiveLayer
          surfaceScreen={overlayScreen}
          hotspots={ovHotspots}
          runtime={runtime}
          screensById={screensById}
          hotspotsByScreen={hotspotsByScreen}
          interactiveEnabled={interactiveEnabled}
          mode={mode}
          showHotspots={showHotspots}
          hotspotFlash={hotspotFlash}
          hintOpen={hintOpen}
          hintText={hintText}
          spotlightHotspotId={spotlightHotspotId}
          isHotspotBlocked={isHotspotBlocked}
          isOverlaySurface={true}
          surfaceRef={overlayRef}
          onTriggerHotspot={onTriggerHotspot}
          onRevertTransient={onRevertTransient}
        />
      </div>
    </div>
  );
}
