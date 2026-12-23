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
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Crosshair,
  GripVertical,
  KeyRound,
  Lightbulb,
  Minus,
  Monitor,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  Smartphone,
  Sun,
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
  const [previewMode, setPreviewMode] = useState<'card' | 'pill' | 'edge-tab'>('card');
  const [surfaceTone, setSurfaceTone] = useState<'light' | 'dark'>('light');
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
    <div className="bg-mz-surface border border-mz-border rounded-xl overflow-hidden">
      {/* Preview Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-mz-border bg-mz-tile flex flex-wrap items-center justify-between gap-2 text-xs text-mz-muted">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-mz-ink">Live Preview</span>
          {cfg.checkpoints.length > 0 && !cfg.showCheckpointsInBar && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-mz-surface border border-mz-border text-mz-ink tabular-nums">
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
              onClick={() => {
                setDevice('mobile');
                if (previewMode === 'edge-tab') setPreviewMode('pill');
              }}
              className={`p-1.5 rounded-lg cursor-pointer transition-[background-color,color] duration-150 ${
                device === 'mobile'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Smartphone className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          <div
            role="group"
            aria-label="Tema permukaan web target"
            className="inline-flex rounded-xl bg-ios-fill p-0.5"
          >
            <button
              type="button"
              aria-label="Permukaan Terang"
              aria-pressed={surfaceTone === 'light'}
              onClick={() => setSurfaceTone('light')}
              className={`p-1.5 rounded-lg cursor-pointer transition-[background-color,color] duration-150 ${
                surfaceTone === 'light'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Sun className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Permukaan Gelap"
              aria-pressed={surfaceTone === 'dark'}
              onClick={() => setSurfaceTone('dark')}
              className={`p-1.5 rounded-lg cursor-pointer transition-[background-color,color] duration-150 ${
                surfaceTone === 'dark'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              <Moon className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
          {device === 'desktop' && (
            <span className="text-[11px] tabular-nums hidden sm:inline">
              {currentCornerMeta.badge}
            </span>
          )}
          <div
            role="group"
            aria-label="Mode tampilan floating tab"
            className="inline-flex rounded-xl bg-ios-fill p-0.5 text-[11px]"
          >
            <button
              type="button"
              onClick={() => setPreviewMode('card')}
              className={`px-2 py-1 rounded-lg font-medium cursor-pointer transition-[background-color,color] duration-150 ${
                previewMode === 'card'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              Kartu
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('pill')}
              className={`px-2 py-1 rounded-lg font-medium cursor-pointer transition-[background-color,color] duration-150 ${
                previewMode === 'pill'
                  ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                  : 'text-ios-secondary hover:text-ios-ink'
              }`}
            >
              Pill
            </button>
            {device === 'desktop' && (
              <button
                type="button"
                onClick={() => setPreviewMode('edge-tab')}
                className={`px-2 py-1 rounded-lg font-medium cursor-pointer transition-[background-color,color] duration-150 ${
                  previewMode === 'edge-tab'
                    ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                    : 'text-ios-secondary hover:text-ios-ink'
                }`}
              >
                Tepi
              </button>
            )}
          </div>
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
        className={`flex min-h-[250px] transition-colors duration-200 ${
          surfaceTone === 'dark' ? 'bg-zinc-950' : 'utest-dot-grid'
        } ${
          device === 'mobile'
            ? mobileDock === 'top'
              ? 'items-start justify-center pt-0 px-3 pb-6'
              : 'items-end justify-center pt-6 px-3 pb-0'
            : previewMode === 'edge-tab'
              ? corner.endsWith('left')
                ? 'items-center justify-start py-4 pr-4 pl-0'
                : 'items-center justify-end py-4 pl-4 pr-0'
              : `p-4 ${desktopAlignClass}`
        }`}
      >
        {previewMode === 'edge-tab' && device === 'desktop' ? (
          <div
            className={`w-[42px] py-2.5 px-1.5 border flex flex-col items-center gap-2 shadow-lg transition-transform duration-150 cursor-pointer ${
              corner.endsWith('left')
                ? 'border-l-0 rounded-r-2xl hover:translate-x-1'
                : 'border-r-0 rounded-l-2xl hover:-translate-x-1'
            } ${
              surfaceTone === 'dark'
                ? 'bg-zinc-900/90 border-white/15 text-zinc-100'
                : 'bg-white/95 border-zinc-200 text-zinc-900'
            }`}
            onClick={() => setPreviewMode('card')}
            title="Klik untuk membuka panel"
          >
            <GripVertical className="w-3 h-3 opacity-60" aria-hidden="true" />
            <span className="w-2 h-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
            <span className="text-[10.5px] font-bold tabular-nums">
              T{orderIndex}/{Math.max(1, totalMissions)}
            </span>
            {cfg.checkpoints.length > 0 && (
              <div className="flex flex-col gap-1" aria-hidden="true">
                {cfg.checkpoints.map((cp) => (
                  <span
                    key={cp.id}
                    className={`w-1.5 h-1.5 rounded-full ${
                      surfaceTone === 'dark' ? 'bg-zinc-700' : 'bg-zinc-300'
                    }`}
                  />
                ))}
              </div>
            )}
            {corner.endsWith('left') ? (
              <ChevronRight className="w-3.5 h-3.5 opacity-70" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5 opacity-70" />
            )}
          </div>
        ) : previewMode === 'pill' ? (
          <div
            className={`border rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-1.5 min-h-[40px] shadow-sm ${
              device === 'mobile' ? 'w-full max-w-[320px] my-2' : 'max-w-[390px] w-full'
            } ${
              surfaceTone === 'dark'
                ? 'bg-zinc-900/90 border-white/15 text-zinc-100'
                : 'bg-white/95 border-zinc-300 text-zinc-900'
            }`}
          >
            <GripVertical className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setPreviewMode('card')}
              title={compactInstr}
              className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums shrink-0 ${
                  surfaceTone === 'dark' ? 'bg-white text-zinc-900' : 'bg-zinc-900 text-white'
                }`}
              >
                Task {orderIndex}/{Math.max(1, totalMissions)}
              </span>
              <span className="text-xs font-medium truncate">{compactInstr}</span>
            </button>
            {cfg.checkpoints.length > 0 && (
              <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                {cfg.checkpoints.map((cp) => (
                  <span
                    key={cp.id}
                    className={`w-1.5 h-1.5 rounded-full ${
                      surfaceTone === 'dark' ? 'bg-zinc-700' : 'bg-zinc-300'
                    }`}
                  />
                ))}
              </div>
            )}
            <div className="flex items-center gap-1 shrink-0">
              <span
                title="Tandai kendala"
                className={`w-7 h-7 rounded-full border flex items-center justify-center ${
                  surfaceTone === 'dark'
                    ? 'bg-zinc-800 border-white/15 text-zinc-300'
                    : 'bg-white border-zinc-200 text-zinc-600'
                }`}
              >
                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              {showHintButton && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewMode('card');
                    setHintOpen(true);
                  }}
                  title="Petunjuk"
                  aria-label="Buka petunjuk"
                  className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer ${
                    hintOpen
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : surfaceTone === 'dark'
                        ? 'bg-zinc-800 border-white/15 text-zinc-300'
                        : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                </button>
              )}
              {device === 'desktop' && (
                <button
                  type="button"
                  onClick={() => setPreviewMode('edge-tab')}
                  title="Sematkan ke tepi layar"
                  aria-label="Sematkan ke tepi layar"
                  className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer ${
                    surfaceTone === 'dark'
                      ? 'bg-zinc-800 border-white/15 text-zinc-300'
                      : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  {corner.endsWith('left') ? (
                    <PanelLeft className="w-3.5 h-3.5" />
                  ) : (
                    <PanelRight className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              {device === 'mobile' && (
                <button
                  type="button"
                  onClick={() => setMobileDock((d) => (d === 'bottom' ? 'top' : 'bottom'))}
                  title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer ${
                    surfaceTone === 'dark'
                      ? 'bg-zinc-800 border-white/15 text-zinc-300'
                      : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                  }`}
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
                onClick={() => setPreviewMode('card')}
                title="Buka detail tugas"
                aria-label="Buka detail tugas"
                className={`w-7 h-7 rounded-full border flex items-center justify-center cursor-pointer ${
                  surfaceTone === 'dark'
                    ? 'bg-zinc-800 border-white/15 text-zinc-300'
                    : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                }`}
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
          className={`w-full border shadow-[0_14px_34px_rgba(15,23,42,0.14)] overflow-hidden transition-colors duration-200 ${
            surfaceTone === 'dark'
              ? 'bg-[#111318]/95 border-white/15 text-slate-100'
              : 'bg-white/95 border-[#E6EAF0] text-[#111827]'
          } ${
            device === 'mobile'
              ? mobileDock === 'top'
                ? 'max-w-[320px] rounded-b-2xl border-t-0'
                : 'max-w-[320px] rounded-t-2xl border-b-0'
              : 'max-w-[360px] rounded-[20px]'
          }`}
        >
          {/* Maze Blue Progress Track */}
          <div className={surfaceTone === 'dark' ? 'h-[3px] w-full bg-white/10' : 'h-[3px] w-full bg-[#E6EAF0]'}>
            <div
              className="h-full bg-[#0068FF] transition-[width] duration-200"
              style={{ width: `${Math.round((orderIndex / Math.max(1, totalMissions)) * 100)}%` }}
            />
          </div>

          {/* Header */}
          <div
            className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${
              surfaceTone === 'dark' ? 'border-white/10' : 'border-[#E6EAF0]'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <GripVertical className="w-3.5 h-3.5 opacity-50 shrink-0" aria-hidden="true" />
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border tabular-nums shrink-0 ${
                  surfaceTone === 'dark'
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                    : 'bg-[#EBF3FF] text-[#0068FF] border-[#BFDBFE]'
                }`}
              >
                Task {orderIndex}/{Math.max(1, totalMissions)}
              </span>
              <span className="text-xs font-semibold truncate">
                {title || 'Judul Task'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {device === 'desktop' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setCorner(nextCorner)}
                    title={nextCornerMeta.nextLabel}
                    aria-label={nextCornerMeta.nextLabel}
                    className={`p-1 rounded border cursor-pointer ${
                      surfaceTone === 'dark'
                        ? 'border-white/15 text-zinc-300 hover:bg-zinc-800'
                        : 'border-zinc-200 text-zinc-500 hover:bg-zinc-50'
                    }`}
                  >
                    <NextCornerIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('edge-tab')}
                    title="Sematkan ke tepi layar"
                    aria-label="Sematkan ke tepi layar"
                    className={`p-1 rounded border cursor-pointer ${
                      surfaceTone === 'dark'
                        ? 'border-white/15 text-zinc-300 hover:bg-zinc-800'
                        : 'border-zinc-200 text-zinc-500 hover:bg-zinc-50'
                    }`}
                  >
                    {corner.endsWith('left') ? (
                      <PanelLeft className="w-3.5 h-3.5" />
                    ) : (
                      <PanelRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setMobileDock((d) => (d === 'bottom' ? 'top' : 'bottom'))}
                  title={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  aria-label={mobileDock === 'bottom' ? 'Pindah ke atas' : 'Pindah ke bawah'}
                  className={`p-1 rounded border cursor-pointer ${
                    surfaceTone === 'dark'
                      ? 'border-white/15 text-zinc-300 hover:bg-zinc-800'
                      : 'border-zinc-200 text-zinc-500 hover:bg-zinc-50'
                  }`}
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
                onClick={() => setPreviewMode('pill')}
                title="Ringkaskan"
                aria-label="Ringkaskan panel"
                className={`p-1 rounded border cursor-pointer ${
                  surfaceTone === 'dark'
                    ? 'border-white/15 text-zinc-300 hover:bg-zinc-800'
                    : 'border-zinc-200 text-zinc-500 hover:bg-zinc-50'
                }`}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Konteks Awal (Default Terbuka) */}
          {contextText.trim() !== '' && (
            <div
              className={`border-b border-l-[3px] px-3.5 py-2 ${
                surfaceTone === 'dark'
                  ? 'bg-[#171a21]/90 border-white/10 border-l-[#3B82F6]'
                  : 'bg-[#F8FAFC] border-[#E6EAF0] border-l-[#0068FF]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    surfaceTone === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                  }`}
                >
                  Konteks Awal
                </span>
                <button
                  type="button"
                  onClick={() => setCtxOpen((v) => !v)}
                  className={`inline-flex items-center gap-0.5 text-[11px] cursor-pointer ${
                    surfaceTone === 'dark'
                      ? 'text-zinc-400 hover:text-zinc-200'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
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
                <div
                  className={`mt-1 text-xs leading-relaxed ${
                    surfaceTone === 'dark' ? 'text-zinc-300' : 'text-zinc-600'
                  }`}
                >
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
            <div className="text-sm font-medium leading-snug">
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
                <span className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#0068FF] text-white">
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

              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border ${
                  surfaceTone === 'dark'
                    ? 'bg-zinc-800 text-zinc-200 border-white/15'
                    : 'bg-white text-zinc-700 border-zinc-200'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                Tandai
              </span>

              <button
                type="button"
                className={`ml-auto text-xs cursor-default ${
                  surfaceTone === 'dark' ? 'text-zinc-400' : 'text-zinc-500 hover:text-zinc-800'
                }`}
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
