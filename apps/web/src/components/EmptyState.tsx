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
      className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] py-12 px-6 text-center flex flex-col items-center gap-2.5"
    >
      <Icon className="w-7 h-7 text-ios-secondary" strokeWidth={1.75} aria-hidden="true" />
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
