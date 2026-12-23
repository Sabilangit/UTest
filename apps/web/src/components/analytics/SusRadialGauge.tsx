import type { SusInterpretation } from '@utest/shared';

interface SusRadialGaugeProps {
  score: number | null;
  interpretation?: SusInterpretation | null;
  size?: 'sm' | 'md';
  compact?: boolean;
  /** Keep light-mode colors inside forced-white print paper even when app is in dark mode. */
  forceLight?: boolean;
}

/**
 * Clean 180-degree Bangor SUS semicircle gauge (0–100) with semantic threshold arcs:
 * 0–50 Not Acceptable (rose), 50–70 Marginal (amber), 70–100 Acceptable (emerald).
 */
export function SusRadialGauge({
  score,
  interpretation,
  size = 'md',
  compact = false,
  forceLight = false,
}: SusRadialGaugeProps) {
  const clamped = score !== null ? Math.max(0, Math.min(100, score)) : null;
  const cx = 100;
  const cy = 96;
  const r = 74;
  const halfCircumference = Math.PI * r; // ~232.48

  // Arc helper from startPct to endPct along the top semicircle (left 180° -> right 0°)
  const polarPoint = (pct: number) => {
    const angle = Math.PI * (1 - pct / 100);
    return {
      x: cx + r * Math.cos(angle),
      y: cy - r * Math.sin(angle),
    };
  };

  const arcPath = (startPct: number, endPct: number) => {
    const s = polarPoint(startPct);
    const e = polarPoint(endPct);
    return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
  };

  const fullArc = arcPath(0, 100);
  const progressOffset =
    clamped !== null ? halfCircumference * (1 - clamped / 100) : halfCircumference;
  const markerPt = clamped !== null ? polarPoint(clamped) : null;

  const tone =
    clamped === null
      ? {
          stroke: '#94a3b8',
          pill: 'bg-mz-tile text-mz-muted border-mz-border',
        }
      : clamped > 70
        ? {
            stroke: '#059669',
            pill: forceLight
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
          }
        : clamped >= 50
          ? {
              stroke: '#d97706',
              pill: forceLight
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
            }
          : {
              stroke: '#e11d48',
              pill: forceLight
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
            };

  const widthCls = size === 'sm' ? 'w-44' : 'w-56';
  const tick50 = polarPoint(50);
  const tick70 = polarPoint(70);

  return (
    <div
      role="img"
      aria-label={
        clamped !== null
          ? `Skor SUS ${clamped.toFixed(1)} dari 100${interpretation ? `, Grade ${interpretation.grade}, ${interpretation.adjective}` : ''}`
          : 'Belum ada data skor SUS'
      }
      className="flex flex-col items-center"
    >
      <div className={`relative ${widthCls}`}>
        <svg viewBox="0 0 200 112" className="w-full h-auto overflow-visible">
          {/* Background zone tracks */}
          <path
            d={arcPath(0, 49.2)}
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            className={forceLight ? 'text-rose-200/80' : 'text-rose-200/75 dark:text-rose-500/20'}
          />
          <path
            d={arcPath(50.8, 69.2)}
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="butt"
            className={forceLight ? 'text-amber-200/85' : 'text-amber-200/85 dark:text-amber-500/20'}
          />
          <path
            d={arcPath(70.8, 100)}
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            className={forceLight ? 'text-emerald-200/85' : 'text-emerald-200/80 dark:text-emerald-500/20'}
          />

          {/* Active score arc */}
          {clamped !== null && (
            <path
              d={fullArc}
              fill="none"
              stroke={tone.stroke}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={halfCircumference}
              strokeDashoffset={progressOffset}
              className="mz-gauge-arc"
            />
          )}

          {/* Subtle benchmark divider dots at 50 and 70 */}
          <circle
            cx={tick50.x}
            cy={tick50.y}
            r="2"
            className="fill-mz-surface stroke-mz-muted/50"
            strokeWidth="1"
          />
          <circle
            cx={tick70.x}
            cy={tick70.y}
            r="2.2"
            className="fill-mz-surface stroke-mz-ink/60"
            strokeWidth="1"
          />

          {/* Endpoint indicator halo */}
          {markerPt && (
            <circle
              cx={markerPt.x}
              cy={markerPt.y}
              r="5.5"
              fill={tone.stroke}
              className="stroke-mz-surface"
              strokeWidth="2.5"
            />
          )}

          {/* Scale ticks */}
          <text
            x="22"
            y="109"
            textAnchor="middle"
            className="fill-mz-muted text-[9px] font-medium tabular-nums"
          >
            0
          </text>
          <text
            x="100"
            y="14"
            textAnchor="middle"
            className="fill-mz-muted text-[8.5px] font-medium tabular-nums"
          >
            50
          </text>
          <text
            x="178"
            y="109"
            textAnchor="middle"
            className="fill-mz-muted text-[9px] font-medium tabular-nums"
          >
            100
          </text>
        </svg>

        {/* Centered numeric readout */}
        <div className="absolute inset-x-0 bottom-2 flex flex-col items-center pointer-events-none">
          <span
            className={`font-bold text-mz-ink tabular-nums tracking-[-0.03em] leading-none ${
              size === 'sm' ? 'text-2xl' : 'text-3xl'
            }`}
          >
            {clamped !== null ? clamped.toFixed(1) : '—'}
          </span>
          <span className="text-[10px] font-medium text-mz-muted mt-1">
            {clamped !== null ? 'Skor SUS / 100' : 'Belum ada data'}
          </span>
        </div>
      </div>

      {!compact && clamped !== null && interpretation && (
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
          <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${tone.pill}`}>
            Grade {interpretation.grade} · {interpretation.adjective}
          </span>
          <span className="text-[11px] text-mz-muted tabular-nums">
            {interpretation.acceptability} (&gt; 70)
          </span>
        </div>
      )}
    </div>
  );
}
