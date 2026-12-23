import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  LogOut,
  Search,
  Settings,
} from 'lucide-react';
import { apiFetch, type AuthUser } from '../../api/client.js';
import { CommandPalette } from '../CommandPalette.js';
import { ThemeToggleButton } from '../ThemeProvider.js';
import { useToast } from '../ToastProvider.js';
import { DropdownMenu } from '../ui/index.js';
import {
  prefetchStudyAnalytics,
  prefetchStudyEditor,
  prefetchStudyList,
  prefetchStudyReportPrint,
} from '../../utils/routePreload.js';

export type WorkspaceSection = 'setup' | 'build' | 'share' | 'analyze' | 'report';

interface StudyWorkspaceHeaderProps {
  user: AuthUser;
  studyId: string;
  studyTitle: string;
  targetBadge?: string;
  activeSection: WorkspaceSection;
  onSelectEditSection?: (section: 'setup' | 'build' | 'share') => void;
  saveState?: 'saved' | 'dirty' | 'saving';
  onQuickSave?: () => void;
  rightActions?: ReactNode;
  extraUtility?: ReactNode;
}

export function StudyWorkspaceHeader({
  user,
  studyId,
  studyTitle,
  targetBadge,
  activeSection,
  onSelectEditSection,
  saveState,
  onQuickSave,
  rightActions,
  extraUtility,
}: StudyWorkspaceHeaderProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    queryClient.clear();
    toast('Berhasil keluar');
    navigate('/login');
  };

  const navBtnCls = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
      active
        ? 'bg-mz-accent-soft text-mz-accent font-semibold'
        : 'text-mz-muted hover:text-mz-ink hover:bg-mz-tile'
    }`;

  const renderEditTab = (section: 'setup' | 'build' | 'share', label: string, stepNum: number) => {
    const active = activeSection === section;
    if (onSelectEditSection) {
      return (
        <button
          type="button"
          onClick={() => onSelectEditSection(section)}
          aria-current={active ? 'page' : undefined}
          className={navBtnCls(active)}
        >
          {label}
        </button>
      );
    }
    return (
      <Link
        to={`/studies/${studyId}/edit?step=${stepNum}`}
        onMouseEnter={() => prefetchStudyEditor(queryClient, studyId)}
        onFocus={() => prefetchStudyEditor(queryClient, studyId)}
        aria-current={active ? 'page' : undefined}
        className={navBtnCls(active)}
      >
        {label}
      </Link>
    );
  };

  const initials = (user.name || user.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <header className="sticky top-0 z-30 h-14 bg-mz-surface border-b border-mz-border">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-lg focus:bg-mz-accent focus:text-white focus:text-xs focus:font-medium"
      >
        Langsung ke konten
      </a>

      <div className="h-full px-3 sm:px-4 flex items-center justify-between gap-2">
        {/* Left: Back + Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 lg:min-w-[240px]">
          <Link
            to="/studies"
            onMouseEnter={() => prefetchStudyList(queryClient)}
            onFocus={() => prefetchStudyList(queryClient)}
            aria-label="Kembali ke daftar studi"
            title="Kembali ke Daftar Studi"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </Link>

          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 min-w-0 text-[13px]">
            <Link
              to="/studies"
              onMouseEnter={() => prefetchStudyList(queryClient)}
              onFocus={() => prefetchStudyList(queryClient)}
              className="hidden sm:inline text-mz-muted hover:text-mz-ink transition-colors shrink-0"
            >
              Studi
            </Link>
            <span aria-hidden="true" className="hidden sm:inline text-mz-muted/70">
              /
            </span>
            <span
              className="font-semibold text-mz-ink truncate max-w-[140px] sm:max-w-[200px] xl:max-w-[260px]"
              title={studyTitle}
            >
              {studyTitle}
            </span>
            {targetBadge && (
              <span className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-mz-tile text-mz-muted border border-mz-border shrink-0">
                {targetBadge}
              </span>
            )}
          </nav>
        </div>

        {/* Center: Maze Workspace Nav */}
        <nav
          aria-label="Navigasi workspace studi"
          className="hidden md:flex items-center gap-1 overflow-x-auto"
        >
          {renderEditTab('setup', 'Setup', 1)}
          {renderEditTab('build', 'Build', 2)}
          {renderEditTab('share', 'Sebar', 4)}
          <Link
            to={`/studies/${studyId}/analytics`}
            onMouseEnter={() => prefetchStudyAnalytics(queryClient, studyId)}
            onFocus={() => prefetchStudyAnalytics(queryClient, studyId)}
            aria-current={activeSection === 'analyze' ? 'page' : undefined}
            className={navBtnCls(activeSection === 'analyze')}
          >
            Analyze
          </Link>
          <Link
            to={`/studies/${studyId}/report-print`}
            onMouseEnter={() => prefetchStudyReportPrint(queryClient, studyId)}
            onFocus={() => prefetchStudyReportPrint(queryClient, studyId)}
            aria-current={activeSection === 'report' ? 'page' : undefined}
            className={navBtnCls(activeSection === 'report')}
          >
            <span>Report</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
          </Link>
        </nav>

        {/* Right: Save Status + Actions + Utility */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {saveState === 'saved' && (
            <span
              title="Semua perubahan tersimpan"
              aria-label="Tersimpan"
              className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full text-emerald-600 dark:text-emerald-400"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
          {saveState === 'saving' && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-mz-tile text-mz-muted">
              Menyimpan...
            </span>
          )}
          {saveState === 'dirty' && (
            <button
              type="button"
              onClick={onQuickSave}
              title="Klik untuk menyimpan perubahan (Ctrl+S)"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              Simpan
            </button>
          )}

          {rightActions}

          <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-mz-border mx-0.5" />

          {extraUtility}

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Navigasi cepat (Ctrl+K)"
            title="Cari cepat (Ctrl+K)"
            className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile" />

          <DropdownMenu
            variant="secondary"
            size="icon"
            menuWidthClass="w-48"
            triggerAriaLabel="Menu akun dan pengaturan"
            triggerClassName="w-8 h-8 rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile p-0"
            label={
              <span className="inline-flex items-center justify-center w-full h-full">
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            }
            items={[
              {
                id: 'user-info',
                label: `${initials} · ${user.name || user.email}`,
                disabled: true,
              },
              {
                id: 'quick-search',
                label: 'Navigasi Cepat (Ctrl+K)',
                icon: Search,
                onSelect: () => setPaletteOpen(true),
              },
              {
                id: 'nav-setup',
                label: 'Setup Studi',
                to: `/studies/${studyId}/edit?step=1`,
              },
              {
                id: 'nav-build',
                label: 'Build Editor',
                to: `/studies/${studyId}/edit?step=2`,
              },
              {
                id: 'nav-analyze',
                label: 'Hasil & Analitik',
                to: `/studies/${studyId}/analytics`,
              },
              {
                id: 'nav-report',
                label: 'Laporan Cetak / PDF',
                icon: ExternalLink,
                to: `/studies/${studyId}/report-print`,
              },
              {
                id: 'logout',
                label: 'Keluar',
                icon: LogOut,
                destructive: true,
                onSelect: () => void handleLogout(),
              },
            ]}
          />
        </div>
      </div>

      {/* Mobile secondary nav strip */}
      <div className="md:hidden bg-mz-surface border-b border-mz-border px-3 py-1.5 flex items-center gap-1 overflow-x-auto">
        {renderEditTab('setup', 'Setup', 1)}
        {renderEditTab('build', 'Build', 2)}
        {renderEditTab('share', 'Sebar', 4)}
        <Link
          to={`/studies/${studyId}/analytics`}
          aria-current={activeSection === 'analyze' ? 'page' : undefined}
          className={navBtnCls(activeSection === 'analyze')}
        >
          Analyze
        </Link>
        <Link
          to={`/studies/${studyId}/report-print`}
          aria-current={activeSection === 'report' ? 'page' : undefined}
          className={navBtnCls(activeSection === 'report')}
        >
          <span>Report</span>
          <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
        </Link>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </header>
  );
}
