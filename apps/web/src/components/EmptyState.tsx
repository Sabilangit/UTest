import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  message: string;
  ctaLabel?: string;
  onCta?: () => void;
}

export function EmptyState({ icon: Icon, message, ctaLabel, onCta }: EmptyStateProps) {
  return (
    <div className="bg-white border border-zinc-200 rounded-lg py-12 px-6 text-center flex flex-col items-center gap-3">
      <Icon className="w-7 h-7 text-zinc-400" strokeWidth={1.75} />
      <p className="text-sm text-zinc-600">{message}</p>
      {ctaLabel && onCta && (
        <button
          type="button"
          onClick={onCta}
          className="mt-1 px-4 py-2 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          {ctaLabel}
        </button>
      )}
    </div>
  );
}
