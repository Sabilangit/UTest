import { useId } from 'react';
import { SUS_ADJECTIVE_RANGES, SUS_GRADE_RANGES } from '@utest/shared';

interface SusRatingRulerProps {
  score: number | null;
  variant?: 'semantic' | 'monochrome';
  decimalComma?: boolean;
}

const VIEW_W = 760;
const SCALE_X = 122;
const SCALE_W = 612;

function xOf(val: number): number {
  const clamped = Math.max(0, Math.min(100, val));
  return SCALE_X + (clamped / 100) * SCALE_W;
}

function fmtScore(val: number, comma: boolean): string {
  const fixed = val.toFixed(1);
  return comma ? fixed.replace('.', ',') : fixed;
}

const GRADE_ORDER = [...SUS_GRADE_RANGES].reverse(); // F -> D -> C -> B -> A

export function SusRatingRuler({
  score,
  variant = 'semantic',
  decimalComma = false,
}: SusRatingRulerProps) {
  const uid = useId().replace(/:/g, '');
  const lightPatternId = `utest-sus-hatch-light-${uid}`;
  const darkPatternId = `utest-sus-hatch-dark-${uid}`;
  const isMono = variant === 'monochrome';
  const clampedScore = score !== null ? Math.max(0, Math.min(100, score)) : null;
  const markerX = clampedScore !== null ? xOf(clampedScore) : null;
  const pinLabel = clampedScore !== null ? fmtScore(score!, decimalComma) : '';
  const pinBoxX =
    markerX !== null ? Math.max(SCALE_X, Math.min(SCALE_X + SCALE_W - 38, markerX - 19)) : 0;

  return (
    <figure className="w-full" aria-label={clampedScore !== null ? `Skala rating SUS: ${pinLabel} dari 100` : 'Skala rating SUS 0 hingga 100'}>
      <svg
        viewBox={`0 0 ${VIEW_W} 174`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label={
          clampedScore !== null
            ? `Skala rating SUS Bangor menunjukkan skor ${pinLabel} dari 100`
            : 'Skala rating SUS Bangor dari 0 hingga 100'
        }
      >
        <defs>
          <pattern
            id={lightPatternId}
            width="4"
            height="4"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="4" stroke="#71717a" strokeWidth="1.2" />
          </pattern>
          <pattern
            id={darkPatternId}
            width="4"
            height="4"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <line x1="0" y1="0" x2="0" y2="4" stroke="#a1a1aa" strokeWidth="1.1" />
          </pattern>
        </defs>

        {/* Row labels */}
        <g
          fontSize="8.5"
          fontWeight="600"
          className={isMono ? 'fill-zinc-900' : 'fill-ios-secondary'}
          fontFamily={isMono ? 'Georgia, "Times New Roman", serif' : 'inherit'}
        >
          <text x="4" y="34">ACCEPTABILITY</text>
          <text x="4" y="45">RANGES</text>
          <text x="4" y="69">GRADE</text>
          <text x="4" y="80">SCALE</text>
          <text x="4" y="102">ADJECTIVE</text>
          <text x="4" y="113">RATINGS</text>
        </g>

        {/* Tier 1: Acceptability Ranges (< 50 Not Acceptable, 50-70 Marginal, > 70 Acceptable) */}
        <g fontSize="8" fontWeight="700" textAnchor="middle">
          <text x={(xOf(0) + xOf(50)) / 2} y="25" className={isMono ? 'fill-zinc-900' : 'fill-rose-700 dark:fill-rose-300'}>
            NOT ACCEPTABLE
          </text>
          <text x={(xOf(50) + xOf(70)) / 2} y="25" className={isMono ? 'fill-zinc-900' : 'fill-amber-800 dark:fill-amber-300'}>
            MARGINAL
          </text>
          <text x={(xOf(70) + xOf(100)) / 2} y="25" className={isMono ? 'fill-zinc-900' : 'fill-emerald-700 dark:fill-emerald-300'}>
            ACCEPTABLE
          </text>
        </g>

        {/* Tier 1 Bars */}
        <rect
          x={xOf(0)}
          y="30"
          width={xOf(50) - xOf(0)}
          height="15"
          fill={isMono ? `url(#${lightPatternId})` : undefined}
          className={isMono ? 'stroke-zinc-800' : 'fill-rose-100 stroke-rose-300 dark:fill-rose-500/25 dark:stroke-rose-500/40'}
          strokeWidth="0.8"
        />
        <rect
          x={xOf(50)}
          y="30"
          width={xOf(60) - xOf(50)}
          height="15"
          fill={isMono ? '#18181b' : undefined}
          className={isMono ? 'stroke-zinc-900' : 'fill-amber-200 stroke-amber-400 dark:fill-amber-500/35 dark:stroke-amber-500/50'}
          strokeWidth="0.8"
        />
        <rect
          x={xOf(60)}
          y="30"
          width={xOf(70) - xOf(60)}
          height="15"
          fill={isMono ? '#71717a' : undefined}
          className={isMono ? 'stroke-zinc-800' : 'fill-amber-100 stroke-amber-300 dark:fill-amber-500/20 dark:stroke-amber-500/40'}
          strokeWidth="0.8"
        />
        <rect
          x={xOf(70)}
          y="30"
          width={xOf(100) - xOf(70)}
          height="15"
          fill={isMono ? `url(#${darkPatternId})` : undefined}
          className={isMono ? 'stroke-zinc-800' : 'fill-emerald-100 stroke-emerald-300 dark:fill-emerald-500/25 dark:stroke-emerald-500/40'}
          strokeWidth="0.8"
        />
        <g fontSize="7" fontWeight="700" textAnchor="middle">
          <text x={(xOf(50) + xOf(60)) / 2} y="40.5" className={isMono ? 'fill-white' : 'fill-amber-950 dark:fill-amber-100'}>
            LOW
          </text>
          <text x={(xOf(60) + xOf(70)) / 2} y="40.5" className={isMono ? 'fill-white' : 'fill-amber-900 dark:fill-amber-200'}>
            HIGH
          </text>
        </g>

        {/* Tier 2: Grade Scale (F, D, C, B, A matching sus.ts) */}
        <g>
          {GRADE_ORDER.map((g, idx) => {
            const x1 = xOf(g.min);
            const x2 = xOf(g.max);
            const monoFill = ['#e4e4e7', '#d4d4d8', '#c4c4cc', '#b4b4be', '#a1a1aa'][idx];
            return (
              <g key={g.grade}>
                <rect
                  x={x1}
                  y="60"
                  width={x2 - x1}
                  height="16"
                  fill={isMono ? monoFill : undefined}
                  className={
                    isMono
                      ? 'stroke-zinc-800'
                      : 'fill-ios-fill-secondary stroke-ios-sep-strong'
                  }
                  strokeWidth="0.8"
                />
                <text
                  x={(x1 + x2) / 2}
                  y="71.5"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  className={isMono ? 'fill-zinc-900' : 'fill-ios-ink'}
                >
                  {g.grade}
                </text>
              </g>
            );
          })}
        </g>

        {/* Tier 3: Adjective Ratings (matching sus.ts) */}
        <g fontSize="7" fontWeight="600" textAnchor="middle">
          {SUS_ADJECTIVE_RANGES.map((adj) => {
            const xMid = (xOf(adj.min) + xOf(adj.max)) / 2;
            const isMulti = adj.lines.length > 1;
            return (
              <g key={adj.label}>
                <line
                  x1={xOf(adj.min)}
                  y1="115"
                  x2={xOf(adj.min)}
                  y2="128"
                  strokeDasharray="2 2"
                  className={isMono ? 'stroke-zinc-500' : 'stroke-ios-sep-strong'}
                  strokeWidth="0.8"
                />
                <line
                  x1={xOf(adj.max)}
                  y1="115"
                  x2={xOf(adj.max)}
                  y2="128"
                  strokeDasharray="2 2"
                  className={isMono ? 'stroke-zinc-500' : 'stroke-ios-sep-strong'}
                  strokeWidth="0.8"
                />
                {isMulti ? (
                  <>
                    <text x={xMid} y="100" className={isMono ? 'fill-zinc-900' : 'fill-ios-ink'}>
                      {adj.lines[0]}
                    </text>
                    <text x={xMid} y="109" className={isMono ? 'fill-zinc-900' : 'fill-ios-ink'}>
                      {adj.lines[1]}
                    </text>
                  </>
                ) : (
                  <text x={xMid} y="106" className={isMono ? 'fill-zinc-900' : 'fill-ios-ink'}>
                    {adj.lines[0]}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Bottom Axis 0 - 100 */}
        <rect
          x={xOf(0)}
          y="128"
          width={SCALE_W}
          height="18"
          fill={isMono ? '#ffffff' : undefined}
          className={isMono ? 'stroke-zinc-900' : 'fill-ios-surface stroke-ios-ink/60'}
          strokeWidth="1"
        />
        {Array.from({ length: 21 }, (_, i) => {
          const val = i * 5;
          const x = xOf(val);
          const isMajor = val % 10 === 0;
          return (
            <g key={val}>
              <line
                x1={x}
                y1="128"
                x2={x}
                y2={isMajor ? '139' : '134'}
                className={isMono ? 'stroke-zinc-900' : 'stroke-ios-ink/70'}
                strokeWidth={isMajor ? '1' : '0.8'}
              />
              {isMajor && (
                <text
                  x={x}
                  y="159"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="500"
                  className={isMono ? 'fill-zinc-900' : 'fill-ios-secondary'}
                >
                  {val}
                </text>
              )}
            </g>
          );
        })}

        {/* Active Score Marker */}
        {markerX !== null && (
          <g>
            <line
              x1={markerX}
              y1="16"
              x2={markerX}
              y2="146"
              className={isMono ? 'stroke-zinc-950' : 'stroke-ios-primary'}
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
            <rect
              x={pinBoxX}
              y="1"
              width="38"
              height="15"
              rx="3"
              className={isMono ? 'fill-zinc-950' : 'fill-ios-primary'}
            />
            <text
              x={pinBoxX + 19}
              y="11.5"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              className={isMono ? 'fill-white' : 'fill-ios-primary-fg'}
            >
              {pinLabel}
            </text>
            <circle
              cx={markerX}
              cy="137"
              r="4.2"
              className={isMono ? 'fill-zinc-950 stroke-white' : 'fill-ios-primary stroke-ios-surface'}
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* Bottom Axis Caption */}
        <text
          x={SCALE_X + SCALE_W / 2}
          y="172"
          textAnchor="middle"
          fontSize="10"
          fontWeight="600"
          className={isMono ? 'fill-zinc-900' : 'fill-ios-ink'}
          fontFamily={isMono ? 'Georgia, "Times New Roman", serif' : 'inherit'}
        >
          SUS Score
        </text>
      </svg>
    </figure>
  );
}
