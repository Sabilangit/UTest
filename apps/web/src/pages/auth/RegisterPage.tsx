import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Eye, EyeOff } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../../api/client.js';
import { AuthShowcasePanel } from '../../components/auth/AuthShowcasePanel.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, Input } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';

export function RegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const passwordValid = password.length >= 8;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      queryClient.setQueryData(['auth', 'me'], res.user);
      toast('Akun berhasil dibuat');
      navigate('/studies');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mendaftar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mz-workspace min-h-dvh bg-mz-surface lg:grid lg:grid-cols-[minmax(440px,46%)_1fr] relative">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface" />
      </div>

      <main
        id="main-content"
        className="min-h-dvh bg-mz-surface flex flex-col items-center justify-center p-6 sm:p-10"
      >
        <div className="w-full max-w-[380px] space-y-6 mz-tab-enter">
          <div className="flex justify-center lg:justify-start">
            <UTestLogo size={24} />
          </div>

          <div className="space-y-5">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-mz-ink tracking-[-0.02em]">Buat Akun Baru</h1>
              <p className="text-xs text-mz-muted">
                Mulai riset usability web &amp; prototype dalam hitungan menit.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-mz-ink mb-1.5">
                  Nama
                </label>
                <Input
                  id="reg-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama peneliti"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-mz-ink mb-1.5">
                  Email
                </label>
                <Input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@domain.com"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-medium text-mz-ink mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="ios-touch-target absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl text-mz-muted hover:text-mz-ink hover:bg-mz-tile cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div
                  className={`mt-1.5 inline-flex items-center gap-1 text-[11px] tabular-nums ${
                    passwordValid
                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-mz-muted'
                  }`}
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>Minimal 8 karakter</span>
                </div>
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={loading}
                className="w-full py-2.5"
              >
                {loading ? 'Memproses...' : 'Daftar'}
              </Button>
            </form>

            <p className="text-xs text-mz-muted text-center lg:text-left pt-1">
              Sudah punya akun?{' '}
              <Link to="/login" className="text-mz-accent font-semibold hover:underline">
                Masuk
              </Link>
            </p>
          </div>
        </div>
      </main>

      <AuthShowcasePanel />
    </div>
  );
}
