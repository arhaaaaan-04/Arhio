import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Link2, Loader2, Mail, Smartphone } from 'lucide-react';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

const countries: { code: CountryCode; label: string }[] = [
  { code: 'US', label: 'US (+1)' },
  { code: 'IN', label: 'India (+91)' },
  { code: 'GB', label: 'UK (+44)' },
  { code: 'CA', label: 'Canada (+1)' },
  { code: 'AU', label: 'Australia (+61)' },
  { code: 'SG', label: 'Singapore (+65)' },
  { code: 'DE', label: 'Germany (+49)' },
  { code: 'FR', label: 'France (+33)' },
];

export function PhoneLinkCard() {
  const { user } = useAuth();
  const [country, setCountry] = useState<CountryCode>('US');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [passwordMessage, setPasswordMessage] = useState('');

  useEffect(() => {
    if (!sent || !pendingPhone) return;
    const key = `arhio-link-phone:${user?.id}:${pendingPhone}`;
    const update = () => setCooldown(Math.max(0, Math.ceil((Number(localStorage.getItem(key) || 0) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [sent, pendingPhone, user?.id]);

  async function sendCode(number: string, resend = false) {
    if (resend && cooldown > 0) return;
    setBusy(true);
    setError('');
    setSuccess('');
    const { error: updateError } = resend
      ? await supabase.auth.resend({ type: 'phone_change', phone: number })
      : await supabase.auth.updateUser({ phone: number });
    if (updateError) {
      setError(updateError.message);
    } else {
      setPendingPhone(number);
      setSent(true);
      setCode('');
      localStorage.setItem(`arhio-link-phone:${user?.id}:${number}`, String(Date.now() + 60_000));
      setCooldown(60);
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (sent) {
      if (!/^\d{6,8}$/.test(code.trim())) {
        setError('Enter the verification code from your text message.');
        return;
      }
      setBusy(true);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        phone: pendingPhone,
        token: code.trim(),
        type: 'phone_change',
      });
      if (verifyError) {
        setError(verifyError.message);
      } else {
        setSuccess('Your phone number is now linked to this account.');
        setSent(false);
        setPhone('');
        setPendingPhone('');
        setCode('');
      }
      setBusy(false);
      return;
    }
    const parsed = parsePhoneNumberFromString(phone.trim(), country);
    if (!parsed?.isValid()) {
      setError('Enter a valid phone number for the selected country.');
      return;
    }
    await sendCode(parsed.number);
  }

  async function linkEmail(event: FormEvent) {
    event.preventDefault();
    setError('');
    setEmailMessage('');
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ email: email.trim() });
    if (updateError) setError(updateError.message);
    else {
      setEmailMessage('Check your inbox and confirm the email address to finish linking it.');
      setEmail('');
    }
    setBusy(false);
  }

  async function setAccountPassword(event: FormEvent) {
    event.preventDefault();
    setError('');
    setPasswordMessage('');
    if (password.length < 6) {
      setError('Choose a password with at least 6 characters.');
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) setError(updateError.message);
    else {
      setPasswordMessage('Password saved. You can now use email and password or phone and code.');
      setPassword('');
    }
    setBusy(false);
  }

  if (!user) return null;

  return (
    <section className="mt-6 rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-white p-2 text-emerald-700"><Smartphone size={18} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-neutral-900">Sign-in methods</h3>
          {user.phone ? (
            <p className="mt-1 text-xs text-neutral-500">Verified number linked: {user.phone}</p>
          ) : (
            <p className="mt-1 text-xs text-neutral-500">Link a verified number to use phone codes with this same account.</p>
          )}
          {!user.phone && (
            <form onSubmit={submit} className="mt-3 space-y-2">
              {sent ? (
                <>
                  <p className="text-xs text-neutral-600">Enter the code sent to {pendingPhone}.</p>
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Verification code"
                    required
                    minLength={6}
                    maxLength={8}
                    className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400"
                  />
                </>
              ) : (
                <div className="flex gap-2">
                  <select value={country} onChange={(event) => setCountry(event.target.value as CountryCode)} aria-label="Phone country" className="max-w-[44%] rounded-lg border border-neutral-200 bg-white px-2 py-2 text-xs outline-none">
                    {countries.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
                  </select>
                  <input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Phone or +country code" required className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400" />
                </div>
              )}
              {error && <p className="text-xs text-red-600">{error}</p>}
              {success && <p className="text-xs text-emerald-700">{success}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" disabled={busy || (sent && cooldown > 0)} className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
                  {sent ? 'Verify number' : 'Send code'}
                </button>
                {sent && (
                  <>
                    <button type="button" onClick={() => { setSent(false); setError(''); setSuccess(''); }} className="text-xs font-medium text-neutral-500 hover:text-neutral-900">Change number</button>
                    <button type="button" disabled={busy || cooldown > 0} onClick={() => void sendCode(pendingPhone, true)} className="text-xs font-medium text-emerald-700 disabled:text-neutral-400">
                      {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
                    </button>
                  </>
                )}
              </div>
            </form>
          )}
          {user.phone && success && <p className="mt-2 text-xs text-emerald-700">{success}</p>}
          {!user.email && (
            <form onSubmit={linkEmail} className="mt-4 border-t border-neutral-200 pt-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-neutral-700">
                <Mail size={14} /> Add email sign-in to this account
              </div>
              <div className="flex gap-2">
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Email address"
                  required
                  className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400"
                />
                <button type="submit" disabled={busy} className="rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  Link email
                </button>
              </div>
              {emailMessage && <p className="mt-2 text-xs text-emerald-700">{emailMessage}</p>}
            </form>
          )}
          {user.email && (
            <div className="mt-4 border-t border-neutral-200 pt-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-700">
                <Mail size={14} /> Email sign-in
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {user.email}{user.email_confirmed_at ? ' · verified' : ' · confirmation pending'}
              </p>
              {user.email_confirmed_at && (
                <form onSubmit={setAccountPassword} className="mt-3 flex gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={6}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Set or change password"
                    required
                    className="min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400"
                  />
                  <button type="submit" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                    <KeyRound size={13} /> Save
                  </button>
                </form>
              )}
              {passwordMessage && <p className="mt-2 text-xs text-emerald-700">{passwordMessage}</p>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
