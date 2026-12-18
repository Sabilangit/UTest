import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
}

function rubberband(overshoot: number, dimension = 240, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.992): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

export function Modal({
  open,
  title,
  onClose,
  maxWidthClass = 'max-w-md',
  children,
}: ModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [rendered, setRendered] = useState(open);
  const [animState, setAnimState] = useState<'open' | 'closed'>('closed');

  // Mobile sheet drag state
  const dragActiveRef = useRef(false);
  const dragStartYRef = useRef(0);
  const dragOffsetYRef = useRef(0);
  const dragSamplesRef = useRef<Array<{ y: number; t: number }>>([]);
  const [dragOffsetY, setDragOffsetY] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setDragOffsetY(null);
      setRendered(true);
      const raf = window.requestAnimationFrame(() => {
        setAnimState('open');
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (!rendered) return;
    setAnimState('closed');
    const timer = window.setTimeout(() => {
      setRendered(false);
      setDragOffsetY(null);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel) {
      const bodyEl = panel.querySelector<HTMLElement>('[data-modal-body]');
      const focusableSelector =
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
      const firstBodyFocusable = bodyEl?.querySelector<HTMLElement>(focusableSelector);
      const fallbackFocusable = panel.querySelector<HTMLElement>(focusableSelector);
      (firstBodyFocusable ?? fallbackFocusable ?? panel).focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panel) {
        const nodes = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      prevActive?.focus?.();
    };
  }, [open]);

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (typeof window === 'undefined' || window.innerWidth >= 640) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragActiveRef.current = true;
    dragStartYRef.current = e.clientY;
    dragOffsetYRef.current = 0;
    dragSamplesRef.current = [{ y: e.clientY, t: performance.now() }];
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragActiveRef.current) return;
    const rawDelta = e.clientY - dragStartYRef.current;
    const effective = rawDelta < 0 ? rubberband(rawDelta, 240, 0.55) : rawDelta;
    dragOffsetYRef.current = effective;
    setDragOffsetY(effective);
    const now = performance.now();
    dragSamplesRef.current.push({ y: e.clientY, t: now });
    if (dragSamplesRef.current.length > 6) {
      dragSamplesRef.current.shift();
    }
  };

  const handleHeaderPointerEnd = () => {
    if (!dragActiveRef.current) return;
    dragActiveRef.current = false;
    const samples = dragSamplesRef.current;
    let velocityPxPerSec = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const dt = Math.max(1, last.t - first.t);
      velocityPxPerSec = ((last.y - first.y) / dt) * 1000;
    }
    const currentOffset = dragOffsetYRef.current;
    const projected = currentOffset + projectMomentum(velocityPxPerSec, 0.992);
    const sheetHeight = panelRef.current?.getBoundingClientRect().height ?? 360;
    setDragOffsetY(null);
    if (currentOffset > sheetHeight * 0.35 || projected > Math.max(140, sheetHeight * 0.45)) {
      onCloseRef.current();
    }
  };

  if (!rendered) return null;

  const isDraggingSheet = dragOffsetY !== null;

  return (
    <div
      data-state={animState}
      className={`ios-backdrop fixed inset-0 z-50 bg-black/40 dark:bg-black/60 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        animState === 'open' ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && open) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state={animState}
        style={{
          transform: isDraggingSheet ? `translateY(${dragOffsetY}px)` : undefined,
          transition: isDraggingSheet ? 'none' : undefined,
        }}
        className={`ios-dialog-panel bg-ios-elevated border border-ios-sep rounded-t-[24px] sm:rounded-[22px] w-full ${maxWidthClass} max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-[var(--ios-shadow-sheet)] focus:outline-none`}
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerEnd}
          onPointerCancel={handleHeaderPointerEnd}
          className="shrink-0 touch-none sm:touch-auto select-none"
        >
          <div
            aria-hidden="true"
            className="sm:hidden w-9 h-1 rounded-full bg-ios-sep-strong mx-auto mt-2.5"
          />
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 sm:py-4 border-b border-ios-sep">
            <h2 id={titleId} className="text-base font-semibold text-ios-ink tracking-tight">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup dialog"
              className="ios-touch-target min-w-[36px] min-h-[36px] -mr-1.5 inline-flex items-center justify-center rounded-xl text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary transition-colors utest-pressable cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div data-modal-body className="p-5 overflow-y-auto space-y-4">
          {children}
        </div>
      </div>
    </div>
  );
}
