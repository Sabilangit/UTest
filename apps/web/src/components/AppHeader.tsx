import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Search } from 'lucide-react';
import { apiFetch, type AuthUser } from '../api/client.js';
import { CommandPalette } from './CommandPalette.js';
import { UTestLogo } from './UTestLogo.js';
import { useToast } from './ToastProvider.js';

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
    <header className="bg-white/95 backdrop-blur-sm border-b border-zinc-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-md focus:bg-zinc-900 focus:text-white focus:text-xs focus:font-medium"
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
              className="hidden sm:flex items-center gap-2 text-xs text-zinc-400 min-w-0"
            >
              {breadcrumb.map((item, idx) => (
                <Fragment key={`${item.label}-${idx}`}>
                  <span aria-hidden="true">/</span>
                  {item.to ? (
                    <Link
                      to={item.to}
                      className="text-zinc-500 hover:text-zinc-900 transition-colors shrink-0"
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <span className="text-zinc-800 font-medium truncate max-w-[260px]">
                      {item.label}
                    </span>
                  )}
                </Fragment>
              ))}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Navigasi cepat"
            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-zinc-500 rounded-md border border-zinc-200 bg-zinc-50/80 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span className="hidden md:inline">Cari...</span>
            <kbd className="hidden sm:inline-block px-1 py-0.2 text-[10px] font-mono bg-white border border-zinc-200 rounded text-zinc-500">
              Ctrl K
            </kbd>
          </button>
          <div className="flex items-center gap-2" title={user.email}>
            <span
              aria-hidden="true"
              className="w-7 h-7 rounded-full bg-zinc-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0"
            >
              {initials}
            </span>
            <span className="text-xs font-medium text-zinc-700 hidden sm:inline max-w-[160px] truncate">
              {user.name}
            </span>
          </div>
          <span aria-hidden="true" className="h-4 w-px bg-zinc-200" />
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </header>
  );
}
