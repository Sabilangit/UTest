import { useState, type ReactNode } from 'react';
import {
  formatCompactInstruction,
  getNextDockCorner,
  normalizeGuardrailConfig,
  parseDockCorner,
  parseRichInstruction,
  type DockCorner,
  type MissionGuardrailConfig,
  type MissionSuccessType,
  type MobileDockEdge,
  type RichInlineToken,
} from '@utest/shared';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  GripVertical,
  KeyRound,
  Lightbulb,
  Minus,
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

function renderPreviewInline(tokens: RichInlineToken[], keyPrefix: string, onCopy: (v: string) => void) {
  return tokens.map((tok, idx) => {
    if (tok.type === 'text') return <span key={`${keyPrefix}-${idx}`}>{tok.value}</span>;
    if (tok.type === 'bold') {
      return (
        <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-zinc-950">
          {tok.value}
        </strong>
      );
    }
    return (
      <button
        key={`${keyPrefix}-${idx}`}
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(tok.value);
          onCopy(tok.value);
        }}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-zinc-100 border border-zinc-300 font-mono text-[11px] text-zinc-900 hover:bg-zinc-200 cursor-pointer"
      >
        {tok.value}
        <Copy className="w-2.5 h-2.5 text-zinc-500" aria-hidden="true" />
      </button>
    );
  });
}

function RichPreviewText({
  text,
  onCopy,
}: {
  text: string;
  onCopy: (value: string) => void;
}) {
  const blocks = parseRichInstruction(text);
  if (blocks.length === 0) return null;
  const nodes: ReactNode[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i];
    if (b.kind === 'paragraph') {
      nodes.push(
        <div key={`pv-p-${i}`} className={nodes.length > 0 ? 'mt-1' : undefined}>
          {renderPreviewInline(b.tokens, `pv-p${i}`, onCopy)}
        </div>,
      );
      i += 1;
      continue;
    }
    const isOrdered = Boolean(b.marker);
    const items: ReactNode[] = [];
    while (i < blocks.length && blocks[i].kind === 'bullet' && Boolean(blocks[i].marker) === isOrdered) {
      items.push(
        <li key={`pv-li-${i}`}>{renderPreviewInline(blocks[i].tokens, `pv-b${i}`, onCopy)}</li>,
      );
      i += 1;
    }
    nodes.push(
      isOrdered ? (
        <ol key={`pv-ol-${i}`} className="list-decimal pl-4 mt-1 space-y-0.5">
          {items}
        </ol>
      ) : (
        <ul key={`pv-ul-${i}`} className="list-disc pl-4 mt-1 space-y-0.5">
          {items}
        </ul>
      ),
    );
  }
  return <>{nodes}</>;
}

