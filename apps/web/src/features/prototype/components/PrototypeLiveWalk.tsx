import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MissionCheckpoint,
  PrototypeHotspotDto,
  PrototypeScreenDto,
  PrototypeVariableModesMap,
  PrototypeVariableValue,
} from '@utest/shared';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Flag,
  MapPin,
  RotateCcw,
  Route,
  Square,
} from 'lucide-react';
import {
  buildScreenLookups,
  createInitialRuntimeState,
  executeHotspotInRuntime,
  revertTransientState,
  type PrototypeRuntimeState,
} from '../engine/prototypeRuntime.js';
import {
  getEffectiveScrollDirection,
  PrototypeInteractiveStage,
  type HotspotTriggerMeta,
} from './PrototypeInteractiveStage.js';

interface PrototypeLiveWalkProps {
  screens: PrototypeScreenDto[];
  allScreens?: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
  initialVariables?: Record<string, PrototypeVariableValue>;
  variableModes?: PrototypeVariableModesMap;
  activeScreenId: string | null;
  missionStartScreenId: string;
  missionSuccessType: string;
  missionSuccessValue: string;
  autoStartSignal?: number;
  onSelectScreen: (screenId: string) => void;
  onSetStartScreen: (screenId: string) => void;
  onSetGoalScreen: (screenId: string) => void;
  onSetGoalHotspot: (hotspot: PrototypeHotspotDto) => void;
  onApplyRecordedPath: (payload: {
    startScreenId: string;
    goalScreenId: string;
    allowedScreenIds: string[];
    checkpoints: MissionCheckpoint[];
  }) => void;
}

