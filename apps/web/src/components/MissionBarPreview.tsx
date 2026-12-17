import { useState } from 'react';
import {
  normalizeGuardrailConfig,
  parseCopyableTokens,
  type MissionGuardrailConfig,
  type MissionSuccessType,
} from '@utest/shared';
import {
  ArrowDownLeft,
  ArrowDownRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  KeyRound,
  Lightbulb,
  Monitor,
  Smartphone,
} from 'lucide-react';

interface MissionBarPreviewProps {
  orderIndex: number;
  totalMissions: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  startUrl?: string;
  demoAccountEnabled: boolean;
  demoAccountLabel: string;
  demoAccountEmail: string;
  demoAccountPassword: string;
  demoAccountNote?: string;
  guardrailConfig?: MissionGuardrailConfig;
  successType?: MissionSuccessType;
  onCopyDemo?: (label: string) => void;
}

function RichPreviewText({
  text,
  onCopy,
}: {
  text: string;
  onCopy: (value: string) => void;
}) {
  const tokens = parseCopyableTokens(text);
  return (
    <>
      {tokens.map((tok, idx) =>
        tok.type === 'text' ? (
          <span key={idx}>{tok.value}</span>
        ) : (
          <button
            key={idx}
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(tok.value);
              onCopy(tok.value);
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-zinc-100 border border-zinc-300 font-mono text-[11px] text-zinc-900 hover:bg-zinc-200 cursor-pointer"
          >
            {tok.value}
            <Copy className="w-2.5 h-2.5 text-zinc-500" />
          </button>
        ),
      )}
    </>
  );
}

