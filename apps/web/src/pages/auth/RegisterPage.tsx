import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Eye, EyeOff, Loader2 } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../../api/client.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import { useToast } from '../../components/ToastProvider.js';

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
    <main
      id="main-content"
      className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm bg-white border border-zinc-200 rounded-lg p-6 space-y-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="space-y-1">
          <UTestLogo />
          <h1 className="text-lg font-semibold text-zinc-900 pt-2 tracking-tight">Buat Akun Baru</h1>
          <p className="text-xs text-zinc-500">Platform unmoderated usability testing.</p>
        </div>

        {error && (
          <div
            role="alert"
            className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-700 mb-1">
              Nama
            </label>
            <input
              id="reg-name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama peneliti"
              className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
            />
          </div>
          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium text-zinc-700 mb-1">
              Email
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@domain.com"
              className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
            />
          </div>
          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium text-zinc-700 mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="w-full px-3 py-2 pr-9 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div
              className={`mt-1.5 inline-flex items-center gap-1 text-[11px] tabular-nums ${
                passwordValid ? 'text-emerald-700' : 'text-zinc-400'
              }`}
            >
              <Check className="w-3 h-3" aria-hidden="true" />
              <span>Minimal 8 karakter</span>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {loading ? 'Memproses...' : 'Daftar'}
          </button>
        </form>

        <p className="text-xs text-zinc-500 text-center">
          Sudah punya akun?{' '}
          <Link to="/login" className="text-zinc-900 font-medium hover:underline">
            Masuk
          </Link>
        </p>
      </div>
    </main>
  );
}
