import { useState } from 'react';
import type { FigmaImportDiagnostic } from '@utest/shared';
import { AlertTriangle, ChevronDown, ChevronRight, Info, Loader2, XCircle } from 'lucide-react';

interface FigmaDiagnosticsBoxProps {
  diagnostics: FigmaImportDiagnostic[];
  title?: string;
  onClear?: () => void;
  clearing?: boolean;
}

export function FigmaDiagnosticsBox({
  diagnostics,
  title = 'Ringkasan Diagnostik Impor',
  onClear,
  clearing = false,
}: FigmaDiagnosticsBoxProps) {
  const [expanded, setExpanded] = useState(
    diagnostics.some((d) => d.severity === 'error' || d.severity === 'warning'),
  );

  if (!diagnostics || diagnostics.length === 0) return null;

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const infoCount = diagnostics.filter((d) => d.severity === 'info').length;

  const borderTone =
    errorCount > 0
      ? 'border-rose-200 dark:border-rose-800/60 bg-rose-50/60 dark:bg-rose-950/30'
      : warnCount > 0
        ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30'
        : 'border-ios-sep bg-ios-fill-secondary';

  return (
    <div className={`rounded-xl border ${borderTone} text-xs overflow-hidden`}>
      <div className="w-full px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer rounded-md hover:bg-black/[0.02] dark:hover:bg-white/[0.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ios-ink"
        >
          <div className="flex items-center gap-2 min-w-0">
            {expanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-ios-secondary shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-ios-secondary shrink-0" />
            )}
            <span className="font-semibold text-ios-ink truncate">{title}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px]">
            {errorCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-medium">
                {errorCount} gagal
              </span>
            )}
            {warnCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-medium">
                {warnCount} peringatan
              </span>
            )}
            {infoCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-ios-surface border border-ios-sep text-ios-secondary font-medium">
                {infoCount} info
              </span>
            )}
          </div>
        </button>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            disabled={clearing}
            aria-label="Bersihkan semua diagnostik impor"
            title="Bersihkan semua notifikasi impor"
            className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-ios-sep bg-ios-surface text-[11px] font-medium text-ios-secondary hover:text-ios-ink hover:border-ios-sep-strong transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ios-ink"
          >
            {clearing && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
            Bersihkan
          </button>
        )}
      </div>

      {expanded && (
        <ul className="divide-y divide-ios-sep border-t border-ios-sep bg-ios-surface/80 max-h-60 overflow-y-auto">
          {diagnostics.map((item) => {
            const Icon =
              item.severity === 'error'
                ? XCircle
                : item.severity === 'warning'
                  ? AlertTriangle
                  : Info;
            const iconCls =
              item.severity === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : item.severity === 'warning'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-ios-secondary';

            return (
              <li key={item.code} className="px-3 py-2 space-y-1">
                <div className="flex items-start gap-2">
                  <Icon className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${iconCls}`} aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-ios-ink leading-snug">{item.message}</span>
                      <span className="text-[11px] font-medium text-ios-secondary tabular-nums shrink-0">
                        {item.count}×
                      </span>
                    </div>
                    {item.frames && item.frames.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.frames.slice(0, 12).map((label) => (
                          <span
                            key={label}
                            className="px-1.5 py-0.5 rounded bg-ios-fill-secondary border border-ios-sep font-mono text-[10px] text-ios-secondary max-w-full truncate"
                          >
                            {label}
                          </span>
                        ))}
                        {item.frames.length > 12 && (
                          <span className="text-[10px] text-ios-secondary self-center tabular-nums">
                            +{item.frames.length - 12} lainnya
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
