import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight, Play, Share2 } from 'lucide-react';
import type { StudyStatus } from '@utest/shared';
import { StudyStatusBadge } from '../StatusBadge.js';
import { Button } from '../ui/index.js';

export interface BuilderStepDef {
  num: 1 | 2 | 3 | 4;
  label: string;
  done: boolean;
}

interface BuilderHeaderProps {
  title: string;
  badgeLabel?: string;
  status: StudyStatus;
  anyDirty: boolean;
  step: 1 | 2 | 3 | 4;
  steps: BuilderStepDef[];
  stepperAriaLabel?: string;
  statusPending?: boolean;
  onSelectStep: (step: 1 | 2 | 3 | 4) => void;
  onPreview: () => void;
  onOpenShare: () => void;
  onPause: () => void;
  onOpenPreFlight: () => void;
}

export function BuilderHeader({
  title,
  badgeLabel,
  status,
  anyDirty,
  step,
  steps,
  stepperAriaLabel = 'Langkah pembuatan studi',
  statusPending = false,
  onSelectStep,
  onPreview,
  onOpenShare,
  onPause,
  onOpenPreFlight,
}: BuilderHeaderProps) {
  return (
    <div className="sticky top-0 z-30 bg-white border-b border-zinc-200">
      <div className="max-w-6xl mx-auto px-4 min-h-14 py-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            to="/studies"
            aria-label="Kembali ke daftar studi"
            className="p-1.5 rounded-md border border-zinc-200 text-zinc-600 hover:bg-zinc-50 shrink-0"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>
          <h1 className="text-sm font-semibold text-zinc-900 truncate max-w-[160px] sm:max-w-xs">
            {title}
          </h1>
          {badgeLabel && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
              {badgeLabel}
            </span>
          )}
          <StudyStatusBadge status={status} />
          {anyDirty ? (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 hidden md:inline shrink-0">
              Belum disimpan
            </span>
          ) : (
            <span className="text-xs text-zinc-500 hidden md:inline shrink-0">Tersimpan</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Button variant="preview" size="sm" onClick={onPreview}>
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Preview</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenShare}>
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Bagikan</span>
          </Button>
          {status === 'active' ? (
            <Button
              variant="secondary"
              size="sm"
              loading={statusPending}
              onClick={onPause}
            >
              Pause
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={onOpenPreFlight}>
              Publish
            </Button>
          )}
        </div>
      </div>

      <nav
        aria-label={stepperAriaLabel}
        className="max-w-6xl mx-auto px-4 border-t border-zinc-100 flex items-center gap-1.5 overflow-x-auto py-2"
      >
        {steps.map((item, idx, arr) => {
          const active = step === item.num;
          return (
            <Fragment key={item.num}>
              <button
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => onSelectStep(item.num)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100 border border-zinc-200'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[11px] font-semibold tabular-nums inline-flex items-center justify-center ${
                    item.done
                      ? 'bg-emerald-500 text-white'
                      : active
                        ? 'bg-white text-zinc-900'
                        : 'bg-zinc-200 text-zinc-700'
                  }`}
                >
                  {item.done ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : item.num}
                </span>
                {item.label}
              </button>
              {idx < arr.length - 1 && (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-300 shrink-0" aria-hidden="true" />
              )}
            </Fragment>
          );
        })}
      </nav>
    </div>
  );
}
