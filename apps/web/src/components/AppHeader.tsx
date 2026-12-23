import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, LogOut, Search } from 'lucide-react';
import { apiFetch, type AuthUser } from '../api/client.js';
import { CommandPalette } from './CommandPalette.js';
import { ThemeToggleButton } from './ThemeProvider.js';
import { useToast } from './ToastProvider.js';
import { DropdownMenu } from './ui/index.js';
import { UTestLogo } from './UTestLogo.js';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export function AppHeader({
  user,
  breadcrumb,
}: {
  user: AuthUser;
  breadcrumb?: BreadcrumbItem[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [paletteOpen, setPaletteOpen] = useState(false);

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');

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
      <div className="max-w-6xl mx-auto px-4 h-full flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to="/studies" className="hover:opacity-80 transition-opacity shrink-0">
            <UTestLogo />
          </Link>

          {breadcrumb && breadcrumb.length > 0 && (
            <nav
              aria-label="Breadcrumb"
              className="hidden sm:flex items-center gap-2 text-xs text-mz-muted min-w-0"
            >
              {breadcrumb.map((item, idx) => (
                <Fragment key={`${item.label}-${idx}`}>
                  <span aria-hidden="true">/</span>
                  {item.to ? (
                    <Link
                      to={item.to}
                      className="text-mz-muted hover:text-mz-ink transition-colors shrink-0"
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <span className="text-mz-ink font-semibold truncate max-w-[260px]">
                      {item.label}
                    </span>
                  )}
                </Fragment>
              ))}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Navigasi cepat"
            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-mz-muted rounded-lg border border-mz-border bg-mz-tile/60 hover:bg-mz-tile hover:border-mz-border-strong hover:text-mz-ink transition-colors utest-pressable cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
            <span className="hidden md:inline">Cari cepat...</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-mz-surface border border-mz-border rounded text-mz-muted">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>

          <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile" />

          <DropdownMenu
            variant="secondary"
            size="sm"
            align="right"
            menuWidthClass="w-52"
            triggerAriaLabel="Menu akun"
            triggerClassName="px-2 py-1 rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile"
            label={
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-6 h-6 rounded-full bg-mz-accent text-white text-[10px] font-semibold flex items-center justify-center shrink-0"
                >
                  {initials}
                </span>
                <span className="text-xs font-medium text-mz-ink hidden sm:inline max-w-[130px] truncate">
                  {user.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              </span>
            }
            items={[
              {
                id: 'email',
                label: user.email,
                disabled: true,
              },
              {
                id: 'palette',
                label: 'Navigasi Cepat (Ctrl+K)',
                icon: Search,
                onSelect: () => setPaletteOpen(true),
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
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </header>
  );
}
