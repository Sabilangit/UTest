import { useState } from 'react';
import { ChevronDown, ChevronUp, Copy, KeyRound, Lightbulb, ArrowDownLeft, ArrowDownRight } from 'lucide-react';

interface MissionBarPreviewProps {
  orderIndex: number;
  totalMissions: number;
  title: string;
  contextText: string;
  instruction: string;
  hintText: string;
  demoAccountEnabled: boolean;
  demoAccountLabel: string;
  demoAccountEmail: string;
  demoAccountPassword: string;
  onCopyDemo?: (label: string) => void;
}

export function MissionBarPreview({
  orderIndex,
  totalMissions,
  title,
  contextText,
  instruction,
  hintText,
  demoAccountEnabled,
  demoAccountLabel,
  demoAccountEmail,
  demoAccountPassword,
  onCopyDemo,
}: MissionBarPreviewProps) {
  const [ctxOpen, setCtxOpen] = useState(true);
  const [hintOpen, setHintOpen] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [corner, setCorner] = useState<'bottom-right' | 'bottom-left'>('bottom-right');

  return (
    <div className="bg-zinc-100 border border-zinc-200 rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span className="font-medium text-zinc-700">Live Preview Mission Bar</span>
        <span className="tabular-nums">
          Posisi: {corner === 'bottom-right' ? 'Kanan Bawah' : 'Kiri Bawah'}
        </span>
      </div>

      <div
        className={`flex ${corner === 'bottom-right' ? 'justify-end' : 'justify-start'}`}
      >
        <div className="w-full max-w-[360px] bg-white border border-zinc-200 rounded-lg overflow-hidden text-zinc-900">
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
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setCorner((c) => (c === 'bottom-right' ? 'bottom-left' : 'bottom-right'))
                }
                title="Pindah sudut"
                className="p-1 rounded hover:bg-zinc-100 text-zinc-500 cursor-pointer"
              >
                {corner === 'bottom-right' ? (
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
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
                  {contextText}
                </p>
              )}
            </div>
          )}

          {/* Instruksi Utama */}
          <div className="px-3.5 py-3 space-y-2.5">
            <p className="text-sm font-medium text-zinc-900 leading-snug">
              {instruction || 'Tulis instruksi tugas untuk responden...'}
            </p>

            {/* Action Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {hintText.trim() !== '' && (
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
                className="ml-auto text-xs text-zinc-400 hover:text-zinc-700 cursor-default"
              >
                Menyerah
              </button>
            </div>

            {hintOpen && hintText.trim() !== '' && (
              <div className="bg-amber-50 border border-amber-200 rounded-md px-3 py-2 text-xs text-amber-800">
                {hintText}
              </div>
            )}

            {demoOpen && demoAccountEnabled && (
              <div className="bg-zinc-50 border border-zinc-200 rounded-md px-3 py-2 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Email</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(demoAccountEmail);
                      onCopyDemo?.('Email demo disalin');
                    }}
                    className="inline-flex items-center gap-1 font-mono text-zinc-900 hover:underline cursor-pointer"
                  >
                    {demoAccountEmail || '—'}
                    <Copy className="w-3 h-3 text-zinc-400" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Password</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(demoAccountPassword);
                      onCopyDemo?.('Password demo disalin');
                    }}
                    className="inline-flex items-center gap-1 font-mono text-zinc-900 hover:underline cursor-pointer"
                  >
                    {demoAccountPassword || '—'}
                    <Copy className="w-3 h-3 text-zinc-400" />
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
