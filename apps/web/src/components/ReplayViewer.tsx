import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import {
  Ban,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  FastForward,
  Film,
  Lightbulb,
  Play,
  ShieldAlert,
  SkipForward,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  buildFrictionHighlightWindows,
  type FrictionHighlightSegment,
} from '@utest/shared';
import { EmptyState } from './EmptyState.js';

export interface TimelineMarker {
  type:
    | 'task_start'
    | 'hint_opened'
    | 'wrong_click'
    | 'off_path'
    | 'rage_click'
    | 'dead_click'
    | 'task_end'
    | 'note';
  label: string;
  timestampMs: number;
}

const MARKER_STYLE: Record<
  TimelineMarker['type'],
  { icon: typeof Play; cls: string; pinCls: string }
> = {
  task_start: {
    icon: Play,
    cls: 'bg-mz-tile text-mz-ink border-mz-border hover:bg-mz-tile/80',
    pinCls: 'bg-zinc-700 dark:bg-zinc-300',
  },
  hint_opened: {
    icon: Lightbulb,
    cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    pinCls: 'bg-amber-500',
  },
  wrong_click: {
    icon: ShieldAlert,
    cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    pinCls: 'bg-rose-600',
  },
  off_path: {
    icon: CornerUpLeft,
    cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    pinCls: 'bg-amber-500',
  },
  rage_click: {
    icon: Zap,
    cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    pinCls: 'bg-rose-600',
  },
  dead_click: {
    icon: Ban,
    cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    pinCls: 'bg-amber-600',
  },
  task_end: {
    icon: CheckCircle2,
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    pinCls: 'bg-emerald-600',
  },
  note: {
    icon: Bookmark,
    cls: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100/70 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
    pinCls: 'bg-sky-600',
  },
};

