import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

let lastTooltipWarmUntil = 0;

export function TooltipIcon({
  text,
  align = 'center',
}: {
  text: string;
  align?: 'center' | 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [placeBelow, setPlaceBelow] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const delayTimerRef = useRef<number | null>(null);
  const tooltipId = useId();

  const updatePlacement = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      setPlaceBelow(rect.top < 110);
    }
  };

  const clearDelay = () => {
    if (delayTimerRef.current !== null) {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  };

  const handlePointerEnter = () => {
    updatePlacement();
    clearDelay();
    const now = Date.now();
    if (now < lastTooltipWarmUntil) {
      setInstant(true);
      setOpen(true);
      return;
    }
    setInstant(false);
    delayTimerRef.current = window.setTimeout(() => {
      delayTimerRef.current = null;
      lastTooltipWarmUntil = Date.now() + 450;
      setOpen(true);
    }, 300);
  };

  const handlePointerLeave = () => {
    clearDelay();
    if (open) {
      lastTooltipWarmUntil = Date.now() + 450;
    }
    setOpen(false);
  };

  useEffect(() => {
    return () => clearDelay();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const alignCls =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  const verticalCls = placeBelow ? 'top-full mt-1.5 origin-top' : 'bottom-full mb-1.5 origin-bottom';

  return (
    <span
      ref={wrapRef}
      onMouseEnter={handlePointerEnter}
      onMouseLeave={handlePointerLeave}
      className="relative inline-flex items-center ml-1 align-middle"
    >
      <button
        type="button"
        aria-label="Informasi bantuan"
        aria-expanded={open}
        aria-describedby={tooltipId}
        onFocus={() => {
          updatePlacement();
          setInstant(true);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={() => {
          clearDelay();
          updatePlacement();
          setInstant(false);
          setOpen((v) => !v);
        }}
        className="inline-flex items-center justify-center rounded-full text-ios-secondary hover:text-ios-ink cursor-help"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        data-instant={instant ? 'true' : undefined}
        style={{
          transitionDuration: instant ? '0ms' : '125ms',
          transitionTimingFunction: 'var(--ease-out)',
        }}
        className={`pointer-events-none transition-[opacity,transform] absolute ${verticalCls} ${alignCls} w-56 max-w-[calc(100vw-2rem)] px-2.5 py-1.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-[11px] font-normal leading-snug z-40 shadow-[var(--ios-shadow-sheet)] ${
          open ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.97]'
        }`}
      >
        {text}
      </span>
    </span>
  );
}