export function MissionBarPreview({
  orderIndex,
  totalMissions,
  title,
  contextText,
  instruction,
  hintText,
  startUrl = '/',
  demoAccountEnabled,
  demoAccountLabel,
  demoAccountEmail,
  demoAccountPassword,
  demoAccountNote = '',
  guardrailConfig,
  successType,
  onCopyDemo,
}: MissionBarPreviewProps) {
  const [ctxOpen, setCtxOpen] = useState(true);
  const [hintOpen, setHintOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<'email' | 'pass' | null>(null);
  const [corner, setCorner] = useState<'bottom-right' | 'bottom-left'>('bottom-right');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  const cfg = normalizeGuardrailConfig(guardrailConfig);
  const showHintButton = hintText.trim() !== '' || cfg.visualHintEnabled;

  const handleCopy = (field: 'email' | 'pass', value: string, msg: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
    onCopyDemo?.(msg);
  };

  return (
    <div className="bg-white border border-zinc-200 rounded-lg overflow-hidden">
      {/* Preview Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-zinc-200 bg-zinc-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
        <div className="flex items-center gap-2">
          <span className="font-medium text-zinc-800">Live Preview</span>
          {cfg.showBriefingBeforeStart && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700">
              Briefing
            </span>
          )}
          {cfg.checkpoints.length > 0 && !cfg.showCheckpointsInBar && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-700 tabular-nums">
              {cfg.checkpoints.length} langkah
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Mode tampilan preview"
            className="inline-flex rounded border border-zinc-200 bg-white p-0.5"
          >
            <button
              type="button"
              aria-label="Tampilan Desktop"
              aria-pressed={device === 'desktop'}
              onClick={() => setDevice('desktop')}
              className={`p-1 rounded cursor-pointer transition-colors ${
                device === 'desktop' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Monitor className="w-3 h-3" />
            </button>
            <button
              type="button"
              aria-label="Tampilan Mobile"
              aria-pressed={device === 'mobile'}
              onClick={() => setDevice('mobile')}
              className={`p-1 rounded cursor-pointer transition-colors ${
                device === 'mobile' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Smartphone className="w-3 h-3" />
            </button>
          </div>
          {device === 'desktop' && (
            <span className="text-[11px] tabular-nums hidden sm:inline">
              {corner === 'bottom-right' ? 'Kanan' : 'Kiri'}
            </span>
          )}
        </div>
      </div>

      {/* Browser Frame Chrome */}
      <div className="border-b border-zinc-200 bg-white px-3 py-1.5 flex items-center gap-2">
        <div className="flex items-center gap-1" aria-hidden="true">
          <span className="w-2 h-2 rounded-full bg-zinc-300" />
          <span className="w-2 h-2 rounded-full bg-zinc-300" />
          <span className="w-2 h-2 rounded-full bg-zinc-300" />
        </div>
        <div className="flex-1 min-w-0 px-2 py-0.5 rounded bg-zinc-50 border border-zinc-200/80 text-[10.5px] font-mono text-zinc-500 truncate">
          {startUrl || '/'}
        </div>
      </div>

      {/* Dot-Grid Stage */}
      <div
        className={`utest-dot-grid flex ${
          device === 'mobile'
            ? 'justify-center pt-6 px-3 pb-0'
            : `p-4 pt-6 ${corner === 'bottom-right' ? 'justify-end' : 'justify-start'}`
        }`}
      >
        <div
          className={`w-full bg-white border border-zinc-200 text-zinc-900 shadow-sm overflow-hidden ${
            device === 'mobile'
              ? 'max-w-[320px] rounded-t-xl border-b-0'
              : 'max-w-[360px] rounded-lg'
          }`}
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 border-b border-zinc-200 flex items-center justify-between bg-white">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-zinc-900 text-white tabular-nums shrink-0">
                Task {orderIndex}/{Math.max(1, totalMissions)}
              </span>
              <span className="text-xs font-medium text-zinc-800 truncate">
                {title || 'Judul Task'}
              </span>
            </div>
            {device === 'desktop' && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setCorner((c) => (c === 'bottom-right' ? 'bottom-left' : 'bottom-right'))
                  }
                  title="Pindah sudut"
                  aria-label="Pindah sudut"
                  className="p-1 rounded hover:bg-zinc-100 text-zinc-500 cursor-pointer"
                >
                  {corner === 'bottom-right' ? (
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Konteks Awal (Default Terbuka) */}
          {contextText.trim() !== '' && (
            <div className="bg-[#F8FAFC] border-b border-zinc-200 border-l-[3px] border-l-zinc-400 px-3.5 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Konteks Awal
                </span>
                <button
                  type="button"
                  onClick={() => setCtxOpen((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500 hover:text-zinc-800 cursor-pointer"
                >
                  {ctxOpen ? (
                    <>
                      Tutup <ChevronUp className="w-3 h-3" />
                    </>
                  ) : (
                    <>
                      Buka <ChevronDown className="w-3 h-3" />
                    </>
                  )}
                </button>
              </div>
              {ctxOpen && (
                <p className="mt-1 text-xs text-zinc-600 leading-relaxed whitespace-pre-line">
                  <RichPreviewText
                    text={contextText}
                    onCopy={(v) => onCopyDemo?.(`Teks disalin: ${v}`)}
                  />
                </p>
              )}
            </div>
          )}

          {/* Instruksi Utama */}
          <div className="px-3.5 py-3 space-y-2.5">
            <p className="text-sm font-medium text-zinc-900 leading-snug">
              {instruction ? (
                <RichPreviewText
                  text={instruction}
                  onCopy={(v) => onCopyDemo?.(`Teks disalin: ${v}`)}
                />
              ) : (
                'Tulis instruksi tugas untuk responden...'
              )}
            </p>

            {/* Checkpoints Preview */}
            {cfg.checkpoints.length > 0 && cfg.showCheckpointsInBar && (
              <div className="bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-1.5 space-y-1">
                {cfg.checkpoints.map((cp) => (
                  <div key={cp.id} className="flex items-center gap-1.5 text-[11px] text-zinc-600">
                    <span>○</span>
                    <span className="truncate">{cp.label}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Action Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {successType === 'manual' && (
                <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-900 text-white">
                  Selesai
                </span>
              )}

              {showHintButton && (
                <button
                  type="button"
                  onClick={() => setHintOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    hintOpen
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  Petunjuk
                </button>
              )}

              {demoAccountEnabled && (
                <button
                  type="button"
                  onClick={() => setDemoOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    demoOpen
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {demoAccountLabel || 'Akun Demo'}
                </button>
              )}

              <button
                type="button"
                className="ml-auto text-xs text-zinc-500 hover:text-zinc-800 cursor-default"
              >
                Lewati
              </button>
            </div>

            {hintOpen && showHintButton && (
              <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-800 space-y-1.5">
                <div>{hintText || 'Perhatikan tombol atau menu utama di halaman ini.'}</div>
                {cfg.visualHintEnabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-300 text-[11px] font-medium text-amber-800">
                    <Crosshair className="w-3 h-3" />
                    Tunjukkan Lokasi
                  </span>
                )}
              </div>
            )}

            {demoOpen && demoAccountEnabled && (
              <div className="bg-zinc-50 border border-zinc-200 rounded-md px-3 py-2 text-xs space-y-1.5">
                {demoAccountNote && (
                  <p className="text-[11px] text-zinc-500">{demoAccountNote}</p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Email</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('email', demoAccountEmail, 'Email demo disalin')}
                    className={`inline-flex items-center gap-1 font-mono hover:underline cursor-pointer ${
                      copiedField === 'email' ? 'text-emerald-700' : 'text-zinc-900'
                    }`}
                  >
                    {copiedField === 'email' ? (
                      <>
                        <Check className="w-3 h-3" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        {demoAccountEmail || '—'}
                        <Copy className="w-3 h-3 text-zinc-500" />
                      </>
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Password</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('pass', demoAccountPassword, 'Password demo disalin')}
                    className={`inline-flex items-center gap-1 font-mono hover:underline cursor-pointer ${
                      copiedField === 'pass' ? 'text-emerald-700' : 'text-zinc-900'
                    }`}
                  >
                    {copiedField === 'pass' ? (
                      <>
                        <Check className="w-3 h-3" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        {demoAccountPassword || '—'}
                        <Copy className="w-3 h-3 text-zinc-500" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
