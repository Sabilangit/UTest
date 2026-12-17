import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

export function TooltipIcon({
  text,
  align = 'center',
}: {
  text: string;
  align?: 'center' | 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [placeBelow, setPlaceBelow] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const tooltipId = useId();

  const updatePlacement = () => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      setPlaceBelow(rect.top < 110);
    }
  };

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

  const verticalCls = placeBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5';

  return (
    <span
      ref={wrapRef}
      onMouseEnter={updatePlacement}
      className="relative inline-flex items-center group ml-1 align-middle"
    >
      <button
        type="button"
        aria-label="Informasi bantuan"
        aria-expanded={open}
        aria-describedby={tooltipId}
        onFocus={updatePlacement}
        onClick={() => {
          updatePlacement();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center justify-center rounded-full text-zinc-500 hover:text-zinc-800 cursor-help"
      >
        <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className={`pointer-events-none transition-opacity duration-150 absolute ${verticalCls} ${alignCls} w-56 max-w-[calc(100vw-2rem)] px-2.5 py-1.5 rounded-md bg-zinc-900 text-white text-[11px] font-normal leading-snug z-40 shadow-sm ${
          open
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        }`}
      >
        {text}
      </span>
    </span>
  );
}
