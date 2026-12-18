import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, RefreshCw, X } from 'lucide-react';
import { apiFetch } from '../api/client.js';
import { useToast } from './ToastProvider.js';
import { Button } from './ui/index.js';

interface SnippetTabsProps {
  studyId: string;
  baseUrl: string;
  verifiedAt: string | null;
  snippets: {
    html: string;
    nextjs: string;
  };
  onVerified: (verifiedAt: string) => void;
}

export function SnippetTabs({
  studyId,
  baseUrl,
  verifiedAt,
  snippets,
  onVerified,
}: SnippetTabsProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<'html' | 'nextjs'>('html');
  const [polling, setPolling] = useState(false);
  const [copied, setCopied] = useState(false);

  const code = tab === 'html' ? snippets.html : snippets.nextjs;

  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch<{ verifiedAt: string | null }>(
          `/api/studies/${studyId}/verify-status`,
        );
        if (res.verifiedAt) {
          setPolling(false);
          onVerified(res.verifiedAt);
          toast('Tracker berhasil terverifikasi');
        }
      } catch {
        // ignore transient polling error
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [polling, studyId, onVerified, toast]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
    toast('Snippet disalin');
  };

  const handleVerify = () => {
    const url = new URL(baseUrl);
    url.searchParams.set('utest_verify', '1');
    url.searchParams.set('utest_study_id', studyId);
    window.open(url.toString(), '_blank', 'noopener');
    setPolling(true);
    toast('Menunggu ping verifikasi dari web target...', 'info');
  };

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-ios-ink">Pasang Tracker</h3>
          {verifiedAt ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              Terpasang
            </span>
          ) : (
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-ios-fill-secondary text-ios-secondary border border-ios-sep">
              Belum diverifikasi
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Format snippet tracker"
          className="inline-flex rounded-xl bg-ios-fill p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'html'}
            onClick={() => setTab('html')}
            className={`px-2.5 py-1 text-xs font-medium rounded-[9px] cursor-pointer transition-[background-color,color] duration-150 ${
              tab === 'html'
                ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                : 'text-ios-secondary hover:text-ios-ink'
            }`}
          >
            HTML / Vite
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'nextjs'}
            onClick={() => setTab('nextjs')}
            className={`px-2.5 py-1 text-xs font-medium rounded-[9px] cursor-pointer transition-[background-color,color] duration-150 ${
              tab === 'nextjs'
                ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                : 'text-ios-secondary hover:text-ios-ink'
            }`}
          >
            Next.js
          </button>
        </div>
      </div>

      <pre className="bg-zinc-950 text-zinc-100 border border-zinc-800 rounded-xl p-3.5 text-xs font-mono overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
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
        <Button variant="primary" size="sm" onClick={handleVerify}>
          {polling ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Mengecek...
            </>
          ) : (
            <>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Verifikasi
            </>
          )}
        </Button>
        {polling && (
          <Button variant="secondary" size="sm" onClick={() => setPolling(false)}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Batal
          </Button>
        )}
      </div>
    </div>
  );
}
