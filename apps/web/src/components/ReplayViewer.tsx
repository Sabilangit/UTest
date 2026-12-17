import { useEffect, useRef } from 'react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import {
  CheckCircle2,
  CornerUpLeft,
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
  { icon: typeof Play; cls: string }
> = {
  task_start: { icon: Play, cls: 'bg-zinc-100 text-zinc-800 border-zinc-200 hover:bg-zinc-200/70' },
  hint_opened: { icon: Lightbulb, cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70' },
  wrong_click: { icon: ShieldAlert, cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70' },
  off_path: { icon: CornerUpLeft, cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100/70' },
  rage_click: { icon: Zap, cls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/70' },
  task_end: { icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70' },
};

function formatOffset(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ReplayViewer({
  events,
  markers,
}: {
  events: unknown[];
  markers: TimelineMarker[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<rrwebPlayer | null>(null);

  const firstTs = (events[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || events.length === 0) return;

    const availableWidth = el.clientWidth || 820;
    const width = Math.min(840, Math.max(320, availableWidth));
    const height = Math.round((width * 460) / 820);

    el.innerHTML = '';
    playerRef.current = new rrwebPlayer({
      target: el,
      props: {
        events: events as never[],
        autoPlay: false,
        showController: true,
        width,
        height,
      },
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      e.preventDefault();
      playerRef.current?.toggle();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      playerRef.current = null;
      el.innerHTML = '';
    };
  }, [events]);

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
        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
            <span className="font-medium text-zinc-700">Pemutar Session Replay</span>
            <span className="inline-flex items-center gap-1.5">
              <span>Tekan</span>
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-zinc-700 font-mono text-[10.5px]">
                Space
              </kbd>
              <span>untuk Play / Pause</span>
            </span>
          </div>
          <div ref={containerRef} className="overflow-x-auto flex justify-center" />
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