function getPreviewCornerMeta(corner: DockCorner): {
  badge: string;
  nextLabel: string;
  Icon: typeof ArrowDownLeft;
} {
  switch (corner) {
    case 'bottom-left':
      return { badge: 'Kiri Bawah', nextLabel: 'Pindah ke kiri bawah', Icon: ArrowDownLeft };
    case 'top-left':
      return { badge: 'Kiri Atas', nextLabel: 'Pindah ke kiri atas', Icon: ArrowUpLeft };
    case 'top-right':
      return { badge: 'Kanan Atas', nextLabel: 'Pindah ke kanan atas', Icon: ArrowUpRight };
    case 'bottom-right':
    default:
      return { badge: 'Kanan Bawah', nextLabel: 'Pindah ke kanan bawah', Icon: ArrowDownRight };
  }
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
  const [minimized, setMinimized] = useState(false);
  const [copiedField, setCopiedField] = useState<'email' | 'pass' | null>(null);
  const [corner, setCorner] = useState<DockCorner>(() => parseDockCorner(null));
  const [mobileDock, setMobileDock] = useState<MobileDockEdge>('top');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  const cfg = normalizeGuardrailConfig(guardrailConfig);
  const showHintButton = hintText.trim() !== '' || cfg.visualHintEnabled;
  const compactInstr =
    formatCompactInstruction(instruction) || title || 'Tulis instruksi tugas untuk responden...';
  const currentCornerMeta = getPreviewCornerMeta(corner);
  const nextCorner = getNextDockCorner(corner);
  const nextCornerMeta = getPreviewCornerMeta(nextCorner);
  const NextCornerIcon = nextCornerMeta.Icon;
  const nearTop =
    device === 'mobile'
      ? mobileDock === 'top'
      : corner === 'top-left' || corner === 'top-right';

  const desktopAlignClass =
    corner === 'bottom-right'
      ? 'items-end justify-end'
      : corner === 'bottom-left'
        ? 'items-end justify-start'
        : corner === 'top-left'
          ? 'items-start justify-start'
          : 'items-start justify-end';

  const handleCopy = (field: 'email' | 'pass', value: string, msg: string) => {
    navigator.clipboard?.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1500);
    onCopyDemo?.(msg);
  };

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl shadow-[var(--ios-shadow-card)] overflow-hidden">
      {/* Preview Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-ios-sep bg-ios-fill-secondary flex flex-wrap items-center justify-between gap-2 text-xs text-ios-secondary">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-ios-ink">Live Preview</span>
          {cfg.showBriefingBeforeStart && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-ios-fill text-ios-ink">
              Briefing
            </span>
          )}
          {cfg.checkpoints.length > 0 && !cfg.showCheckpointsInBar && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-ios-fill text-ios-ink tabular-nums">
              {cfg.checkpoints.length} langkah
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Mode tampilan preview"
            className="inline-flex rounded-xl bg-ios-fill p-0.5"
          >
            <button
              type="button"
              aria-label="Tampilan Desktop"
              aria-pressed={device === 'desktop'}
              onClick={() => setDevice('desktop')}
              className={`p-1.5 rounded-lg cursor-pointer transition-[background-color,color] duration-150 ${
                device === 'desktop'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Monitor className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Tampilan Mobile"
              aria-pressed={device === 'mobile'}
              onClick={() => setDevice('mobile')}
              className={`p-1.5 rounded-lg cursor-pointer transition-[background-color,color] duration-150 ${
                device === 'mobile'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Smartphone className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          {device === 'desktop' && (
            <span className="text-[11px] tabular-nums hidden sm:inline">
              {currentCornerMeta.badge}
            </span>
          )}
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            className="px-2 py-1 rounded-lg border border-ios-sep bg-ios-surface text-[11px] font-medium text-ios-ink hover:bg-ios-fill-secondary cursor-pointer"
          >
            {minimized ? 'Mode Penuh' : 'Mode Ringkas'}
          </button>
        </div>
      </div>

      {/* Browser / Device Frame Chrome */}
      {device === 'desktop' ? (
        <div className="border-b border-ios-sep bg-ios-surface px-3 py-1.5 flex items-center gap-2">
          <div className="flex items-center gap-1" aria-hidden="true">
            <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-600" />
            <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-600" />
            <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-600" />
          </div>
          <div className="flex-1 min-w-0 px-2.5 py-0.5 rounded-lg bg-ios-fill-secondary border border-ios-sep text-[11px] font-mono text-ios-secondary truncate">
            {startUrl || '/'}
          </div>
        </div>
      ) : (
        <div className="border-b border-ios-sep bg-ios-surface px-3 py-1.5 flex items-center justify-between text-[11px] text-ios-secondary tabular-nums">
          <span className="font-semibold text-ios-ink">09:41</span>
          <span className="px-2.5 py-0.5 rounded-full bg-ios-fill-secondary font-mono truncate max-w-[190px]">
            {startUrl || '/'}
          </span>
          <span className="text-[11px]">iPhone</span>
        </div>
      )}

      {/* Dot-Grid Stage */}
      <div
        className={`utest-dot-grid flex min-h-[250px] ${
          device === 'mobile'
            ? mobileDock === 'top'
              ? 'items-start justify-center pt-0 px-3 pb-6'
              : 'items-end justify-center pt-6 px-3 pb-0'
            : `p-4 ${desktopAlignClass}`
        }`}
      >
        {minimized ? (
          <div
            className={`bg-white border border-zinc-300 text-zinc-900 rounded-full shadow-sm pl-2.5 pr-1.5 py-1.5 flex items-center gap-1.5 min-h-[40px] ${
              device === 'mobile' ? 'w-full max-w-[320px] my-2' : 'max-w-[360px] w-full'
            }`}
          >
            <GripVertical className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setMinimized(false)}
              title={compactInstr}
              className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-900 text-white tabular-nums shrink-0">
                Task {orderIndex}/{Math.max(1, totalMissions)}
              </span>
              <span className="text-xs font-medium text-zinc-900 truncate">{compactInstr}</span>
            </button>
            <div className="flex items-center gap-1 shrink-0">
              {showHintButton && (
                <button
                  type="button"
                  onClick={() => {
                    setMinimized(false);
                    setHintOpen(true);
                  }}
                  title="Petunjuk"
                  aria-label="Buka petunjuk"
                  className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer ${
                    hintOpen
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                </button>
              )}
              {device === 'mobile' && (
                <button
                  type="button"
                  onClick={() => setMobileDock((d) => (d === 'bottom' ? 'top' : 'bottom'))}
                  title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  className="w-7 h-7 rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 flex items-center justify-center cursor-pointer"
                >
                  {mobileDock === 'bottom' ? (
                    <ArrowUp className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMinimized(false)}
                title="Buka detail tugas"
                aria-label="Buka detail tugas"
                className="w-7 h-7 rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 flex items-center justify-center cursor-pointer"
              >
                {nearTop ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        ) : (
        <div
          className={`w-full bg-white border border-zinc-200 text-zinc-900 shadow-[0_8px_24px_rgba(0,0,0,0.08)] overflow-hidden ${
            device === 'mobile'
              ? mobileDock === 'top'
                ? 'max-w-[320px] rounded-b-2xl border-t-0'
                : 'max-w-[320px] rounded-t-2xl border-b-0'
              : 'max-w-[360px] rounded-[20px]'
          }`}
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 border-b border-zinc-200 flex items-center justify-between gap-2 bg-white">
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-zinc-900 text-white tabular-nums shrink-0">
                Task {orderIndex}/{Math.max(1, totalMissions)}
              </span>
              <span className="text-xs font-medium text-zinc-800 truncate">
                {title || 'Judul Task'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {device === 'desktop' ? (
                <button
                  type="button"
                  onClick={() => setCorner(nextCorner)}
                  title={nextCornerMeta.nextLabel}
                  aria-label={nextCornerMeta.nextLabel}
                  className="p-1 rounded border border-zinc-200 hover:bg-zinc-50 text-zinc-500 cursor-pointer"
                >
                  <NextCornerIcon className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMobileDock((d) => (d === 'bottom' ? 'top' : 'bottom'))}
                  title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  className="p-1 rounded border border-zinc-200 hover:bg-zinc-50 text-zinc-500 cursor-pointer"
                >
                  {mobileDock === 'bottom' ? (
                    <ArrowUp className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="Ringkaskan"
                aria-label="Ringkaskan panel"
                className="p-1 rounded border border-zinc-200 hover:bg-zinc-50 text-zinc-500 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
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
                <div className="mt-1 text-xs text-zinc-600 leading-relaxed">
                  <RichPreviewText
                    text={contextText}
                    onCopy={(v) => onCopyDemo?.(`Teks disalin: ${v}`)}
                  />
                </div>
              )}
            </div>
          )}

          {/* Instruksi Utama */}
          <div className="px-3.5 py-3 space-y-2.5">
            <div className="text-sm font-medium text-zinc-900 leading-snug">
              {instruction ? (
                <RichPreviewText
                  text={instruction}
                  onCopy={(v) => onCopyDemo?.(`Teks disalin: ${v}`)}
                />
              ) : (
                'Tulis instruksi tugas untuk responden...'
              )}
            </div>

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
                        {demoAccountEmail || '-'}
                        <Copy className="w-3 h-3 text-zinc-500" aria-hidden="true" />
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
                        {demoAccountPassword || '-'}
                        <Copy className="w-3 h-3 text-zinc-500" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
