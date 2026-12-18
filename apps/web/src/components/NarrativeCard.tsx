import { useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { useToast } from './ToastProvider.js';
import { Button } from './ui/index.js';

export function NarrativeCard({ summary }: { summary: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(summary);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
    toast('Ringkasan narasi disalin');
  };

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-ios-secondary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ios-ink">Ringkasan Narasi Otomatis</h2>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={handleCopy}
          className={
            copied
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
              : ''
          }
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {copied ? 'Tersalin' : 'Salin'}
        </Button>
      </div>
      <div className="border-l-2 border-ios-sep-strong pl-3.5 text-sm text-ios-ink/90 leading-relaxed whitespace-pre-line">
        {summary}
      </div>
    </div>
  );
}
