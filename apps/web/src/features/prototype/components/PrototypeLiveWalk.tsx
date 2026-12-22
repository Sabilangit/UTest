import { useEffect, useMemo, useState } from 'react';
import type {
  MissionCheckpoint,
  PrototypeHotspotDto,
  PrototypeScreenDto,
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
  X,
} from 'lucide-react';

interface PrototypeLiveWalkProps {
  screens: PrototypeScreenDto[];
  hotspots: PrototypeHotspotDto[];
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
  hotspots,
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
  const screenById = useMemo(() => new Map(screens.map((s) => [s.id, s])), [screens]);
  const [currentId, setCurrentId] = useState<string | null>(
    activeScreenId ?? screens[0]?.id ?? null,
  );
  const [history, setHistory] = useState<string[]>([]);
  const [overlayId, setOverlayId] = useState<string | null>(null);
  const [overlayPos, setOverlayPos] = useState<'center' | 'bottom' | 'top_left'>('center');
  const [showHotspots, setShowHotspots] = useState(true);
  const [recording, setRecording] = useState(false);
  const [recordedIds, setRecordedIds] = useState<string[]>([]);
  const [lastHotspot, setLastHotspot] = useState<PrototypeHotspotDto | null>(null);
  const [lastAutoSignal, setLastAutoSignal] = useState(0);

  useEffect(() => {
    if (autoStartSignal > 0 && autoStartSignal !== lastAutoSignal) {
      setLastAutoSignal(autoStartSignal);
      const startTarget =
        (missionStartScreenId && screenById.has(missionStartScreenId)
          ? missionStartScreenId
          : null) ??
        (activeScreenId && screenById.has(activeScreenId) ? activeScreenId : null) ??
        screens[0]?.id ??
        null;
      if (startTarget) {
        setCurrentId(startTarget);
        setOverlayId(null);
        setHistory([]);
        setRecording(true);
        setRecordedIds([startTarget]);
        setLastHotspot(null);
        onSelectScreen(startTarget);
      }
    }
  }, [autoStartSignal, lastAutoSignal, missionStartScreenId, activeScreenId, screenById, screens, onSelectScreen]);

  useEffect(() => {
    if (activeScreenId && screenById.has(activeScreenId) && activeScreenId !== currentId) {
      setCurrentId(activeScreenId);
      setOverlayId(null);
      if (recording) {
        setRecordedIds((prev) =>
          prev[prev.length - 1] === activeScreenId ? prev : [...prev, activeScreenId],
        );
      }
    } else if (!currentId && screens[0]) {
      setCurrentId(screens[0].id);
    }
  }, [activeScreenId, screenById, screens, currentId, recording]);

