import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { MazeBlockIcon, type MazeBlockIconKind } from './MazeBlockIcon.js';

export interface MazeBlockCardProps {
  icon: MazeBlockIconKind;
  title: string;
  subtitle?: string;
  active?: boolean;
  errorCount?: number;
  warningCount?: number;
  badge?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  collapsed?: boolean;
  onClick: () => void;
  onPrefetch?: () => void;
  titleTooltip?: string;
}

export function MazeBlockCard({
  icon,
  title,
  subtitle,
  active = false,
  errorCount = 0,
  warningCount = 0,
  badge,
  actions,
  footer,
  collapsed = false,
  onClick,
  onPrefetch,
  titleTooltip,
}: MazeBlockCardProps) {
  const hasError = errorCount > 0;
  const hasWarning = !hasError && warningCount > 0;

  const containerStateCls = hasError
    ? active
      ? 'border-[1.5px] border-rose-500 bg-rose-50/75 dark:bg-rose-950/30 dark:border-rose-500/80'
      : 'border border-rose-300 bg-rose-50/40 hover:border-rose-400 dark:border-rose-500/50 dark:bg-rose-950/20'
    : active
      ? 'border-[1.5px] border-mz-accent bg-mz-accent-soft/65 dark:bg-mz-accent-soft/80'
      : 'border border-mz-border bg-mz-surface hover:border-mz-border-strong hover:bg-mz-tile/60';

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={onPrefetch}
        onFocus={onPrefetch}
        title={titleTooltip ?? `${title}${subtitle ? ` — ${subtitle}` : ''}`}
        aria-label={title}
        aria-current={active ? 'true' : undefined}
        className={`relative w-11 h-11 mx-auto rounded-xl flex items-center justify-center transition-colors cursor-pointer utest-pressable ${containerStateCls}`}
      >
        <MazeBlockIcon kind={icon} size="md" />
        {hasError && (
          <span
            aria-label={`${errorCount} perlu diperbaiki`}
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
          >
            {errorCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <div
      className={`rounded-xl transition-[border-color,background-color] duration-150 ${containerStateCls}`}
    >
      <div className="flex items-start gap-2.5 p-2.5">
        <button
          type="button"
          onClick={onClick}
          onMouseEnter={onPrefetch}
          onFocus={onPrefetch}
          aria-current={active ? 'true' : undefined}
          className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
        >
          <MazeBlockIcon kind={icon} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-medium text-mz-ink truncate leading-snug">
                {title || 'Untitled block'}
              </span>
              {badge}
            </div>
            {(subtitle || hasError || hasWarning) && (
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-mz-muted leading-tight">
                {subtitle && <span className="truncate">{subtitle}</span>}
                {hasError && (
                  <span
                    className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold shrink-0 tabular-nums"
                    title={`${errorCount} error konfigurasi`}
                  >
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    {errorCount}
                  </span>
                )}
                {hasWarning && (
                  <span
                    className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold shrink-0 tabular-nums"
                    title={`${warningCount} peringatan`}
                  >
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    {warningCount}
                  </span>
                )}
              </div>
            )}
          </div>
        </button>
        {actions && <div className="shrink-0 flex items-center gap-0.5 pt-0.5">{actions}</div>}
      </div>
      {footer && <div className="px-2.5 pb-2.5 pt-0">{footer}</div>}
    </div>
  );
}
