import { useState } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import { useToast } from './ToastProvider.js';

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
    <div className="bg-white border border-zinc-200 rounded-lg p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-zinc-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-zinc-900">Ringkasan Narasi Otomatis</h2>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
            copied
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Tersalin' : 'Salin'}
        </button>
      </div>
      <div className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">{summary}</div>
    </div>
  );
}
