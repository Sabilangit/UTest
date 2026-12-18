import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Copy,
  Film,
  Flame,
  FolderKanban,
  Layers,
  Moon,
  Pencil,
  Plus,
  Printer,
  Search,
  Sun,
  Table2,
} from 'lucide-react';
import { apiFetch, type StudyListItem } from '../api/client.js';
import { useTheme } from './ThemeProvider.js';
import { useToast } from './ToastProvider.js';

interface CommandAction {
  id: string;
  group: 'Konteks Studi' | 'Aksi Cepat' | 'Daftar Studi';
  label: string;
  hint?: string;
  icon: typeof Search;
  keywords?: string;
  onSelect: () => void | Promise<void>;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { theme, toggleTheme } = useTheme();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const studiesQuery = useQuery({
    queryKey: ['studies'],
    queryFn: () => apiFetch<{ studies: StudyListItem[] }>('/api/studies'),
    enabled: open,
    staleTime: 30_000,
  });

  const studies = studiesQuery.data?.studies ?? [];
  const studyMatch = location.pathname.match(/^\/studies\/([^/]+)/);
  const activeStudyId = studyMatch ? studyMatch[1] : null;
  const activeStudy = activeStudyId ? studies.find((s) => s.id === activeStudyId) : null;

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setActiveIdx(0);
    inputRef.current?.focus();
    return () => {
      prevFocusRef.current?.focus?.();
    };
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const items: CommandAction[] = [];

    if (activeStudyId) {
      const prefix = activeStudy ? activeStudy.title : 'Studi Ini';
      items.push(
        {
          id: 'ctx-edit',
          group: 'Konteks Studi',
          label: `Edit ${prefix}`,
          hint: 'Builder',
          icon: Pencil,
          keywords: 'edit builder task setup',
          onSelect: () => navigate(`/studies/${activeStudyId}/edit`),
        },
        {
          id: 'ctx-overview',
          group: 'Konteks Studi',
          label: 'Analitik: Overview',
          hint: 'KPI & Funnel',
          icon: BarChart3,
          keywords: 'analytics overview funnel kpi',
          onSelect: () => navigate(`/studies/${activeStudyId}/analytics?tab=overview`),
        },
        {
          id: 'ctx-tasks',
          group: 'Konteks Studi',
          label: 'Analitik: Tabel Task',
          hint: 'Kuantitatif & Isu',
          icon: Table2,
          keywords: 'tabel task issue kuantitatif kualitatif',
          onSelect: () => navigate(`/studies/${activeStudyId}/analytics?tab=tasks`),
        },
        {
          id: 'ctx-sus',
          group: 'Konteks Studi',
          label: 'Analitik: SUS & Profil',
          hint: 'Skor SUS & Survei',
          icon: BarChart3,
          keywords: 'sus skor profil kuesioner',
          onSelect: () => navigate(`/studies/${activeStudyId}/analytics?tab=sus`),
        },
        {
          id: 'ctx-heatmap',
          group: 'Konteks Studi',
          label: 'Analitik: Heatmap',
          hint: 'Peta Klik',
          icon: Flame,
          keywords: 'heatmap klik first click',
          onSelect: () => navigate(`/studies/${activeStudyId}/analytics?tab=heatmap`),
        },
        {
          id: 'ctx-replay',
          group: 'Konteks Studi',
          label: 'Analitik: Sesi & Replay',
          hint: 'Rekaman Responden',
          icon: Film,
          keywords: 'replay sesi responden',
          onSelect: () => navigate(`/studies/${activeStudyId}/analytics?tab=replay`),
        },
        {
          id: 'ctx-print',
          group: 'Konteks Studi',
          label: 'Cetak Laporan PDF',
          hint: 'Siap cetak',
          icon: Printer,
          keywords: 'print pdf laporan',
          onSelect: () => navigate(`/studies/${activeStudyId}/report-print`),
        },
      );

      if (activeStudy) {
        items.push({
          id: 'ctx-copy-link',
          group: 'Konteks Studi',
          label: 'Salin Link Responden',
          hint: `/t/${activeStudy.shortCode}`,
          icon: Copy,
          keywords: 'copy link share bagikan tautan',
          onSelect: async () => {
            await navigator.clipboard.writeText(`${window.location.origin}/t/${activeStudy.shortCode}`);
            toast('Link responden disalin');
          },
        });
      }
    }

