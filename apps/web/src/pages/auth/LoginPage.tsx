import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../../api/client.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import { useToast } from '../../components/ToastProvider.js';

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      queryClient.setQueryData(['auth', 'me'], res.user);
      toast('Selamat datang kembali');
      navigate('/studies');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal masuk.');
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
          <h1 className="text-lg font-semibold text-zinc-900 pt-2 tracking-tight">Masuk ke Akun</h1>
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
            <label htmlFor="login-email" className="block text-xs font-medium text-zinc-700 mb-1">
              Email
            </label>
            <input
              id="login-email"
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
            <label htmlFor="login-password" className="block text-xs font-medium text-zinc-700 mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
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
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {loading ? 'Memproses...' : 'Masuk'}
          </button>
        </form>

        <p className="text-xs text-zinc-500 text-center">
          Belum punya akun?{' '}
          <Link to="/register" className="text-zinc-900 font-medium hover:underline">
            Daftar
          </Link>
        </p>
      </div>
    </main>
  );
}
