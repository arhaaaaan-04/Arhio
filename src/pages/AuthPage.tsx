import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { supabase } from '@/lib/supabase';

type Mode = 'login' | 'signup';
type Method = 'email' | 'phone';

const phoneCountries: { code: CountryCode; label: string }[] = [
  { code: 'US', label: 'United States (+1)' },
  { code: 'IN', label: 'India (+91)' },
  { code: 'GB', label: 'United Kingdom (+44)' },
  { code: 'CA', label: 'Canada (+1)' },
  { code: 'AU', label: 'Australia (+61)' },
  { code: 'SG', label: 'Singapore (+65)' },
  { code: 'DE', label: 'Germany (+49)' },
  { code: 'FR', label: 'France (+33)' },
];

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [method, setMethod] = useState<Method>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [country, setCountry] = useState<CountryCode>('US');
  const [phone, setPhone] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname ?? '/';
  const phoneKey = `arhio-otp-next:${pendingPhone}`;

  useEffect(() => {
    if (!codeSent) return;
    const update = () => {
      const nextAllowedAt = Number(localStorage.getItem(phoneKey) || 0);
      setCooldown(Math.max(0, Math.ceil((nextAllowedAt - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [codeSent, phoneKey]);

  async function resendCode() {
    if (cooldown > 0 || loading || !pendingPhone) return;
    setError('');
    setLoading(true);
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: pendingPhone,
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
      localStorage.setItem(phoneKey, String(Date.now() + 60_000));
      setCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend the code.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (method === 'phone') {
        if (codeSent) {
          if (!/^\d{6,8}$/.test(code.trim())) {
            throw new Error('Enter the verification code from your text message.');
          }
          const { data, error: verifyError } = await supabase.auth.verifyOtp({
            phone: pendingPhone,
            token: code.trim(),
            type: 'sms',
          });
          if (verifyError) throw verifyError;

          if (mode === 'signup' && data.user) {
            const cleanUsername = username.trim().toLowerCase();
            const usernameBase = cleanUsername
              .replace(/[^a-z0-9_.]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 16) || 'member';
            const generatedUsername = `${usernameBase}_${data.user.id.replace(/-/g, '').slice(0, 8)}`;
            const { data: currentProfile, error: lookupError } = await supabase
              .from('profiles')
              .select('username')
              .eq('id', data.user.id)
              .maybeSingle();
            if (lookupError) throw lookupError;
            // A phone already registered to an Arhio account must not replace that
            // account's existing profile merely because the person chose "Sign up".
            if (currentProfile?.username === generatedUsername) {
              const { error: profileError } = await supabase
                .from('profiles')
                .update({
                  username: cleanUsername,
                  display_name: displayName.trim() || cleanUsername,
                })
                .eq('id', data.user.id);
              if (profileError) {
                throw new Error(`Your phone is verified, but your profile could not be saved: ${profileError.message}`);
              }
            }
          }
          localStorage.removeItem(`arhio-otp-next:${pendingPhone}`);
          navigate(from, { replace: true });
        } else {
          if (mode === 'signup') {
            if (!/^[a-zA-Z0-9_.]{3,20}$/.test(username.trim())) {
              throw new Error('Choose a username with 3–20 letters, numbers, dots, or underscores.');
            }
          }
          const parsed = parsePhoneNumberFromString(phone.trim(), country);
          if (!parsed?.isValid()) {
            throw new Error('Enter a valid phone number for the selected country.');
          }
          const e164 = parsed.number;
          const { error: otpError } = await supabase.auth.signInWithOtp({
            phone: e164,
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
          setPendingPhone(e164);
          setCodeSent(true);
          setCode('');
          localStorage.setItem(`arhio-otp-next:${e164}`, String(Date.now() + 60_000));
        }
      } else if (mode === 'signup') {
        if (username.trim().length < 3) throw new Error('Username must be at least 3 characters');
        if (password.length < 6) throw new Error('Password must be at least 6 characters');

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpError) throw signUpError;

        if (data.user) {
          const { error: profileError } = await supabase
            .from('profiles')
            .update({
              username: username.trim().toLowerCase(),
              display_name: displayName.trim() || username.trim(),
            })
            .eq('id', data.user.id);
          if (profileError) throw profileError;
        }
        navigate(from, { replace: true });
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        navigate(from, { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong';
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
          <p className="mt-2 text-sm text-neutral-400">
            {mode === 'login' ? 'Welcome back' : 'Join the community'}
          </p>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex gap-1 rounded-xl bg-neutral-100 p-1">
            <button
              onClick={() => { setMode('login'); setError(''); }}
              disabled={method === 'phone' && codeSent}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'login' ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500'
              }`}
            >
              Log In
            </button>
            <button
              onClick={() => { setMode('signup'); setError(''); }}
              disabled={method === 'phone' && codeSent}
              className={`flex-1 rounded-lg py-2 text-sm font-medium transition ${
                mode === 'signup' ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500'
              }`}
            >
              Sign Up
            </button>
          </div>

          <div className="mb-5 flex items-center justify-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => { setMethod('email'); setCodeSent(false); setError(''); }}
              className={`rounded-full px-3 py-1.5 font-medium ${method === 'email' ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-500 hover:bg-neutral-50'}`}
            >
              Email and password
            </button>
            <button
              type="button"
              onClick={() => { setMethod('phone'); setCodeSent(false); setError(''); }}
              className={`rounded-full px-3 py-1.5 font-medium ${method === 'phone' ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-500 hover:bg-neutral-50'}`}
            >
              Phone and code
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'signup' && method === 'email' && (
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
            {mode === 'signup' && method === 'phone' && !codeSent && (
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
            {method === 'email' ? (
              <>
                <input
                  type="email"
                  autoComplete={mode === 'signup' ? 'email' : 'username'}
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
                <input
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
              </>
            ) : codeSent ? (
              <>
                <p className="rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
                  Enter the verification code sent to <strong>{pendingPhone}</strong>.
                </p>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="Verification code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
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
                    }}
                    className="font-medium hover:text-neutral-900"
                  >
                    Change number
                  </button>
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={resendCode}
                    className="font-medium text-emerald-700 disabled:text-neutral-400"
                  >
                    {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex gap-2">
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value as CountryCode)}
                  aria-label="Phone country"
                  className="max-w-[48%] rounded-xl border border-neutral-200 bg-neutral-50 px-2 py-3 text-xs outline-none focus:border-emerald-400"
                >
                  {phoneCountries.map((item) => (
                    <option key={item.code} value={item.code}>{item.label}</option>
                  ))}
                </select>
                <input
                  type="tel"
                  autoComplete="tel"
                  placeholder="Phone number or +country code"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-400 focus:bg-white"
                />
              </div>
            )}
            {method === 'phone' && !codeSent && (
              <p className="text-[11px] text-neutral-400">For other countries, enter the number with its +country code.</p>
            )}

            {mode === 'login' && method === 'email' && (
              <div className="text-right">
                <Link
                  to="/forgot-password"
                  className="text-xs font-medium text-neutral-500 transition hover:text-neutral-900"
                >
                  Forgot password?
                </Link>
              </div>
            )}

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-neutral-900 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 active:scale-[0.98] disabled:opacity-50"
            >
              {loading
                ? 'Please wait…'
                : method === 'phone'
                  ? codeSent ? 'Verify code' : 'Send verification code'
                  : mode === 'login' ? 'Log In' : 'Create Account'}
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
