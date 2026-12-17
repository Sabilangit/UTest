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
      className="bg-white border border-zinc-200 rounded-lg py-12 px-6 text-center flex flex-col items-center gap-2.5"
    >
      <Icon className="w-7 h-7 text-zinc-400" strokeWidth={1.75} aria-hidden="true" />
      <p className="text-sm font-medium text-zinc-700">{message}</p>
      {description && <p className="text-xs text-zinc-500 max-w-sm">{description}</p>}
      {ctaLabel && onCta && (
        <Button variant="primary" size="md" onClick={onCta} className="mt-1.5">
          {ctaLabel}
        </Button>
      )}
    </div>
  );
}