  const currentScreen = (currentId ? screenById.get(currentId) : null) ?? screens[0] ?? null;
  const overlayScreen = overlayId ? screenById.get(overlayId) ?? null : null;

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
      (missionStartScreenId && screenById.has(missionStartScreenId) ? missionStartScreenId : null) ??
      screens[0]?.id ??
      null;
    setHistory([]);
    setOverlayId(null);
    setLastHotspot(null);
    if (resetTarget) {
      setCurrentId(resetTarget);
      onSelectScreen(resetTarget);
      setRecordedIds(recording ? [resetTarget] : []);
    } else {
      setRecordedIds([]);
    }
  };

  const pushRecorded = (screenId: string) => {
    if (!recording) return;
    setRecordedIds((prev) => (prev[prev.length - 1] === screenId ? prev : [...prev, screenId]));
  };

  const handleHotspotClick = (hs: PrototypeHotspotDto) => {
    setLastHotspot(hs);
    if (hs.actionType === 'close_overlay') {
      setOverlayId(null);
      return;
    }
    if (hs.actionType === 'back') {
      if (overlayId) {
        setOverlayId(null);
        return;
      }
      if (history.length > 0) {
        const prev = history[history.length - 1];
        setHistory((h) => h.slice(0, -1));
        setCurrentId(prev);
        onSelectScreen(prev);
        pushRecorded(prev);
      }
      return;
    }
    if (!hs.targetScreenId || !screenById.has(hs.targetScreenId)) return;

    if (hs.actionType === 'overlay') {
      setOverlayId(hs.targetScreenId);
      setOverlayPos(hs.overlayPosition || 'center');
      pushRecorded(hs.targetScreenId);
      return;
    }

    if (currentScreen && hs.targetScreenId !== currentScreen.id) {
      setHistory((h) => [...h, currentScreen.id]);
    }
    setOverlayId(null);
    setCurrentId(hs.targetScreenId);
    onSelectScreen(hs.targetScreenId);
    pushRecorded(hs.targetScreenId);
  };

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

  const renderHotspots = (screen: PrototypeScreenDto) =>
    (hotspotsByScreen.get(screen.id) ?? []).map((hs) => {
      const broken =
        (hs.actionType === 'navigate' || hs.actionType === 'overlay') &&
        (!hs.targetScreenId || !screenById.has(hs.targetScreenId));
      return (
        <button
          key={hs.id}
          type="button"
          title={broken ? `${hs.label || 'Hotspot'} (tanpa tujuan)` : hs.label || 'Hotspot'}
          onClick={() => handleHotspotClick(hs)}
          className={`absolute rounded-[3px] transition-colors cursor-pointer ${
            showHotspots
              ? broken
                ? 'border border-dashed border-amber-500 bg-amber-400/20'
                : 'border border-zinc-900/45 bg-zinc-900/10 hover:bg-zinc-900/25'
              : 'border border-transparent bg-transparent hover:bg-zinc-900/10'
          }`}
          style={{
            left: `${hs.xPct}%`,
            top: `${hs.yPct}%`,
            width: `${hs.wPct}%`,
            height: `${hs.hPct}%`,
          }}
        />
      );
    });

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]">
      {/* Live Walk Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            disabled={history.length === 0 && !overlayId}
            onClick={() => {
              if (overlayId) {
                setOverlayId(null);
                return;
              }
              const prev = history[history.length - 1];
              if (!prev) return;
              setHistory((h) => h.slice(0, -1));
              setCurrentId(prev);
              onSelectScreen(prev);
              pushRecorded(prev);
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
                const s = screenById.get(id);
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
      <div className="utest-dot-grid p-4 flex justify-center overflow-auto max-h-[460px] relative">
        <div
          className={`relative border border-zinc-200 bg-white shadow-sm shrink-0 ${
            currentScreen.scrollDirection === 'vertical' ? 'overflow-y-auto max-h-[420px]' : ''
          }`}
          style={{
            width: currentScreen.width > currentScreen.height ? '100%' : '260px',
            maxWidth: '100%',
            aspectRatio:
              currentScreen.scrollDirection === 'vertical'
                ? undefined
                : `${currentScreen.width} / ${currentScreen.height}`,
          }}
        >
          <div
            className="relative w-full"
            style={{
              aspectRatio: `${currentScreen.width} / ${currentScreen.height}`,
            }}
          >
            <img
              src={currentScreen.imageUrl}
              alt={currentScreen.name}
              draggable={false}
              className="w-full h-full object-fill block pointer-events-none"
            />
            {renderHotspots(currentScreen)}
          </div>

          {overlayScreen && (
            <div
              className={`absolute inset-0 bg-zinc-950/40 flex p-2 ${
                overlayPos === 'bottom'
                  ? 'items-end justify-center'
                  : overlayPos === 'top_left'
                    ? 'items-start justify-start'
                    : 'items-center justify-center'
              }`}
              onClick={() => setOverlayId(null)}
            >
              <div
                className="relative max-w-[92%] max-h-[90%] rounded-lg overflow-hidden shadow-lg bg-white"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setOverlayId(null)}
                  aria-label="Tutup overlay"
                  className="absolute top-1 right-1 z-10 p-1 rounded-full bg-zinc-900/75 text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
                <div
                  className="relative w-full"
                  style={{
                    width: overlayScreen.width > overlayScreen.height ? '280px' : '210px',
                    aspectRatio: `${overlayScreen.width} / ${overlayScreen.height}`,
                  }}
                >
                  <img
                    src={overlayScreen.imageUrl}
                    alt={overlayScreen.name}
                    draggable={false}
                    className="w-full h-full object-fill block pointer-events-none"
                  />
                  {renderHotspots(overlayScreen)}
                </div>
              </div>
            </div>
          )}
        </div>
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
                const scr = screenById.get(id);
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
