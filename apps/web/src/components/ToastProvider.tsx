import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type ToastVariant = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  leaving?: boolean;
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
  success: 'border-l-emerald-600',
  error: 'border-l-rose-600',
  info: 'border-l-zinc-900',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<number, number>>(new Map());
  const exitTimersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    if (exitTimersRef.current.has(id)) return;
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    const exitTimer = window.setTimeout(() => {
      exitTimersRef.current.delete(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 150);
    exitTimersRef.current.set(id, exitTimer);
  }, []);

  const scheduleDismiss = useCallback(
    (id: number, delay = 3200) => {
      const existing = timersRef.current.get(id);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const timer = window.setTimeout(() => dismiss(id), delay);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  const pauseDismiss = useCallback((id: number) => {
    const existing = timersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    const exitTimers = exitTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
      exitTimers.forEach((timer) => window.clearTimeout(timer));
      exitTimers.clear();
    };
  }, []);

  const toast = useCallback(
    (message: string, variant: ToastVariant = 'success') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setItems((prev) => {
        const next = [...prev, { id, message, variant }];
        if (next.length > 4) {
          const dropped = next.slice(0, next.length - 4);
          dropped.forEach((d) => {
            const t = timersRef.current.get(d.id);
            if (t !== undefined) {
              window.clearTimeout(t);
              timersRef.current.delete(d.id);
            }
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
      scheduleDismiss(id);
    },
    [scheduleDismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100%-2rem)] sm:w-auto sm:max-w-sm pointer-events-none"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.variant === 'error' ? 'alert' : 'status'}
            onMouseEnter={() => pauseDismiss(item.id)}
            onMouseLeave={() => scheduleDismiss(item.id, 1800)}
            className={`pointer-events-auto flex items-center gap-2.5 bg-white border border-zinc-200 border-l-[3px] ${VARIANT_ACCENT[item.variant]} rounded-lg px-3.5 py-2.5 text-sm text-zinc-800 shadow-sm ${
              item.leaving ? 'utest-toast-out' : 'utest-scale-in'
            }`}
          >
            {item.variant === 'success' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            )}
            {item.variant === 'error' && (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
            )}
            {item.variant === 'info' && (
              <Info className="w-4 h-4 text-zinc-600 shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1 text-xs sm:text-sm leading-snug">{item.message}</span>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center -mr-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
