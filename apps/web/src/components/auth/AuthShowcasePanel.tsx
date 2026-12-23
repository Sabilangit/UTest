import { ArrowRight, CheckCircle2, FileText, Flame, GitBranch, Play } from 'lucide-react';
import { SusRadialGauge } from '../analytics/SusRadialGauge.js';

/**
 * Right-pane live product UI showcase for Login / Register (desktop only).
 * Shows real UTest Studio primitives (SUS Gauge + Path Journey + Mission Bar)
 * rather than generic stock illustrations.
 */
export function AuthShowcasePanel() {
  return (
    <aside
      aria-hidden="true"
      className="hidden lg:flex flex-col justify-between bg-mz-canvas mz-dot-grid border-l border-mz-border p-10 xl:p-14 relative overflow-hidden select-none"
    >
      <div className="max-w-lg space-y-2">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-mz-surface border border-mz-border text-[11px] font-semibold text-mz-accent shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          UTest Research Studio
        </span>
        <h2 className="text-2xl font-bold text-mz-ink tracking-[-0.025em] leading-snug">
          Uji web &amp; prototype Figma, dapatkan laporan usability siap presentasi.
        </h2>
      </div>

      {/* Live miniature product UI composition */}
      <div className="my-8 max-w-lg space-y-3.5 mz-tab-enter">
        {/* Card 1: SUS Gauge + Task Completion */}
        <div className="bg-mz-surface border border-mz-border rounded-2xl p-5 shadow-[0_14px_36px_rgba(15,23,42,0.06)] grid grid-cols-12 gap-4 items-center">
          <div className="col-span-6 flex justify-center">
            <SusRadialGauge score={82.5} size="sm" compact />
          </div>
          <div className="col-span-6 space-y-2.5 border-l border-mz-border pl-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-mz-muted">Completion</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                92%
              </span>
            </div>
            <div className="h-2 rounded-full bg-mz-tile overflow-hidden flex">
              <span className="w-[74%] bg-emerald-600 dark:bg-emerald-400" />
              <span className="w-[18%] bg-amber-400" />
              <span className="w-[8%] bg-rose-500" />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-lg bg-mz-tile border border-mz-border/70 px-2.5 py-1.5">
                <div className="text-[10px] text-mz-muted">Avg. Durasi</div>
                <div className="text-sm font-bold text-mz-ink tabular-nums">18.4 dtk</div>
              </div>
              <div className="rounded-lg bg-mz-tile border border-mz-border/70 px-2.5 py-1.5">
                <div className="text-[10px] text-mz-muted">Grade SUS</div>
                <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  A · Excellent
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Visual Path Analysis Flow */}
        <div className="bg-mz-surface border border-mz-border rounded-2xl p-4 shadow-[0_10px_28px_rgba(15,23,42,0.05)] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-mz-ink">
              <GitBranch className="w-3.5 h-3.5 text-mz-accent" />
              Alur Jalur Responden · Task 1
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 tabular-nums">
              78% Sukses Langsung
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-mz-ink">
            <span className="px-2.5 py-1.5 rounded-lg bg-mz-tile border border-mz-border truncate">
              Beranda
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-mz-muted shrink-0" />
            <span className="px-2.5 py-1.5 rounded-lg bg-mz-tile border border-mz-border truncate">
              Katalog Produk
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-mz-muted shrink-0" />
            <span className="px-2.5 py-1.5 rounded-lg bg-mz-accent-soft border border-mz-accent-border text-mz-accent font-semibold truncate inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              Checkout
            </span>
          </div>
        </div>
      </div>

      {/* Concise capability strip */}
      <div className="grid grid-cols-3 gap-3 max-w-lg text-[11.5px] text-mz-muted">
        <div className="flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5 text-mz-accent shrink-0" />
          <span>Heatmap Klik</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Play className="w-3.5 h-3.5 text-mz-accent shrink-0" />
          <span>Session Replay</span>
        </div>
        <div className="flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-mz-accent shrink-0" />
          <span>Export PDF &amp; Slide</span>
        </div>
      </div>
    </aside>
  );
}
