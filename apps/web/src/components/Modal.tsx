import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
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
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 150);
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

  if (!rendered) return null;

  return (
    <div
      className={`fixed inset-0 z-50 bg-zinc-950/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        closing ? 'utest-fade-out' : 'utest-fade-in'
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
        className={`bg-white border border-zinc-200 rounded-t-2xl sm:rounded-xl w-full ${maxWidthClass} max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden shadow-lg focus:outline-none ${
          closing
            ? 'utest-sheet-out sm:utest-scale-out'
            : 'utest-sheet-in sm:utest-scale-in'
        }`}
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-9 h-1 rounded-full bg-zinc-200 mx-auto mt-2.5 shrink-0"
        />
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 sm:py-4 border-b border-zinc-100 shrink-0">
          <h2 id={titleId} className="text-base font-semibold text-zinc-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="min-w-[36px] min-h-[36px] -mr-1.5 inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div data-modal-body className="p-5 overflow-y-auto space-y-4">
          {children}
        </div>
      </div>
    </div>
  );
}
