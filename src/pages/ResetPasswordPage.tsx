import { useState, useEffect, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Eye, EyeOff, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [verifying, setVerifying] = useState(true);
  const [validSession, setValidSession] = useState(false);

  useEffect(() => {
    if (authLoading) return;

    if (session) {
      setValidSession(true);
      setVerifying(false);
    } else {
      const timer = setTimeout(() => {
        if (!session) {
          setValidSession(false);
          setVerifying(false);
        }
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [session, authLoading]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });

      if (updateError) throw updateError;

      setSuccess(true);

      setTimeout(async () => {
        await supabase.auth.signOut();
        navigate('/auth', { replace: true });
      }, 2000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update password';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  if (authLoading || verifying) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4">
        <Loader2 size={32} className="animate-spin text-neutral-300" />
        <p className="mt-4 text-sm text-neutral-400">Verifying reset link…</p>
      </div>
    );
  }

  if (!validSession && !success) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center">
            <h1 className="text-4xl font-extrabold tracking-tight">
              <span className="text-neutral-900">Ar</span>
              <span className="text-emerald-500">h</span>
              <span className="text-neutral-900">io</span>
            </h1>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
            <AlertCircle size={40} className="mx-auto text-red-400" />
            <p className="mt-4 text-sm font-medium text-neutral-900">
              Invalid or expired link
            </p>
            <p className="mt-2 text-sm text-neutral-500">
              This password reset link is no longer valid. Please request a new
              one.
            </p>
            <Link
              to="/forgot-password"
              className="mt-5 inline-block rounded-xl bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800"
            >
              Request new link
            </Link>
          </div>

          <p className="mt-6 text-center text-xs text-neutral-400">
            © 2026 Arhio · Made by Arhaan Khan
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="mb-8 text-center">
          <h1 className="text-4xl font-extrabold tracking-tight">
            <span className="text-neutral-900">Ar</span>
            <span className="text-emerald-500">h</span>
            <span className="text-neutral-900">io</span>
          </h1>
          <p className="mt-2 text-sm text-neutral-400">Set a new password</p>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          {success ? (
            <div className="text-center">
              <CheckCircle2 size={40} className="mx-auto text-emerald-500" />
              <p className="mt-4 text-sm font-medium text-neutral-900">
                Password updated
              </p>
              <p className="mt-2 text-sm text-neutral-500">
                Your password has been changed successfully. Redirecting you to
                log in…
              </p>
              <Loader2 size={20} className="mx-auto mt-4 animate-spin text-neutral-300" />
            </div>
          ) : (
            <>
              <Link
                to="/auth"
                className="mb-5 inline-flex items-center gap-1 text-sm text-neutral-400 transition hover:text-neutral-700"
              >
                <ArrowLeft size={16} /> Back to log in
              </Link>

              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="relative">
                  <Lock
                    size={18}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="New password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-11 py-3 pr-11 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 transition hover:text-neutral-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>

                <div className="relative">
                  <Lock
                    size={18}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    minLength={6}
                    className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-11 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                  />
                </div>

                {error && (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-neutral-900 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.98] disabled:opacity-50"
                >
                  {loading ? 'Updating…' : 'Update password'}
                </button>
              </form>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-neutral-400">
          © 2026 Arhio · Made by Arhaan Khan
        </p>
      </div>
    </div>
  );
}
