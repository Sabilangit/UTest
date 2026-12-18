import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  state: 'entering' | 'open' | 'leaving';
}

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const VARIANT_ACCENT: Record<ToastVariant, string> = {
  success: 'border-l-emerald-600 dark:border-l-emerald-400',
  error: 'border-l-rose-600 dark:border-l-rose-400',
  info: 'border-l-ios-primary',
};

const DEFAULT_DURATION_MS = 3200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, { timer: number; remaining: number; startedAt: number }>>(
    new Map(),
  );
  const exitTimersRef = useRef<Map<number, number>>(new Map());
  const stackHoveredRef = useRef(false);

  const swipeRef = useRef<{
    id: number;
    startY: number;
    lastY: number;
    startT: number;
    deltaY: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{ id: number; y: number } | null>(null);

  const clearTimer = useCallback((id: number) => {
    const entry = timersRef.current.get(id);
    if (entry !== undefined) {
      window.clearTimeout(entry.timer);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      if (exitTimersRef.current.has(id)) return;
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, state: 'leaving' } : item)),
      );
      const exitTimer = window.setTimeout(() => {
        exitTimersRef.current.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, 190);
      exitTimersRef.current.set(id, exitTimer);
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: number, delay = DEFAULT_DURATION_MS) => {
      clearTimer(id);
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        timersRef.current.set(id, {
          timer: 0,
          remaining: delay,
          startedAt: Date.now(),
        });
        return;
      }
      const timer = window.setTimeout(() => dismiss(id), delay);
      timersRef.current.set(id, {
        timer,
        remaining: delay,
        startedAt: Date.now(),
      });
    },
    [clearTimer, dismiss],
  );

  const pauseAll = useCallback(() => {
    const now = Date.now();
    timersRef.current.forEach((entry, id) => {
      if (entry.timer) {
        window.clearTimeout(entry.timer);
      }
      const elapsed = now - entry.startedAt;
      const remaining = Math.max(600, entry.remaining - elapsed);
      timersRef.current.set(id, { timer: 0, remaining, startedAt: now });
    });
  }, []);

  const resumeAll = useCallback(() => {
    if (stackHoveredRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const entries = Array.from(timersRef.current.entries());
    for (const [id, entry] of entries) {
      if (entry.timer) window.clearTimeout(entry.timer);
      const timer = window.setTimeout(() => dismiss(id), entry.remaining);
      timersRef.current.set(id, {
        timer,
        remaining: entry.remaining,
        startedAt: Date.now(),
      });
    }
  }, [dismiss]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        pauseAll();
      } else {
        resumeAll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timers = timersRef.current;
    const exitTimers = exitTimersRef.current;
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      timers.forEach((entry) => {
        if (entry.timer) window.clearTimeout(entry.timer);
      });
      timers.clear();
      exitTimers.forEach((t) => window.clearTimeout(t));
      exitTimers.clear();
    };
  }, [pauseAll, resumeAll]);

  const toast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setItems((prev) => {
        const next: ToastItem[] = [...prev, { id, message, variant, state: 'entering' }];
        if (next.length > 4) {
          const dropped = next.slice(0, next.length - 4);
          dropped.forEach((d) => {
            clearTimer(d.id);
            const et = exitTimersRef.current.get(d.id);
            if (et !== undefined) {
              window.clearTimeout(et);
              exitTimersRef.current.delete(d.id);
            }
          });
          return next.slice(-4);
        }
        return next;
      });
      window.requestAnimationFrame(() => {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id && item.state === 'entering' ? { ...item, state: 'open' } : item,
          ),
        );
      });
      if (!stackHoveredRef.current) {
        scheduleDismiss(id, DEFAULT_DURATION_MS);
      } else {
        timersRef.current.set(id, {
          timer: 0,
          remaining: DEFAULT_DURATION_MS,
          startedAt: Date.now(),
        });
      }
    },
    [clearTimer, scheduleDismiss],
  );

  const onToastPointerDown = (id: number, e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    swipeRef.current = {
      id,
      startY: e.clientY,
      lastY: e.clientY,
      startT: performance.now(),
      deltaY: 0,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onToastPointerMove = (id: number, e: ReactPointerEvent<HTMLDivElement>) => {
    if (!swipeRef.current || swipeRef.current.id !== id) return;
    const raw = e.clientY - swipeRef.current.startY;
    const clamped = raw < 0 ? raw * 0.25 : raw;
    swipeRef.current.deltaY = clamped;
    swipeRef.current.lastY = e.clientY;
    setDragState({ id, y: clamped });
  };

  const onToastPointerEnd = (id: number) => {
    const s = swipeRef.current;
    if (!s || s.id !== id) return;
    swipeRef.current = null;
    const elapsed = Math.max(1, performance.now() - s.startT);
    const velocity = s.deltaY / elapsed; // px/ms
    setDragState(null);
    if (s.deltaY >= 36 || velocity > 0.11) {
      dismiss(id);
    }
  };

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        onMouseEnter={() => {
          stackHoveredRef.current = true;
          pauseAll();
        }}
        onMouseLeave={() => {
          stackHoveredRef.current = false;
          resumeAll();
        }}
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100%-2rem)] sm:w-auto sm:max-w-sm pointer-events-none"
      >
        {items.map((item) => {
          const isSwiping = dragState?.id === item.id;
          return (
            <div
              key={item.id}
              data-state={item.state}
              role={item.variant === 'error' ? 'alert' : 'status'}
              onPointerDown={(e) => onToastPointerDown(item.id, e)}
              onPointerMove={(e) => onToastPointerMove(item.id, e)}
              onPointerUp={() => onToastPointerEnd(item.id)}
              onPointerCancel={() => onToastPointerEnd(item.id)}
              style={
                isSwiping
                  ? { transform: `translateY(${dragState.y}px)`, transition: 'none' }
                  : undefined
              }
              className={`ios-toast pointer-events-auto touch-pan-x flex items-center gap-2.5 bg-ios-elevated border border-ios-sep border-l-[3px] ${VARIANT_ACCENT[item.variant]} rounded-2xl px-3.5 py-2.5 text-sm text-ios-ink shadow-[var(--ios-shadow-sheet)]`}
            >
              {item.variant === 'success' && (
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0"
                  aria-hidden="true"
                />
              )}
              {item.variant === 'error' && (
                <AlertCircle
                  className="w-4 h-4 text-rose-700 dark:text-rose-300 shrink-0"
                  aria-hidden="true"
                />
              )}
              {item.variant === 'info' && (
                <Info className="w-4 h-4 text-ios-secondary shrink-0" aria-hidden="true" />
              )}
              <span className="flex-1 text-xs sm:text-sm leading-snug">{item.message}</span>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                className="ios-touch-target min-w-[28px] min-h-[28px] inline-flex items-center justify-center -mr-1 rounded-lg text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
                aria-label="Tutup notifikasi"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
