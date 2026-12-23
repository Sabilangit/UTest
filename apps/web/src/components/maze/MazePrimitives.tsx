import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Switch } from '../ui/index.js';

export function MazeStatTile({
  value,
  label,
  tone = 'default',
  className = '',
}: {
  value: ReactNode;
  label: string;
  tone?: 'default' | 'emerald' | 'amber' | 'rose';
  className?: string;
}) {
  const valueToneCls =
    tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-300'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-300'
        : tone === 'rose'
          ? 'text-rose-700 dark:text-rose-300'
          : 'text-mz-ink';

  return (
    <div
      className={`bg-mz-tile border border-mz-border/60 rounded-xl px-4 py-3 min-w-[104px] text-center ${className}`}
    >
      <div className={`text-lg sm:text-xl font-bold tabular-nums leading-tight ${valueToneCls}`}>
        {value}
      </div>
      <div className="text-[11px] text-mz-muted mt-1 whitespace-nowrap">{label}</div>
    </div>
  );
}

export interface MazeHeroMetricItem {
  id: string;
  icon: LucideIcon;
  value: ReactNode;
  label: string;
  sublabel?: string;
  tone?: 'default' | 'emerald' | 'amber' | 'rose';
}

export function MazeHeroMetricStrip({
  items,
  className = '',
}: {
  items: MazeHeroMetricItem[];
  className?: string;
}) {
  return (
    <div
      className={`bg-mz-surface border border-mz-border rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-mz-border ${className}`}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const valCls =
          item.tone === 'emerald'
            ? 'text-emerald-700 dark:text-emerald-300'
            : item.tone === 'amber'
              ? 'text-amber-700 dark:text-amber-300'
              : item.tone === 'rose'
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-mz-ink';
        return (
          <div key={item.id} className="px-5 py-4 space-y-1.5">
            <Icon className="w-4 h-4 text-mz-muted" aria-hidden="true" strokeWidth={1.75} />
            <div className={`text-2xl font-bold tabular-nums tracking-[-0.02em] ${valCls}`}>
              {item.value}
            </div>
            <div className="text-xs font-medium text-mz-muted">{item.label}</div>
            {item.sublabel && (
              <div className="text-[11px] text-mz-muted/85 tabular-nums">{item.sublabel}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MazeRadioCard({
  selected,
  onSelect,
  title,
  description,
  icon: Icon,
  children,
  className = '',
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description?: string;
  icon?: LucideIcon;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border transition-[border-color,background-color] duration-150 ${
        selected
          ? 'border-[1.5px] border-mz-accent bg-mz-accent-soft/25 dark:bg-mz-accent-soft/35'
          : 'border-mz-border bg-mz-surface hover:border-mz-border-strong'
      } ${className}`}
    >
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onSelect}
        className="w-full p-3 flex items-start gap-2.5 text-left cursor-pointer"
      >
        <span
          aria-hidden="true"
          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
            selected
              ? 'border-mz-accent bg-mz-surface'
              : 'border-mz-border-strong bg-mz-surface'
          }`}
        >
          {selected && <span className="w-2 h-2 rounded-full bg-mz-accent" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {Icon && (
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${selected ? 'text-mz-accent' : 'text-mz-muted'}`}
                aria-hidden="true"
              />
            )}
            <span className="text-xs font-medium text-mz-ink">{title}</span>
          </div>
          {description && (
            <p className="text-[11px] text-mz-muted mt-0.5 leading-snug">{description}</p>
          )}
        </div>
      </button>
      {selected && children && (
        <div className="px-3 pb-3 pt-0.5">{children}</div>
      )}
    </div>
  );
}

export function MazeToggleRow({
  id,
  title,
  description,
  checked,
  onCheckedChange,
  disabled = false,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="py-3 border-t border-mz-border first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <label
            htmlFor={id}
            className="block text-[13px] font-medium text-mz-ink cursor-pointer leading-snug"
          >
            {title}
          </label>
          {description && (
            <p className="text-xs text-mz-muted mt-0.5 leading-snug">{description}</p>
          )}
        </div>
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
        />
      </div>
      {checked && children && <div className="mt-3">{children}</div>}
    </div>
  );
}
