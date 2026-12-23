import { Fragment, useState } from 'react';
import { AlertTriangle, Maximize2, Minus, Plus } from 'lucide-react';
import { MazeBlockIcon, type MazeBlockIconKind } from './MazeBlockIcon.js';

export interface FlowMapNode {
  id: string;
  orderLabel: string;
  title: string;
  subtitle?: string;
  icon: MazeBlockIconKind;
  active?: boolean;
  errorCount?: number;
  onSelect: () => void;
}

export function StudyFlowMap({
  nodes,
  emptyHint,
}: {
  nodes: FlowMapNode[];
  emptyHint?: string;
}) {
  const [zoom, setZoom] = useState(1);

  return (
    <div className="relative h-full min-h-[420px] w-full mz-dot-grid overflow-auto flex flex-col items-center justify-start py-10 px-6">
      <div
        className="flex flex-col items-center transition-transform duration-150 origin-top"
        style={{ transform: `scale(${zoom})` }}
      >
        {/* START */}
        <span className="text-[11px] font-semibold tracking-widest uppercase text-mz-muted select-none">
          START
        </span>

        {/* Connector arrow from START */}
        <div className="flex flex-col items-center my-1" aria-hidden="true">
          <span className="w-px h-6 bg-mz-border-strong" />
          <span className="w-0 h-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-mz-border-strong" />
        </div>

        {/* Nodes */}
        {nodes.map((node, idx) => {
          const hasError = (node.errorCount ?? 0) > 0;
          const borderCls = hasError
            ? 'border-[1.5px] border-rose-500 bg-mz-surface'
            : node.active
              ? 'border-[1.5px] border-mz-accent bg-mz-surface shadow-[0_4px_16px_rgba(0,104,255,0.1)]'
              : 'border border-mz-border bg-mz-surface hover:border-mz-border-strong shadow-[0_2px_8px_rgba(15,23,42,0.04)]';

          return (
            <Fragment key={node.id}>
              <button
                type="button"
                onClick={node.onSelect}
                className={`relative w-[240px] sm:w-[270px] rounded-xl px-3.5 py-3 flex items-center gap-3 text-left transition-[border-color,box-shadow,transform] duration-150 cursor-pointer utest-pressable ${borderCls}`}
              >
                <MazeBlockIcon kind={node.icon} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-mz-ink truncate">
                    {node.orderLabel}. {node.title}
                  </div>
                  {node.subtitle && (
                    <div className="text-[11px] text-mz-muted truncate mt-0.5">
                      {node.subtitle}
                    </div>
                  )}
                </div>
                {hasError && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0 tabular-nums"
                    title={`${node.errorCount} masalah konfigurasi`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    {node.errorCount}
                  </span>
                )}
              </button>

              {/* Blue connector dot + arrow between blocks (Maze Flow Map signature) */}
              <div className="flex flex-col items-center" aria-hidden="true">
                <span className="w-2.5 h-2.5 -mt-1 rounded-full border-2 border-mz-accent bg-mz-surface z-10" />
                <span className="w-px h-6 bg-mz-accent/70" />
                <span className="w-0 h-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-mz-accent/80" />
              </div>

              {idx === 0 && emptyHint && nodes.length <= 2 && (
                <div className="mb-2 px-3 py-1.5 rounded-lg border border-dashed border-mz-border-strong bg-mz-surface/80 text-[11px] text-mz-muted">
                  {emptyHint}
                </div>
              )}
            </Fragment>
          );
        })}

        {/* END */}
        <span className="mt-1 text-[11px] font-semibold tracking-widest uppercase text-mz-muted select-none">
          END
        </span>
      </div>

      {/* Bottom-left mini zoom controls like Maze React Flow */}
      <div className="fixed lg:absolute bottom-4 left-4 flex flex-col gap-1 bg-mz-surface border border-mz-border rounded-lg p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.3, Math.round((z + 0.1) * 10) / 10))}
          aria-label="Perbesar flow map"
          title="Perbesar"
          className="w-7 h-7 rounded-md flex items-center justify-center text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.1) * 10) / 10))}
          aria-label="Perkecil flow map"
          title="Perkecil"
          className="w-7 h-7 rounded-md flex items-center justify-center text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          aria-label="Reset zoom"
          title="Reset zoom (100%)"
          className="w-7 h-7 rounded-md flex items-center justify-center text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
