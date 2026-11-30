import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

type Mode = 'login' | 'signup';

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname ?? '/';
  const emailKey = 'arhio-email-otp-next:' + email.trim().toLowerCase();

  useEffect(() => {
    if (!codeSent || !email.trim()) return;
    const update = () => {
      const nextAllowedAt = Number(localStorage.getItem(emailKey) || 0);
      setCooldown(Math.max(0, Math.ceil((nextAllowedAt - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [codeSent, emailKey]);

  async function sendCode() {
    if (cooldown > 0 || loading) return;
    setError('');
    setLoading(true);

    try {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) throw new Error('Enter your email address.');

      if (mode === 'signup' && !/^[a-zA-Z0-9_.]{3,20}$/.test(username.trim())) {
        throw new Error('Choose a username with 3–20 letters, numbers, dots, or underscores.');
      }

      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: mode === 'signup',
          ...(mode === 'signup'
            ? {
                data: {
                  username: username.trim().toLowerCase(),
                  display_name: displayName.trim() || username.trim(),
                },
              }
            : {}),
        },
      });

      if (otpError) throw otpError;

      setEmail(cleanEmail);
      setCode('');
      setCodeSent(true);
      localStorage.setItem(
        'arhio-email-otp-next:' + cleanEmail,
        String(Date.now() + 60_000),
      );
      setCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the verification code.');
    } finally {
      setLoading(false);
    }
  }

  async function resendCode() {
    await sendCode();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!codeSent) {
      await sendCode();
      return;
    }

    setLoading(true);

    try {
      if (!/^\d{6,8}$/.test(code.trim())) {
        throw new Error('Enter the verification code from your email.');
      }

      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: 'email',
      });

      if (verifyError) throw verifyError;

      if (mode === 'signup' && data.user) {
        const cleanUsername = username.trim().toLowerCase();
        const { error: profileError } = await supabase
          .from('profiles')
          .update({
            username: cleanUsername,
            display_name: displayName.trim() || cleanUsername,
          })
          .eq('id', data.user.id);

        if (profileError) {
          throw new Error(
            'Your email is verified, but your profile could not be saved: ' +
              profileError.message,
          );
        }
      }

      localStorage.removeItem('arhio-email-otp-next:' + email.trim().toLowerCase());
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The verification code could not be accepted.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-neutral-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-4xl font-extrabold tracking-tight">
            <span className="text-neutral-900">Ar</span>
            <span className="text-emerald-500">h</span>
            <span className="text-neutral-900">io</span>
          </h1>
          <p className="mt-2 text-sm text-neutral-400">
            {mode === 'login' ? 'Welcome back' : 'Join the community'}
          </p>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex gap-1 rounded-xl bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setCodeSent(false);
                setCode('');
                setError('');
              }}
              disabled={loading}
              className={
                'flex-1 rounded-lg py-2 text-sm font-medium transition ' +
                (mode === 'login'
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-500')
              }
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setCodeSent(false);
                setCode('');
                setError('');
              }}
              disabled={loading}
              className={
                'flex-1 rounded-lg py-2 text-sm font-medium transition ' +
                (mode === 'signup'
                  ? 'bg-white text-neutral-900 shadow-sm'
                  : 'text-neutral-500')
              }
            >
              Sign Up
            </button>
          </div>

          <div className="mb-5 rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700">
            Email verification
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && !codeSent && (
              <>
                <input
                  type="text"
                  placeholder="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  minLength={3}
                  maxLength={20}
                  pattern="[a-zA-Z0-9_.]+"
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
                <input
                  type="text"
                  placeholder="Display name (optional)"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={50}
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
              </>
            )}

            {!codeSent ? (
              <>
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
                <p className="text-[11px] text-neutral-400">
                  We’ll email you a verification code. No phone number or SMS is required.
                </p>
              </>
            ) : (
              <>
                <p className="rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
                  Enter the verification code sent to <strong>{email}</strong>.
                </p>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="Verification code"
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 8))
                  }
                  required
                  minLength={6}
                  maxLength={8}
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-center text-lg tracking-[0.3em] outline-none transition focus:border-emerald-400 focus:bg-white"
                />
                <div className="flex items-center justify-between text-xs text-neutral-500">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setCodeSent(false);
                      setCode('');
                      setError('');
                    }}
                    className="font-medium hover:text-neutral-900"
                  >
                    Change email
                  </button>
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={resendCode}
                    className="font-medium text-emerald-700 disabled:text-neutral-400"
                  >
                    {cooldown > 0 ? 'Resend in ' + cooldown + 's' : 'Resend code'}
                  </button>
                </div>
              </>
            )}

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
              {loading
                ? 'Please wait…'
                : codeSent
                  ? 'Verify email'
                  : mode === 'login'
                    ? 'Send login code'
                    : 'Send signup code'}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-neutral-400">
          © 2026 Arhio · Made by Arhaan Khan
        </p>
      </div>
    </div>
  );
}
