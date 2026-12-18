import { AlertCircle, RotateCw } from 'lucide-react';
import { Button } from './Button.js';

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
}

export function ErrorState({
  title = 'Gagal memuat data',
  message = 'Terjadi gangguan saat mengambil data dari server.',
  onRetry,
  retryLabel = 'Coba Lagi',
  compact = false,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] text-center flex flex-col items-center gap-2.5 ${
        compact ? 'py-7 px-4' : 'py-12 px-6'
      }`}
    >
      <div className="w-9 h-9 rounded-full bg-rose-50 border border-rose-200 dark:bg-rose-500/15 dark:border-rose-500/30 flex items-center justify-center text-rose-700 dark:text-rose-300">
        <AlertCircle className="w-4 h-4" aria-hidden="true" />
      </div>
      <div className="space-y-1 max-w-md">
        <h2 className="text-sm font-semibold text-ios-ink">{title}</h2>
        <p className="text-xs text-ios-secondary leading-relaxed">{message}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-1">
          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
