import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, ChevronRight, HelpCircle, Play, Share2 } from 'lucide-react';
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
  onOpenGuide?: () => void;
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
  onOpenGuide,
  onPreview,
  onOpenShare,
  onPause,
  onOpenPreFlight,
}: BuilderHeaderProps) {
  return (
    <div className="bg-ios-surface border-b border-ios-sep">
      <div className="max-w-6xl mx-auto px-4 min-h-14 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            to="/studies"
            aria-label="Kembali ke daftar studi"
            className="ios-touch-target p-1.5 rounded-md border border-ios-sep text-ios-secondary hover:text-ios-ink hover:bg-ios-fill-secondary shrink-0 transition-colors"
            title="Kembali"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>
          <h1 className="text-base font-semibold text-ios-ink tracking-tight truncate max-w-[min(42vw,280px)] sm:max-w-xs">
            {title}
          </h1>
          {badgeLabel && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-ios-fill-secondary text-ios-ink border border-ios-sep shrink-0">
              {badgeLabel}
            </span>
          )}
          <StudyStatusBadge status={status} />
          {anyDirty ? (
            <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 hidden md:inline shrink-0">
              Belum disimpan
            </span>
          ) : (
            <span className="text-xs text-ios-secondary hidden md:inline shrink-0">Tersimpan</span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenGuide && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onOpenGuide}
              aria-label="Buka panduan studi prototype"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Panduan</span>
            </Button>
          )}
          <Button variant="preview" size="sm" onClick={onPreview}>
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Preview</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenShare} aria-label="Bagikan studi">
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
        className="max-w-6xl mx-auto px-4 pb-3 pt-0.5 overflow-x-auto"
      >
        <div className="inline-flex items-center gap-1 rounded-lg border border-ios-sep bg-ios-fill p-0.5">
          {steps.map((item, idx, arr) => {
            const active = step === item.num;
            return (
              <Fragment key={item.num}>
                <button
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  onClick={() => onSelectStep(item.num)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer utest-pressable ${
                    active
                      ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                      : 'text-ios-secondary hover:text-ios-ink'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[11px] font-semibold tabular-nums inline-flex items-center justify-center ${
                      item.done
                        ? 'bg-emerald-600 dark:bg-emerald-500 text-white'
                        : active
                          ? 'bg-ios-primary text-ios-primary-fg'
                          : 'bg-ios-fill text-ios-secondary'
                    }`}
                  >
                    {item.done ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : item.num}
                  </span>
                  {item.label}
                </button>
                {idx < arr.length - 1 && (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-ios-secondary/60 shrink-0"
                    aria-hidden="true"
                  />
                )}
              </Fragment>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
