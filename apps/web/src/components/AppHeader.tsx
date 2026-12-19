import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Search } from 'lucide-react';
import { apiFetch, type AuthUser } from '../api/client.js';
import { CommandPalette } from './CommandPalette.js';
import { ThemeToggleButton } from './ThemeProvider.js';
import { useToast } from './ToastProvider.js';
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
    <header className="sticky top-0 z-30 ios-chrome-bar">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-xl focus:bg-ios-primary focus:text-ios-primary-fg focus:text-xs focus:font-medium"
      >
        Langsung ke konten
      </a>
      <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to="/studies" className="hover:opacity-80 transition-opacity shrink-0">
            <UTestLogo />
          </Link>

          {breadcrumb && breadcrumb.length > 0 && (
            <nav
              aria-label="Breadcrumb"
              className="hidden sm:flex items-center gap-2 text-xs text-ios-secondary min-w-0"
            >
              {breadcrumb.map((item, idx) => (
                <Fragment key={`${item.label}-${idx}`}>
                  <span aria-hidden="true">/</span>
                  {item.to ? (
                    <Link
                      to={item.to}
                      className="text-ios-secondary hover:text-ios-ink transition-colors shrink-0"
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <span className="text-ios-ink font-medium truncate max-w-[260px]">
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
            className="ios-touch-target inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-ios-secondary rounded-md border border-ios-sep bg-ios-surface hover:border-ios-sep-strong hover:text-ios-ink transition-colors utest-pressable cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ios-primary"
          >
            <Search className="w-3.5 h-3.5 text-ios-secondary" aria-hidden="true" />
            <span className="hidden md:inline">Cari...</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-ios-fill border border-ios-sep rounded text-ios-secondary">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>

          <ThemeToggleButton />

          <div className="flex items-center gap-2 pl-0.5" title={user.email}>
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-full bg-ios-primary text-ios-primary-fg text-[11px] font-semibold flex items-center justify-center shrink-0"
            >
              {initials}
            </span>
            <span className="text-xs font-medium text-ios-ink hidden sm:inline max-w-[140px] truncate">
              {user.name}
            </span>
          </div>

          <span aria-hidden="true" className="h-4 w-px bg-ios-sep" />

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Keluar"
            className="ios-touch-target inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-xl border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill-secondary utest-pressable cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-ios-secondary" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Keluar</span>
          </button>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </header>
  );
}
