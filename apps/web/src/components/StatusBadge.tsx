import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LogOut,
  Monitor,
  Smartphone,
  Tablet,
} from 'lucide-react';
import type { StudyStatus } from '@utest/shared';

const STUDY_STATUS_MAP: Record<
  StudyStatus,
  { label: string; dotCls: string; pillCls: string }
> = {
  draft: {
    label: 'Draft',
    dotCls: 'bg-zinc-400',
    pillCls: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  },
  active: {
    label: 'Aktif',
    dotCls: 'bg-emerald-600',
    pillCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  paused: {
    label: 'Dijeda',
    dotCls: 'bg-amber-500',
    pillCls: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  closed: {
    label: 'Ditutup',
    dotCls: 'bg-rose-600',
    pillCls: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

export function StudyStatusBadge({ status }: { status: StudyStatus }) {
  const cfg = STUDY_STATUS_MAP[status] ?? STUDY_STATUS_MAP.draft;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${cfg.pillCls}`}
    >
      <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${cfg.dotCls}`} />
      <span>{cfg.label}</span>
    </span>
  );
}

export function SessionStatusBadge({ status }: { status: string }) {
  const cfg =
    status === 'completed'
      ? {
          label: 'Selesai',
          dotCls: 'bg-emerald-600',
          pillCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        }
      : status === 'in_progress'
        ? {
            label: 'Berlangsung',
            dotCls: 'bg-amber-500',
            pillCls: 'bg-amber-50 text-amber-700 border-amber-200',
          }
        : {
            label: 'Keluar',
            dotCls: 'bg-rose-600',
            pillCls: 'bg-rose-50 text-rose-700 border-rose-200',
          };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border whitespace-nowrap ${cfg.pillCls}`}
    >
      <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${cfg.dotCls}`} />
      <span>{cfg.label}</span>
    </span>
  );
}

export function formatMissionStatusText(status: string): string {
  switch (status) {
    case 'success':
      return 'Sukses';
    case 'give_up':
      return 'Menyerah';
    case 'drop_off':
      return 'Drop-off';
    case 'in_progress':
      return 'Berjalan';
    default:
      return status;
  }
}

export function MissionStatusBadge({ status }: { status: string }) {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Sukses</span>
      </span>
    );
  }
  if (status === 'give_up') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-amber-50 text-amber-700 border-amber-200 whitespace-nowrap">
        <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Menyerah</span>
      </span>
    );
  }
  if (status === 'drop_off') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-rose-50 text-rose-700 border-rose-200 whitespace-nowrap">
        <LogOut className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Drop-off</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium bg-zinc-100 text-zinc-700 border-zinc-200 whitespace-nowrap">
      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>Berjalan</span>
    </span>
  );
}

const HINT_SOURCE_MAP: Record<string, { label: string; cls: string }> = {
  manual: {
    label: 'Hint Manual',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  auto_strict_guard: {
    label: 'Auto: Salah Klik',
    cls: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  auto_friction: {
    label: 'Auto: Friksi',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  auto_off_path: {
    label: 'Auto: Nyasar',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

export function HintSourceBadge({ source }: { source: string }) {
  if (!source || source === 'none') {
    return <span className="text-zinc-400">—</span>;
  }
  const cfg = HINT_SOURCE_MAP[source];
  if (!cfg) {
    return <span className="text-zinc-600">{source}</span>;
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

export function ViewportBadge({ bucket }: { bucket: string }) {
  const normalized = bucket.toLowerCase();
  const Icon =
    normalized === 'mobile' ? Smartphone : normalized === 'tablet' ? Tablet : Monitor;
  const label =
    normalized === 'mobile' ? 'Mobile' : normalized === 'tablet' ? 'Tablet' : 'Desktop';

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-700 whitespace-nowrap">
      <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function SeqScoreBadge({ score }: { score: number | null }) {
  if (score === null) {
    return <span className="text-zinc-400 tabular-nums">—</span>;
  }
  const cls =
    score >= 6
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : score >= 4
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-rose-50 text-rose-700 border-rose-200';
  return (
    <span
      className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded border text-[11px] font-semibold tabular-nums ${cls}`}
    >
      {score}
    </span>
  );
}
