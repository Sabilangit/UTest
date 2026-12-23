import type { LucideIcon } from 'lucide-react';
import { Button } from './ui/index.js';

interface EmptyStateProps {
  icon: LucideIcon;
  message: string;
  description?: string;
  ctaLabel?: string;
  onCta?: () => void;
}

export function EmptyState({
  icon: Icon,
  message,
  description,
  ctaLabel,
  onCta,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className="relative overflow-hidden bg-mz-surface border border-mz-border rounded-xl py-12 px-6 text-center flex flex-col items-center gap-3"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 mz-dot-grid opacity-35 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_72%)]"
      />
      <div className="relative z-10 w-12 h-12 rounded-2xl bg-mz-accent-soft border border-mz-accent-border/80 flex items-center justify-center shadow-2xs">
        <Icon className="w-5 h-5 text-mz-accent" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <div className="relative z-10 space-y-1 max-w-sm">
        <p className="text-sm font-semibold text-mz-ink">{message}</p>
        {description && <p className="text-xs text-mz-muted leading-relaxed">{description}</p>}
      </div>
      {ctaLabel && onCta && (
        <Button variant="primary" size="md" onClick={onCta} className="relative z-10 mt-1">
          {ctaLabel}
        </Button>
      )}
    </div>
  );
}
