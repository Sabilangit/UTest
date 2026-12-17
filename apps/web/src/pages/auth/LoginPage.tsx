import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../../api/client.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import { useToast } from '../../components/ToastProvider.js';
import { Button, Input } from '../../components/ui/index.js';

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
      className="min-h-dvh utest-dot-grid flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm bg-white border border-zinc-200 rounded-xl p-6 space-y-5 shadow-[0_1px_2px_rgba(24,24,27,0.04)] utest-scale-in">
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
            <Input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@domain.com"
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-zinc-700 mb-1">
              Password
            </label>
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <Button type="submit" variant="primary" size="md" loading={loading} className="w-full py-2.5">
            {loading ? 'Memproses...' : 'Masuk'}
          </Button>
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
