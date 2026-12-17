import { useEffect, useRef, useState } from 'react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import {
  CheckCircle2,
  CornerUpLeft,
  FastForward,
  Film,
  Lightbulb,
  Play,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import { EmptyState } from './EmptyState.js';

export interface TimelineMarker {
  type: 'task_start' | 'hint_opened' | 'wrong_click' | 'off_path' | 'rage_click' | 'task_end';
  label: string;
  timestampMs: number;
}

const MARKER_STYLE: Record<
  TimelineMarker['type'],
  { icon: typeof Play; cls: string; pinCls: string }
> = {
  task_start: {
    icon: Play,
    cls: 'bg-zinc-100 text-zinc-800 border-zinc-200 hover:bg-zinc-200/70',
    pinCls: 'bg-zinc-700',
  },
  hint_opened: {
    icon: Lightbulb,
    cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70',
    pinCls: 'bg-amber-500',
  },
  wrong_click: {
    icon: ShieldAlert,
    cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70',
    pinCls: 'bg-rose-600',
  },
  off_path: {
    icon: CornerUpLeft,
    cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70',
    pinCls: 'bg-amber-500',
  },
  rage_click: {
    icon: Zap,
    cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70',
    pinCls: 'bg-rose-600',
  },
  task_end: {
    icon: CheckCircle2,
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70',
    pinCls: 'bg-emerald-600',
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
}: {
  events: unknown[];
  markers: TimelineMarker[];
  seekRequest?: { timestampMs: number; nonce: number } | null;
  initialSeekTimestampMs?: number | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<rrwebPlayer | null>(null);
  const markersRef = useRef<TimelineMarker[]>(markers);
  markersRef.current = markers;

  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [skipInactive, setSkipInactive] = useState(true);

  const firstTs = (events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
  const lastTs =
    (events[events.length - 1] as { timestamp?: number } | undefined)?.timestamp ?? firstTs;
  const computedDurationMs = Math.max(1000, lastTs - firstTs);

  const firstTsRef = useRef(firstTs);
  firstTsRef.current = firstTs;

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

    if (typeof initialSeekTimestampMs === 'number' && initialSeekTimestampMs > firstTs) {
      const offset = Math.max(0, initialSeekTimestampMs - firstTs);
      window.setTimeout(() => {
        player.goto(offset, false);
      }, 60);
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
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      playerRef.current = null;
      el.innerHTML = '';
    };
  }, [events, firstTs, computedDurationMs, initialSeekTimestampMs]);

  useEffect(() => {
    if (!seekRequest || !playerRef.current) return;
    const offset = Math.max(0, seekRequest.timestampMs - firstTsRef.current);
    playerRef.current.goto(offset, true);
  }, [seekRequest]);

  const seekToMarker = (timestampMs: number) => {
    const offset = Math.max(0, timestampMs - firstTs);
    if (playerRef.current && typeof playerRef.current.goto === 'function') {
      playerRef.current.goto(offset, true);
    }
  };

  return (
    <div className="space-y-4">
      {events.length === 0 ? (
        <EmptyState
          icon={Film}
          message="Rekaman DOM tidak tersedia untuk sesi ini."
        />
      ) : (
        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-zinc-800">Pemutar Session Replay</span>
              <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                {formatOffset(computedDurationMs)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded border border-zinc-200 bg-zinc-50 p-0.5">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={speed === s}
                    onClick={() => {
                      playerRef.current?.setSpeed(s);
                      setSpeed(s);
                    }}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded tabular-nums cursor-pointer ${
                      speed === s
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-600 hover:text-zinc-900'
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
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                  skipInactive
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                <FastForward className="w-3 h-3" aria-hidden="true" />
                Skip Idle
              </button>

              <span className="hidden xl:inline-flex items-center gap-1 text-[11px] text-zinc-400">
                <kbd className="px-1 py-0.2 rounded bg-zinc-100 border border-zinc-200 text-zinc-600 font-mono">
                  Space
                </kbd>
                <kbd className="px-1 py-0.2 rounded bg-zinc-100 border border-zinc-200 text-zinc-600 font-mono">
                  ←/→
                </kbd>
                <kbd className="px-1 py-0.2 rounded bg-zinc-100 border border-zinc-200 text-zinc-600 font-mono">
                  [/]
                </kbd>
                <kbd className="px-1 py-0.2 rounded bg-zinc-100 border border-zinc-200 text-zinc-600 font-mono">
                  1/2/4
                </kbd>
              </span>
            </div>
          </div>

          <div ref={containerRef} className="overflow-x-auto flex justify-center" />

          {/* Visual Marker Scrubber Strip */}
          {markers.length > 0 && (
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-zinc-400 font-mono tabular-nums">
                <span>00:00</span>
                <span>Peta Kejadian</span>
                <span>{formatOffset(computedDurationMs)}</span>
              </div>
              <div className="relative h-4 bg-zinc-100 border border-zinc-200 rounded-full overflow-hidden">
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
        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
          <h3 className="text-xs font-semibold text-zinc-900">Timeline Markers</h3>
          <div className="flex flex-wrap gap-2">
            {markers.map((m, i) => {
              const style = MARKER_STYLE[m.type];
              const Icon = style.icon;
              const offset = Math.max(0, m.timestampMs - firstTs);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => seekToMarker(m.timestampMs)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors cursor-pointer ${style.cls}`}
                >
                  <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{m.label}</span>
                  <span className="font-mono text-[10.5px] opacity-75 tabular-nums">
                    {formatOffset(offset)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
