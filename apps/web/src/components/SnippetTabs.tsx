import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, RefreshCw, X } from 'lucide-react';
import { apiFetch } from '../api/client.js';
import { useToast } from './ToastProvider.js';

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
    <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-zinc-900">Pasang Tracker</h3>
          {verifiedAt ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle2 className="w-3 h-3" />
              Terpasang
            </span>
          ) : (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-zinc-50 text-zinc-600 border border-zinc-200">
              Belum diverifikasi
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Format snippet tracker"
          className="inline-flex rounded-md border border-zinc-200 p-0.5 bg-zinc-50"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'html'}
            onClick={() => setTab('html')}
            className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
              tab === 'html'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 border border-transparent'
            }`}
          >
            HTML / Vite
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'nextjs'}
            onClick={() => setTab('nextjs')}
            className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
              tab === 'nextjs'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 border border-transparent'
            }`}
          >
            Next.js
          </button>
        </div>
      </div>

      <pre className="bg-zinc-950 text-zinc-100 rounded-md p-3 text-xs font-mono overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
            copied
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Tersalin' : 'Salin'}
        </button>
        <button
          type="button"
          onClick={handleVerify}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
        >
          {polling ? (
            <>
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Mengecek...
            </>
          ) : (
            <>
              <ExternalLink className="w-3.5 h-3.5" />
              Verifikasi
            </>
          )}
        </button>
        {polling && (
          <button
            type="button"
            onClick={() => setPolling(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Batal
          </button>
        )}
      </div>
    </div>
  );
}
