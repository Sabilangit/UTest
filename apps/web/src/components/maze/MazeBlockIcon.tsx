import {
  AlertTriangle,
  ClipboardCheck,
  Figma,
  Flame,
  Globe,
  Info,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react';

export type MazeBlockIconKind =
  | 'welcome'
  | 'thank_you'
  | 'web_task'
  | 'prototype_task'
  | 'survey'
  | 'overview'
  | 'issues'
  | 'heatmap'
  | 'replay'
  | 'settings';

const ICON_CONFIG: Record<
  MazeBlockIconKind,
  { Icon: typeof Globe; bgClass: string }
> = {
  welcome: {
    Icon: Sparkles,
    bgClass: 'bg-[#111827] dark:bg-zinc-800 text-white',
  },
  thank_you: {
    Icon: Trophy,
    bgClass: 'bg-[#111827] dark:bg-zinc-800 text-white',
  },
  web_task: {
    Icon: Globe,
    bgClass: 'bg-[#0068FF] text-white',
  },
  prototype_task: {
    Icon: Figma,
    bgClass: 'bg-[#0068FF] text-white',
  },
  survey: {
    Icon: ClipboardCheck,
    bgClass: 'bg-[#0D9488] text-white',
  },
  overview: {
    Icon: Info,
    bgClass: 'bg-[#111827] dark:bg-zinc-800 text-white',
  },
  issues: {
    Icon: AlertTriangle,
    bgClass: 'bg-[#E11D48] text-white',
  },
  heatmap: {
    Icon: Flame,
    bgClass: 'bg-[#8B5CF6] text-white',
  },
  replay: {
    Icon: Play,
    bgClass: 'bg-[#4F46E5] text-white',
  },
  settings: {
    Icon: SlidersHorizontal,
    bgClass: 'bg-[#475569] text-white',
  },
};

const SIZE_MAP = {
  sm: { box: 'w-7 h-7 rounded-lg', icon: 'w-3.5 h-3.5' },
  md: { box: 'w-8 h-8 rounded-lg', icon: 'w-4 h-4' },
  lg: { box: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5' },
} as const;

export function MazeBlockIcon({
  kind,
  size = 'md',
  className = '',
}: {
  kind: MazeBlockIconKind;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const { Icon, bgClass } = ICON_CONFIG[kind];
  const dims = SIZE_MAP[size];

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 ${dims.box} ${bgClass} ${className}`}
    >
      <Icon className={dims.icon} strokeWidth={2} />
    </span>
  );
}
