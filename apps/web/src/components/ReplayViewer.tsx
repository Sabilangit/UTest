import { useEffect, useRef } from 'react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import { Film } from 'lucide-react';
import { EmptyState } from './EmptyState.js';

export interface TimelineMarker {
  type: 'task_start' | 'hint_opened' | 'wrong_click' | 'off_path' | 'rage_click' | 'task_end';
  label: string;
  timestampMs: number;
}

const MARKER_BADGE: Record<TimelineMarker['type'], { icon: string; cls: string }> = {
  task_start: { icon: '▶', cls: 'bg-zinc-100 text-zinc-800 border-zinc-200' },
  hint_opened: { icon: '💡', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  wrong_click: { icon: '⛔', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  off_path: { icon: '↩', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  rage_click: { icon: '⚡', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  task_end: { icon: '✓', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

export function ReplayViewer({
  events,
  markers,
}: {
  events: unknown[];
  markers: TimelineMarker[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<rrwebPlayer | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || events.length === 0) return;

    el.innerHTML = '';
    playerRef.current = new rrwebPlayer({
      target: el,
      props: {
        events: events as never[],
        autoPlay: false,
        showController: true,
        width: 820,
        height: 460,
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

  return (
    <div className="space-y-4">
      {events.length === 0 ? (
        <EmptyState
          icon={Film}
          message="Rekaman DOM tidak tersedia untuk sesi ini."
        />
      ) : (
        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Pemutar Session Replay</span>
            <span>Tekan Space untuk Play / Pause</span>
          </div>
          <div ref={containerRef} className="overflow-x-auto flex justify-center" />
        </div>
      )}

      {markers.length > 0 && (
        <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-2.5">
          <h3 className="text-xs font-semibold text-zinc-900">Timeline Markers</h3>
          <div className="flex flex-wrap gap-2">
            {markers.map((m, i) => {
              const style = MARKER_BADGE[m.type];
              return (
                <span
                  key={i}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs ${style.cls}`}
                >
                  <span>{style.icon}</span>
                  <span>{m.label}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
