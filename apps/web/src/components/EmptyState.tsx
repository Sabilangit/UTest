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
      className="bg-ios-surface border border-ios-sep rounded-lg shadow-[var(--ios-shadow-card)] py-12 px-6 text-center flex flex-col items-center gap-2.5"
    >
      <div className="w-10 h-10 rounded-lg bg-ios-fill border border-ios-sep flex items-center justify-center mb-0.5">
        <Icon className="w-5 h-5 text-ios-secondary" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-ios-ink">{message}</p>
      {description && <p className="text-xs text-ios-secondary max-w-sm">{description}</p>}
      {ctaLabel && onCta && (
        <Button variant="primary" size="md" onClick={onCta} className="mt-1.5">
          {ctaLabel}
        </Button>
      )}
    </div>
  );
}
