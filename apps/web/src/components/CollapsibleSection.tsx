import { useId, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

interface CollapsibleSectionProps {
  title: string;
  badge?: string;
  badgeVariant?: 'active' | 'optional';
  defaultOpen?: boolean;
  children: ReactNode;
}

export function CollapsibleSection({
  title,
  badge = 'Opsional',
  badgeVariant = 'optional',
  defaultOpen = false,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const triggerId = useId();
  const panelId = useId();

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]">
      <button
        id={triggerId}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-ios-fill-secondary transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-ios-ink">
          <ChevronRight
            aria-hidden="true"
            className={`w-4 h-4 text-ios-secondary transition-transform duration-200 ease-[var(--ease-out)] ${
              open ? 'rotate-90' : ''
            }`}
          />
          {title}
        </span>
        <span
          className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${
            badgeVariant === 'active'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
              : 'bg-ios-fill-secondary text-ios-secondary border-ios-sep'
          }`}
        >
          {badge}
        </span>
      </button>
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        aria-hidden={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out)] ${
          open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible'
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-4 pt-3 border-t border-ios-sep">{children}</div>
        </div>
      </div>
    </div>
  );
}
