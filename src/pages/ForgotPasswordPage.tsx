import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: `${window.location.origin}/reset-password`,
        }
      );

      if (resetError) throw resetError;
      setSent(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send reset email';
      setError(msg);
    } finally {
      setLoading(false);
    }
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
          <p className="mt-2 text-sm text-neutral-400">Reset your password</p>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          {sent ? (
            <div className="text-center">
              <CheckCircle2 size={40} className="mx-auto text-emerald-500" />
              <p className="mt-4 text-sm font-medium text-neutral-900">
                Check your email
              </p>
              <p className="mt-2 text-sm text-neutral-500">
                We've sent a password reset link to{' '}
                <span className="font-medium text-neutral-700">{email}</span>.
                Click the link in the email to set a new password.
              </p>
              <Link
                to="/auth"
                className="mt-5 inline-block rounded-xl bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800"
              >
                Back to log in
              </Link>
            </div>
          ) : (
            <>
              <Link
                to="/auth"
                className="mb-5 inline-flex items-center gap-1 text-sm text-neutral-400 transition hover:text-neutral-700"
              >
                <ArrowLeft size={16} /> Back to log in
              </Link>

              <p className="mb-5 text-sm text-neutral-500">
                Enter your registered email and we'll send you a secure link to
                reset your password.
              </p>

              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="relative">
                  <Mail
                    size={18}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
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
                  {loading ? 'Sending…' : 'Send reset link'}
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
