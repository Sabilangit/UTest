import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './Button.js';

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  to?: string;
  href?: string;
  destructive?: boolean;
  disabled?: boolean;
}

interface DropdownMenuProps {
  label: ReactNode;
  items: DropdownMenuItem[];
  variant?: ButtonVariant;
  size?: ButtonSize;
  align?: 'left' | 'right';
  triggerAriaLabel?: string;
  menuWidthClass?: string;
  triggerClassName?: string;
}

export function DropdownMenu({
  label,
  items,
  variant = 'secondary',
  size = 'sm',
  align = 'right',
  triggerAriaLabel,
  menuWidthClass = 'w-48',
  triggerClassName = '',
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const focusIndexOnOpenRef = useRef<number | null>(null);

  const closeAndReturnFocus = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  useEffect(() => {
    if (!open) return;
    if (focusIndexOnOpenRef.current !== null) {
      const idx = focusIndexOnOpenRef.current;
      focusIndexOnOpenRef.current = null;
      window.requestAnimationFrame(() => {
        const nodes = itemRefs.current.filter(Boolean);
        nodes[idx]?.focus();
      });
    }

    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndReturnFocus(true);
      }
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (delta: number) => {
    const nodes = itemRefs.current.filter((n): n is HTMLElement => Boolean(n));
    if (nodes.length === 0) return;
    const current = document.activeElement as HTMLElement | null;
    const idx = nodes.indexOf(current as HTMLElement);
    const nextIdx =
      idx === -1
        ? delta > 0
          ? 0
          : nodes.length - 1
        : (idx + delta + nodes.length) % nodes.length;
    nodes[nextIdx]?.focus();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerAriaLabel}
        onClick={() => {
          focusIndexOnOpenRef.current = null;
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            focusIndexOnOpenRef.current = 0;
            setOpen(true);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            focusIndexOnOpenRef.current = items.length - 1;
            setOpen(true);
          }
        }}
        className={buttonClasses({ variant, size, className: triggerClassName })}
      >
        {label}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              moveFocus(1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              moveFocus(-1);
            } else if (e.key === 'Home') {
              e.preventDefault();
              itemRefs.current.find(Boolean)?.focus();
            } else if (e.key === 'End') {
              e.preventDefault();
              const nodes = itemRefs.current.filter(Boolean);
              nodes[nodes.length - 1]?.focus();
            } else if (e.key === 'Tab') {
              setOpen(false);
            }
          }}
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 ${menuWidthClass} bg-white border border-zinc-200 rounded-md py-1 z-30 shadow-sm utest-scale-in`}
        >
          {items.map((item, idx) => {
            const Icon = item.icon;
            const itemCls = `w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors ${
              item.disabled
                ? 'opacity-40 pointer-events-none'
                : item.destructive
                  ? 'text-rose-700 hover:bg-rose-50 cursor-pointer'
                  : 'text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 cursor-pointer'
            }`;
            const content = (
              <>
                {Icon && (
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      item.destructive ? 'text-rose-600' : 'text-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span>{item.label}</span>
              </>
            );

            if (item.to) {
              return (
                <Link
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  role="menuitem"
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={itemCls}
                >
                  {content}
                </Link>
              );
            }

            if (item.href) {
              return (
                <a
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  role="menuitem"
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={itemCls}
                >
                  {content}
                </a>
              );
            }

            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect?.();
                }}
                className={itemCls}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