export function formatOffset(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ReplayViewer({
  events,
  markers,
  seekRequest,
  initialSeekTimestampMs,
  onCaptureMoment,
  autoStartHighlights = false,
  nextIssueSession = null,
  onAutoNextIssueSession,
}: {
  events: unknown[];
  markers: TimelineMarker[];
  seekRequest?: { timestampMs: number; nonce: number } | null;
  initialSeekTimestampMs?: number | null;
  onCaptureMoment?: (timestampMs: number, offsetMs: number) => void;
  autoStartHighlights?: boolean;
  nextIssueSession?: { id: string; participantCode: string } | null;
  onAutoNextIssueSession?: (nextSessionId: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<rrwebPlayer | null>(null);
  const markersRef = useRef<TimelineMarker[]>(markers);
  markersRef.current = markers;
  const onCaptureMomentRef = useRef(onCaptureMoment);
  onCaptureMomentRef.current = onCaptureMoment;

  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [skipInactive, setSkipInactive] = useState(true);
  const [highlightsMode, setHighlightsMode] = useState(false);
  const [activeHighlightIdx, setActiveHighlightIdx] = useState(0);
  const [autoNextEnabled, setAutoNextEnabled] = useState(true);
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
  const [markerFilter, setMarkerFilter] = useState<'all' | 'friction' | 'task' | 'note'>('all');

  const visibleMarkers = useMemo(() => {
    if (markerFilter === 'all') return markers;
    if (markerFilter === 'friction') {
      return markers.filter(
        (m) =>
          m.type === 'wrong_click' ||
          m.type === 'rage_click' ||
          m.type === 'dead_click' ||
          m.type === 'off_path' ||
          m.type === 'hint_opened',
      );
    }
    if (markerFilter === 'task') {
      return markers.filter((m) => m.type === 'task_start' || m.type === 'task_end');
    }
    return markers.filter((m) => m.type === 'note');
  }, [markers, markerFilter]);

  const firstTs = (events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const lastTs =
    (events[events.length - 1] as { timestamp?: number } | undefined)?.timestamp ?? firstTs;
  const computedDurationMs = Math.max(1000, lastTs - firstTs);

  const firstTsRef = useRef(firstTs);
  firstTsRef.current = firstTs;

  const frictionWindows: FrictionHighlightSegment[] = useMemo(
    () => buildFrictionHighlightWindows(markers, firstTs, computedDurationMs),
    [markers, firstTs, computedDurationMs],
  );
  const frictionWindowsRef = useRef(frictionWindows);
  frictionWindowsRef.current = frictionWindows;

  const jumpToHighlight = useCallback((idx: number, autoPlay = true) => {
    const wins = frictionWindowsRef.current;
    if (wins.length === 0) return;
    const safeIdx = Math.max(0, Math.min(wins.length - 1, idx));
    setActiveHighlightIdx(safeIdx);
    setAutoNextCountdown(null);
    const seg = wins[safeIdx];
    if (playerRef.current && typeof playerRef.current.goto === 'function') {
      playerRef.current.goto(seg.startOffsetMs, autoPlay);
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || events.length === 0) return;

    const availableWidth = el.clientWidth || 760;
    const width = Math.min(780, Math.max(320, availableWidth));
    const height = Math.round((width * 440) / 780);

    el.innerHTML = '';
    const player = new rrwebPlayer({
      target: el,
      props: {
        events: events as never[],
        autoPlay: false,
        showController: true,
        skipInactive: true,
        speed: 1,
        speedOption: [1, 2, 4, 8],
        width,
        height,
      },
    });
    playerRef.current = player;
    setSpeed(1);
    setSkipInactive(true);
    setAutoNextCountdown(null);

    if (autoStartHighlights && frictionWindowsRef.current.length > 0) {
      setHighlightsMode(true);
      setActiveHighlightIdx(0);
      const firstSeg = frictionWindowsRef.current[0];
      window.setTimeout(() => {
        player.goto(firstSeg.startOffsetMs, true);
      }, 80);
    } else {
      setHighlightsMode(false);
      setActiveHighlightIdx(0);
      if (typeof initialSeekTimestampMs === 'number' && initialSeekTimestampMs > firstTs) {
        const offset = Math.max(0, initialSeekTimestampMs - firstTs);
        window.setTimeout(() => {
          player.goto(offset, false);
        }, 60);
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const active = e.target as HTMLElement | null;
      const tag = active?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || active?.isContentEditable) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const curPlayer = playerRef.current;
      if (!curPlayer) return;

      if (e.code === 'Space') {
        e.preventDefault();
        curPlayer.toggle();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const currentMs = curPlayer.getReplayer().getCurrentTime();
        const delta = e.key === 'ArrowLeft' ? -5000 : 5000;
        const target = Math.max(0, Math.min(computedDurationMs, currentMs + delta));
        curPlayer.goto(target, false);
      } else if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        const currentMs = curPlayer.getReplayer().getCurrentTime();
        const offsets = markersRef.current
          .map((m) => Math.max(0, m.timestampMs - firstTsRef.current))
          .sort((a, b) => a - b);
        if (offsets.length === 0) return;
        if (e.key === '[') {
          const prev = [...offsets].reverse().find((off) => off < currentMs - 400);
          curPlayer.goto(prev ?? offsets[0], false);
        } else {
          const next = offsets.find((off) => off > currentMs + 400);
          curPlayer.goto(next ?? offsets[offsets.length - 1], false);
        }
      } else if (e.key === '1' || e.key === '2' || e.key === '4') {
        e.preventDefault();
        const nextSpeed = Number(e.key) as 1 | 2 | 4;
        curPlayer.setSpeed(nextSpeed);
        setSpeed(nextSpeed);
      } else if ((e.key === 'n' || e.key === 'N') && onCaptureMomentRef.current) {
        e.preventDefault();
        const offsetMs = Math.max(0, Math.round(curPlayer.getReplayer().getCurrentTime()));
        onCaptureMomentRef.current(firstTsRef.current + offsetMs, offsetMs);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      playerRef.current = null;
      el.innerHTML = '';
    };
  }, [events, firstTs, computedDurationMs, initialSeekTimestampMs, autoStartHighlights]);

  // Friction Highlights playback loop: skips idle/normal parts and plays only [-3s..+4s] friction segments
  useEffect(() => {
    if (!highlightsMode || frictionWindows.length === 0) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      const replayer = player.getReplayer();
      if (!replayer) return;
      const currentMs = replayer.getCurrentTime();
      const seg = frictionWindows[activeHighlightIdx];
      if (!seg) return;

      if (currentMs >= seg.endOffsetMs - 80) {
        if (activeHighlightIdx + 1 < frictionWindows.length) {
          const nextIdx = activeHighlightIdx + 1;
          setActiveHighlightIdx(nextIdx);
          player.goto(frictionWindows[nextIdx].startOffsetMs, true);
        } else {
          player.pause();
          if (autoNextEnabled && nextIssueSession && onAutoNextIssueSession) {
            setAutoNextCountdown((prev) => (prev === null ? 3 : prev));
          } else {
            setHighlightsMode(false);
          }
        }
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [
    highlightsMode,
    frictionWindows,
    activeHighlightIdx,
    autoNextEnabled,
    nextIssueSession,
    onAutoNextIssueSession,
  ]);

  // Countdown before auto-advancing to the next problematic session
  useEffect(() => {
    if (autoNextCountdown === null) return;
    if (autoNextCountdown <= 0) {
      setAutoNextCountdown(null);
      if (nextIssueSession && onAutoNextIssueSession) {
        onAutoNextIssueSession(nextIssueSession.id);
      }
      return;
    }
    const id = window.setTimeout(() => {
      setAutoNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [autoNextCountdown, nextIssueSession, onAutoNextIssueSession]);

  useEffect(() => {
    if (!seekRequest || !playerRef.current) return;
    setHighlightsMode(false);
    setAutoNextCountdown(null);
    const offset = Math.max(0, seekRequest.timestampMs - firstTsRef.current);
    playerRef.current.goto(offset, true);
  }, [seekRequest]);

  const seekToMarker = (timestampMs: number) => {
    setHighlightsMode(false);
    setAutoNextCountdown(null);
    const offset = Math.max(0, timestampMs - firstTs);
    if (playerRef.current && typeof playerRef.current.goto === 'function') {
      playerRef.current.goto(offset, true);
    }
  };

  const toggleHighlightsMode = () => {
    if (frictionWindows.length === 0) return;
    if (highlightsMode) {
      setHighlightsMode(false);
      setAutoNextCountdown(null);
      playerRef.current?.pause();
      return;
    }
    setHighlightsMode(true);
    jumpToHighlight(0, true);
  };

  const activeSegment = frictionWindows[activeHighlightIdx] ?? null;

  return (
    <div className="space-y-4">
      {events.length === 0 ? (
        <EmptyState
          icon={Film}
          message="Rekaman DOM tidak tersedia untuk sesi ini."
        />
      ) : (
        <div className="bg-mz-surface border border-mz-border rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mz-muted">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-mz-ink">Pemutar Session Replay</span>
              <span className="font-mono text-[11px] text-mz-muted tabular-nums">
                {formatOffset(computedDurationMs)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={frictionWindows.length === 0}
                aria-pressed={highlightsMode}
                onClick={toggleHighlightsMode}
                title={
                  frictionWindows.length > 0
                    ? `Putar hanya ${frictionWindows.length} segmen friksi (−3 dtk .. +4 dtk)`
                    : 'Tidak ada momen friksi di sesi ini'
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors tabular-nums ${
                  frictionWindows.length === 0
                    ? 'bg-mz-tile text-mz-muted border-mz-border opacity-60 cursor-not-allowed'
                    : highlightsMode
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs cursor-pointer'
                      : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30 cursor-pointer'
                }`}
              >
                <Zap className="w-3 h-3" aria-hidden="true" />
                {highlightsMode ? 'Stop Momen Friksi' : `Putar Momen Friksi (${frictionWindows.length})`}
              </button>

              {onCaptureMoment && (
                <button
                  type="button"
                  onClick={() => {
                    const offsetMs = playerRef.current
                      ? Math.max(0, Math.round(playerRef.current.getReplayer().getCurrentTime()))
                      : 0;
                    onCaptureMoment(firstTs + offsetMs, offsetMs);
                  }}
                  title="Tandai momen saat ini (Shortcut: N)"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] font-medium text-mz-ink hover:bg-mz-tile cursor-pointer utest-pressable"
                >
                  <Bookmark className="w-3 h-3 text-mz-accent" aria-hidden="true" />
                  Tandai Momen
                </button>
              )}

              <div className="inline-flex rounded-lg bg-mz-tile border border-mz-border p-0.5">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={speed === s}
                    onClick={() => {
                      playerRef.current?.setSpeed(s);
                      setSpeed(s);
                    }}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded-md tabular-nums cursor-pointer ${
                      speed === s
                        ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                        : 'text-mz-muted hover:text-mz-ink'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={skipInactive}
                onClick={() => {
                  playerRef.current?.toggleSkipInactive();
                  setSkipInactive((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  skipInactive
                    ? 'bg-mz-accent text-white border-mz-accent'
                    : 'bg-mz-surface text-mz-ink border-mz-border hover:bg-mz-tile'
                }`}
              >
                <FastForward className="w-3 h-3" aria-hidden="true" />
                Skip Idle
              </button>

              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-mz-muted">
                <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-mz-muted font-mono">
                  Space
                </kbd>
                <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-mz-muted font-mono">
                  ←/→
                </kbd>
                <kbd className="px-1.5 py-0.5 rounded bg-mz-tile border border-mz-border text-mz-muted font-mono">
                  [/]
                </kbd>
              </span>
            </div>
          </div>

          {/* Friction Highlights HUD Strip */}
          {highlightsMode && activeSegment && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/75 dark:bg-rose-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10.5px] font-semibold tabular-nums">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Highlight {activeHighlightIdx + 1}/{frictionWindows.length}
                </span>
                <span className="font-semibold text-mz-ink truncate">
                  {activeSegment.primaryLabel}
                </span>
                <span className="font-mono text-[11px] text-mz-muted tabular-nums">
                  {formatOffset(activeSegment.startOffsetMs)} – {formatOffset(activeSegment.endOffsetMs)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-mz-border bg-mz-surface overflow-hidden">
                  <button
                    type="button"
                    aria-label="Highlight sebelumnya"
                    disabled={activeHighlightIdx <= 0}
                    onClick={() => jumpToHighlight(activeHighlightIdx - 1, true)}
                    className="p-1 text-mz-ink hover:bg-mz-tile disabled:opacity-40 cursor-pointer border-r border-mz-border"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Highlight berikutnya"
                    disabled={activeHighlightIdx >= frictionWindows.length - 1}
                    onClick={() => jumpToHighlight(activeHighlightIdx + 1, true)}
                    className="p-1 text-mz-ink hover:bg-mz-tile disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {nextIssueSession && onAutoNextIssueSession && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-mz-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoNextEnabled}
                      onChange={(e) => {
                        setAutoNextEnabled(e.target.checked);
                        if (!e.target.checked) setAutoNextCountdown(null);
                      }}
                    />
                    Auto-Next ke {nextIssueSession.participantCode}
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Auto-Next Countdown Banner */}
          {autoNextCountdown !== null && nextIssueSession && onAutoNextIssueSession && (
            <div className="rounded-xl border border-mz-accent-border bg-mz-accent-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-mz-ink tabular-nums">
                Momen friksi selesai. Lanjut ke sesi bermasalah berikutnya (
                <strong>{nextIssueSession.participantCode}</strong>) dalam{' '}
                <strong>{autoNextCountdown} dtk</strong>...
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAutoNextCountdown(null);
                    onAutoNextIssueSession(nextIssueSession.id);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-mz-accent text-white text-[11px] font-semibold hover:bg-mz-accent-hover cursor-pointer"
                >
                  <SkipForward className="w-3 h-3" aria-hidden="true" />
                  Lanjut Sekarang
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoNextCountdown(null);
                    setHighlightsMode(false);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-mz-border bg-mz-surface text-[11px] text-mz-muted hover:text-mz-ink cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                  Batal
                </button>
              </div>
            </div>
          )}

          <div ref={containerRef} className="overflow-x-auto flex justify-center" />

          {/* Visual Marker Scrubber Strip + Friction Window Bands */}
          {markers.length > 0 && (
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-mz-muted font-mono tabular-nums">
                <span>00:00</span>
                <span>
                  Peta Kejadian
                  {frictionWindows.length > 0 ? ` · ${frictionWindows.length} zona friksi` : ''}
                </span>
                <span>{formatOffset(computedDurationMs)}</span>
              </div>
              <div className="relative h-4 bg-mz-tile border border-mz-border rounded-full overflow-hidden">
                {/* Friction highlight window shading */}
                {frictionWindows.map((win) => {
                  const leftPct = (win.startOffsetMs / computedDurationMs) * 100;
                  const widthPct = Math.max(
                    1.5,
                    ((win.endOffsetMs - win.startOffsetMs) / computedDurationMs) * 100,
                  );
                  const isCurrent = highlightsMode && activeHighlightIdx === win.index;
                  return (
                    <button
                      key={`win-${win.index}`}
                      type="button"
                      title={`Zona Friksi ${win.index + 1}: ${win.primaryLabel} (${formatOffset(win.startOffsetMs)}–${formatOffset(win.endOffsetMs)})`}
                      onClick={() => {
                        setHighlightsMode(true);
                        jumpToHighlight(win.index, true);
                      }}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute inset-y-0 transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-rose-500/45 dark:bg-rose-400/50'
                          : 'bg-rose-400/25 dark:bg-rose-500/25 hover:bg-rose-400/40'
                      }`}
                    />
                  );
                })}

                {markers.map((m, i) => {
                  const offset = Math.max(0, m.timestampMs - firstTs);
                  const pct = Math.max(
                    1,
                    Math.min(99, (offset / computedDurationMs) * 100),
                  );
                  const style = MARKER_STYLE[m.type];
                  return (
                    <button
                      key={`pin-${i}`}
                      type="button"
                      title={`${m.label} (${formatOffset(offset)})`}
                      aria-label={`Lompat ke ${m.label} pada ${formatOffset(offset)}`}
                      onClick={() => seekToMarker(m.timestampMs)}
                      style={{ left: `${pct}%` }}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-white shadow-xs hover:scale-125 transition-transform cursor-pointer ${style.pinCls}`}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {markers.length > 0 && (
        <div className="bg-mz-surface border border-mz-border rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-mz-ink">
              Timeline Markers ({visibleMarkers.length})
            </h3>
            <div
              role="group"
              aria-label="Filter kategori timeline marker"
              className="inline-flex rounded-lg border border-mz-border bg-mz-tile p-0.5 text-[11px]"
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'friction', label: 'Friksi' },
                  { id: 'task', label: 'Task' },
                  { id: 'note', label: 'Catatan' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={markerFilter === f.id}
                  onClick={() => setMarkerFilter(f.id)}
                  className={`px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                    markerFilter === f.id
                      ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                      : 'text-mz-muted hover:text-mz-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          {visibleMarkers.length === 0 ? (
            <p className="text-xs text-mz-muted">Tidak ada marker pada kategori ini.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {visibleMarkers.map((m, i) => {
                const style = MARKER_STYLE[m.type];
                const Icon = style.icon;
                const offset = Math.max(0, m.timestampMs - firstTs);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => seekToMarker(m.timestampMs)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer ${style.cls}`}
                  >
                    <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{m.label}</span>
                    <span className="font-mono text-[11px] opacity-75 tabular-nums">
                      {formatOffset(offset)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