    items.push(
      {
        id: 'nav-studies',
        group: 'Aksi Cepat',
        label: 'Buka Daftar Studi',
        hint: 'Beranda',
        icon: FolderKanban,
        keywords: 'home beranda daftar studi',
        onSelect: () => navigate('/studies'),
      },
      {
        id: 'nav-create',
        group: 'Aksi Cepat',
        label: 'Buat Study Baru',
        hint: 'Web / Prototype',
        icon: Plus,
        keywords: 'buat tambah studi baru create',
        onSelect: () => navigate('/studies?create=1'),
      },
      {
        id: 'toggle-theme',
        group: 'Aksi Cepat',
        label: theme === 'dark' ? 'Ganti Tema: Mode Terang' : 'Ganti Tema: Mode Gelap',
        hint: theme === 'dark' ? 'Light' : 'Dark',
        icon: theme === 'dark' ? Sun : Moon,
        keywords: 'tema theme dark light gelap terang',
        onSelect: () => toggleTheme(),
      },
    );

    for (const s of studies) {
      const target = s.status === 'draft' ? `/studies/${s.id}/edit` : `/studies/${s.id}/analytics`;
      const meta =
        s.targetType === 'prototype'
          ? s.prototypeConfig?.figmaFileName || 'Prototype Figma'
          : s.baseUrl;
      items.push({
        id: `study-${s.id}`,
        group: 'Daftar Studi',
        label: s.title,
        hint: `${s.completedCount} resp · ${s.avgSusScore !== null ? `SUS ${s.avgSusScore.toFixed(1)}` : meta}`,
        icon: s.targetType === 'prototype' ? Layers : BarChart3,
        keywords: `${s.title} ${meta} ${s.shortCode}`,
        onSelect: () => navigate(target),
      });
    }

    return items;
  }, [activeStudy, activeStudyId, navigate, studies, theme, toast, toggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((item) => {
      const haystack = `${item.label} ${item.hint ?? ''} ${item.keywords ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [actions, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const runAction = (action: CommandAction | undefined) => {
    if (!action) return;
    onClose();
    void action.onSelect();
  };

  const groups = (['Konteks Studi', 'Aksi Cepat', 'Daftar Studi'] as const)
    .map((g) => ({
      name: g,
      items: filtered.filter((i) => i.group === g),
    }))
    .filter((g) => g.items.length > 0);

  let flatCounter = -1;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 dark:bg-black/60 flex items-start justify-center pt-[12vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Navigasi cepat"
        className="w-full max-w-lg bg-ios-elevated border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-sheet)]"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-ios-sep">
          <Search className="w-4 h-4 text-ios-secondary shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls="command-palette-list"
            aria-activedescendant={filtered[activeIdx] ? `cmd-opt-${activeIdx}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((idx) => (filtered.length > 0 ? (idx + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((idx) =>
                  filtered.length > 0 ? (idx - 1 + filtered.length) % filtered.length : 0,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runAction(filtered[activeIdx]);
              }
            }}
            placeholder="Cari studi atau lompat ke halaman..."
            className="w-full text-sm text-ios-ink placeholder:text-ios-secondary/75 focus:outline-none bg-transparent"
          />
          <kbd className="px-1.5 py-0.5 text-[11px] font-mono bg-ios-fill border border-ios-sep rounded-md text-ios-secondary shrink-0">
            Esc
          </kbd>
        </div>

        <div id="command-palette-list" role="listbox" className="max-h-[56vh] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-ios-secondary">
              Tidak ada hasil yang cocok.
            </div>
          ) : (
            groups.map((grp) => (
              <div key={grp.name} className="mb-1.5 last:mb-0">
                <div className="px-3 py-1 text-[11px] font-semibold text-ios-secondary">
                  {grp.name}
                </div>
                {grp.items.map((item) => {
                  flatCounter += 1;
                  const idx = flatCounter;
                  const Icon = item.icon;
                  const selected = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      id={`cmd-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => runAction(item)}
                      className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 text-left text-xs cursor-pointer ${
                        selected
                          ? 'bg-ios-primary text-ios-primary-fg'
                          : 'text-ios-ink hover:bg-ios-fill-secondary'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            selected ? 'text-ios-primary-fg opacity-80' : 'text-ios-secondary'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-medium truncate">{item.label}</span>
                      </span>
                      {item.hint && (
                        <span
                          className={`text-[11px] truncate max-w-[180px] tabular-nums shrink-0 ${
                            selected ? 'text-ios-primary-fg opacity-75' : 'text-ios-secondary'
                          }`}
                        >
                          {item.hint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