export function PrototypeLiveWalk({
  screens,
  allScreens,
  hotspots,
  initialVariables,
  variableModes,
  activeScreenId,
  missionStartScreenId,
  missionSuccessType,
  missionSuccessValue,
  autoStartSignal = 0,
  onSelectScreen,
  onSetStartScreen,
  onSetGoalScreen,
  onSetGoalHotspot,
  onApplyRecordedPath,
}: PrototypeLiveWalkProps) {
  const fullScreenPool = allScreens ?? screens;
  const lookups = useMemo(() => buildScreenLookups(fullScreenPool), [fullScreenPool]);
  const { screensById, screensByFigmaId, sectionFirstScreenId } = lookups;

  const [runtime, setRuntime] = useState<PrototypeRuntimeState>(() =>
    createInitialRuntimeState(activeScreenId ?? screens[0]?.id ?? null, initialVariables, screensById),
  );
  const [showHotspots, setShowHotspots] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recordedIds, setRecordedIds] = useState<string[]>([]);
  const [lastHotspot, setLastHotspot] = useState<PrototypeHotspotDto | null>(null);
  const [lastAutoSignal, setLastAutoSignal] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const transientSnapshotsRef = useRef<Map<string, Record<string, string>>>(new Map());

  useEffect(() => {
    if (autoStartSignal > 0 && autoStartSignal !== lastAutoSignal) {
      setLastAutoSignal(autoStartSignal);
      const startTarget =
        (missionStartScreenId && screensById.has(missionStartScreenId)
          ? missionStartScreenId
          : null) ??
        (activeScreenId && screensById.has(activeScreenId) ? activeScreenId : null) ??
        screens[0]?.id ??
        null;
      if (startTarget) {
        setRuntime(createInitialRuntimeState(startTarget, initialVariables, screensById));
        setRecording(true);
        setRecordedIds([startTarget]);
        setLastHotspot(null);
        onSelectScreen(startTarget);
      }
    }
  }, [
    autoStartSignal,
    lastAutoSignal,
    missionStartScreenId,
    activeScreenId,
    screensById,
    screens,
    initialVariables,
    onSelectScreen,
  ]);

  useEffect(() => {
    if (
      activeScreenId &&
      screensById.has(activeScreenId) &&
      activeScreenId !== runtime.currentScreenId
    ) {
      setRuntime((prev) => ({
        ...prev,
        currentScreenId: activeScreenId,
        overlayStack: [],
      }));
      if (recording) {
        setRecordedIds((prev) =>
          prev[prev.length - 1] === activeScreenId ? prev : [...prev, activeScreenId],
        );
      }
    } else if (!runtime.currentScreenId && screens[0]) {
      setRuntime((prev) => ({ ...prev, currentScreenId: screens[0].id }));
    }
  }, [activeScreenId, screensById, screens, runtime.currentScreenId, recording]);

  const currentScreen =
    (runtime.currentScreenId ? screensById.get(runtime.currentScreenId) : null) ??
    screens[0] ??
    null;
  const topOverlay = runtime.overlayStack[runtime.overlayStack.length - 1] ?? null;
  const overlayScreen = topOverlay ? screensById.get(topOverlay.screenId) ?? null : null;

  const hotspotsByScreen = useMemo(() => {
    const map = new Map<string, PrototypeHotspotDto[]>();
    for (const h of hotspots) {
      const list = map.get(h.screenId);
      if (list) list.push(h);
      else map.set(h.screenId, [h]);
    }
    return map;
  }, [hotspots]);

  const startRecording = () => {
    if (!currentScreen) return;
    setRecording(true);
    setRecordedIds([currentScreen.id]);
    setLastHotspot(null);
  };

  const stopRecording = () => {
    setRecording(false);
  };

  const resetWalk = () => {
    const resetTarget =
      (missionStartScreenId && screensById.has(missionStartScreenId)
        ? missionStartScreenId
        : null) ??
      screens[0]?.id ??
      null;
    setRuntime(createInitialRuntimeState(resetTarget, initialVariables, screensById));
    setLastHotspot(null);
    if (resetTarget) {
      onSelectScreen(resetTarget);
      setRecordedIds(recording ? [resetTarget] : []);
    } else {
      setRecordedIds([]);
    }
  };

  const pushRecorded = useCallback(
    (screenId: string) => {
      if (!recording) return;
      setRecordedIds((prev) => (prev[prev.length - 1] === screenId ? prev : [...prev, screenId]));
    },
    [recording],
  );

  const handleTriggerHotspot = useCallback(
    (hs: PrototypeHotspotDto, meta: HotspotTriggerMeta) => {
      setLastHotspot(hs);
      setRuntime((prev) => {
        if (meta.transientKind) {
          transientSnapshotsRef.current.set(hs.id, { ...prev.activeVariants });
        }
        const { nextState, effects } = executeHotspotInRuntime(prev, hs, {
          screensById,
          screensByFigmaId,
          sectionFirstScreenId,
          sourceScreenId: meta.sourceScreenId,
          overrideInstanceNodeId: meta.overrideInstanceNodeId,
          currentScrollTop: stageRef.current?.scrollTop ?? 0,
          currentScrollLeft: stageRef.current?.scrollLeft ?? 0,
          transientKind: meta.transientKind,
          variableModes,
        });

        for (const eff of effects) {
          if (eff.type === 'screen_entered') {
            if (!eff.isOverlay) onSelectScreen(eff.screenId);
            pushRecorded(eff.screenId);
            if (!eff.isOverlay && !eff.preserveScroll && stageRef.current) {
              stageRef.current.scrollTo({ top: 0, left: 0 });
            }
          } else if (eff.type === 'scroll_to' && stageRef.current) {
            const el = stageRef.current;
            el.scrollTo({
              left: (eff.xPct / 100) * el.scrollWidth,
              top: (eff.yPct / 100) * el.scrollHeight,
              behavior: 'smooth',
            });
          } else if (eff.type === 'restore_scroll' && stageRef.current) {
            stageRef.current.scrollTo({ top: eff.scrollTop, left: eff.scrollLeft });
          } else if (eff.type === 'open_url') {
            window.open(eff.url, '_blank', 'noopener,noreferrer');
          }
        }
        return nextState;
      });
    },
    [screensById, screensByFigmaId, sectionFirstScreenId, onSelectScreen, pushRecorded],
  );

  const handleRevertTransient = useCallback((hotspotId: string) => {
    const snap = transientSnapshotsRef.current.get(hotspotId) ?? null;
    transientSnapshotsRef.current.delete(hotspotId);
    setRuntime((prev) => revertTransientState(prev, hotspotId, snap));
  }, []);

  if (!currentScreen) {
    return (
      <div className="bg-ios-surface border border-ios-sep rounded-2xl p-8 text-center text-xs text-ios-secondary shadow-[var(--ios-shadow-card)]">
        Impor atau unggah screen terlebih dahulu di Step 1.
      </div>
    );
  }

  const effectiveActiveId = overlayScreen?.id ?? currentScreen.id;
  const effectiveActiveScreen = overlayScreen ?? currentScreen;
  const isStart = effectiveActiveId === missionStartScreenId;
  const isGoal =
    missionSuccessType === 'screen_reached' && missionSuccessValue === effectiveActiveId;
  const uniqueRecorded = Array.from(new Set(recordedIds));

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]">
      {/* Live Walk Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            disabled={runtime.historyStack.length === 0 && runtime.overlayStack.length === 0}
            onClick={() => {
              if (runtime.overlayStack.length > 0) {
                setRuntime((prev) => ({
                  ...prev,
                  overlayStack: prev.overlayStack.slice(0, -1),
                }));
                return;
              }
              const prevEntry = runtime.historyStack[runtime.historyStack.length - 1];
              if (!prevEntry) return;
              setRuntime((prev) => ({
                ...prev,
                currentScreenId: prevEntry.screenId,
                historyStack: prev.historyStack.slice(0, -1),
              }));
              onSelectScreen(prevEntry.screenId);
              pushRecorded(prevEntry.screenId);
            }}
            aria-label="Kembali ke screen sebelumnya"
            className="p-1 rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-medium text-ios-ink truncate max-w-[150px] tabular-nums">
            {effectiveActiveScreen.orderIndex}. {effectiveActiveScreen.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowHotspots((v) => !v)}
            title={showHotspots ? 'Sembunyikan area klik' : 'Tampilkan area klik'}
            className="p-1.5 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink hover:bg-ios-fill cursor-pointer"
          >
            {showHotspots ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={resetWalk}
            title="Ulang dari Screen Mulai"
            className="p-1.5 rounded-lg border border-ios-sep bg-ios-surface text-ios-secondary hover:text-ios-ink hover:bg-ios-fill cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {recording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px] font-medium cursor-pointer utest-pressable"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              Berhenti
            </button>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ios-primary text-ios-primary-fg text-[11px] font-medium hover:bg-ios-primary-hover cursor-pointer utest-pressable"
            >
              <Circle className="w-2.5 h-2.5 fill-rose-500 text-rose-500" />
              Rekam Jalur
            </button>
          )}
        </div>
      </div>

      {/* Recorded Path Breadcrumb */}
      {(recording || recordedIds.length > 0) && (
        <div className="px-3.5 py-2 border-b border-ios-sep bg-ios-fill-secondary/60 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-ios-ink tabular-nums">
              {recording && (
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" aria-hidden="true" />
              )}
              Jalur: {recordedIds.length} langkah
            </span>
            {recordedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setRecordedIds([])}
                className="text-ios-secondary hover:text-ios-ink cursor-pointer"
              >
                Hapus
              </button>
            )}
          </div>
          {recordedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-ios-secondary">
              {recordedIds.map((id, idx) => {
                const s = screensById.get(id);
                return (
                  <span key={`${id}-${idx}`} className="inline-flex items-center gap-1">
                    {idx > 0 && <span className="opacity-50">→</span>}
                    <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep text-ios-ink tabular-nums">
                      {s ? `${s.orderIndex}. ${s.name}` : 'Screen'}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Interactive Stage */}
      <div className="utest-dot-grid p-4 flex justify-center overflow-auto max-h-[480px] relative">
        <PrototypeInteractiveStage
          screen={currentScreen}
          runtime={runtime}
          screensById={screensById}
          hotspotsByScreen={hotspotsByScreen}
          interactiveEnabled={true}
          mode="live"
          showHotspots={showHotspots}
          stageRef={stageRef}
          scrollContainerClassName={`border border-zinc-200 shadow-sm shrink-0 overflow-hidden ${
            getEffectiveScrollDirection(currentScreen) !== 'none' ? 'max-h-[420px]' : ''
          }`}
          stageStyle={{
            width: currentScreen.width > currentScreen.height ? '100%' : '260px',
            maxWidth: '100%',
          }}
          onTriggerHotspot={handleTriggerHotspot}
          onRevertTransient={handleRevertTransient}
          onCloseTopOverlay={() =>
            setRuntime((prev) => ({
              ...prev,
              overlayStack: prev.overlayStack.slice(0, -1),
            }))
          }
        />
      </div>

      {/* Quick Assign Actions */}
      <div className="p-3 border-t border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={() => onSetStartScreen(effectiveActiveId)}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer utest-pressable ${
            isStart
              ? 'border-zinc-900 bg-zinc-900 text-white'
              : 'border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill'
          }`}
        >
          <MapPin className="w-3 h-3" />
          Set Mulai
        </button>

        <button
          type="button"
          onClick={() => onSetGoalScreen(effectiveActiveId)}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer utest-pressable ${
            isGoal
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill'
          }`}
        >
          <Flag className="w-3 h-3" />
          Set Tujuan
        </button>

        {lastHotspot && (
          <button
            type="button"
            onClick={() => onSetGoalHotspot(lastHotspot)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill font-medium cursor-pointer utest-pressable"
            title={`Jadikan "${lastHotspot.label || 'Hotspot'}" sebagai target sukses`}
          >
            <CheckCircle2 className="w-3 h-3" />
            Target Hotspot
          </button>
        )}

        {uniqueRecorded.length >= 2 && (
          <button
            type="button"
            onClick={() => {
              const stepIds = uniqueRecorded.slice(1, 11);
              const checkpoints: MissionCheckpoint[] = stepIds.map((id, i) => {
                const scr = screensById.get(id);
                return {
                  id: `cp_${Date.now()}_${i}`,
                  label: (scr ? `${scr.orderIndex}. ${scr.name}` : `Langkah ${i + 1}`).slice(0, 160),
                  type: 'url_contains',
                  value: id,
                  required: true,
                };
              });
              onApplyRecordedPath({
                startScreenId: recordedIds[0],
                goalScreenId: recordedIds[recordedIds.length - 1],
                allowedScreenIds: uniqueRecorded,
                checkpoints,
              });
              setRecording(false);
            }}
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer utest-pressable tabular-nums"
          >
            <Route className="w-3 h-3" />
            Terapkan Alur ({Math.min(10, Math.max(1, uniqueRecorded.length - 1))})
          </button>
        )}
      </div>
    </div>
  );
}
