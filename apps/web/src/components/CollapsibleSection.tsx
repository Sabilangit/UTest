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
    <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
      <button
        id={triggerId}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-zinc-50 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-zinc-900">
          <ChevronRight
            aria-hidden="true"
            className={`w-4 h-4 text-zinc-500 transition-transform duration-200 ${
              open ? 'rotate-90' : ''
            }`}
          />
          {title}
        </span>
        <span
          className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
            badgeVariant === 'active'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-zinc-50 text-zinc-600 border-zinc-200'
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
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible'
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-4 pt-2 border-t border-zinc-100">{children}</div>
        </div>
      </div>
    </div>
  );
}
