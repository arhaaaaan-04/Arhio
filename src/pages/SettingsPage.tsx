import { useEffect, useState } from 'react';
import { Bell, EyeOff, Lock, ShieldCheck, ChevronRight, Fingerprint } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import type { ReactNode } from 'react';

const PIN_HASH_KEY = 'arhio.appLock.pinHash';
const LOCK_ENABLED_KEY = 'arhio.appLock.enabled';
const LOCK_TIMEOUT_KEY = 'arhio.appLock.timeoutMs';
const BIOMETRIC_KEY = 'arhio.appLock.biometricCredentialId';
const HIDE_NOTIFICATION_KEY = 'arhio.notifications.hideContent';
const NOTIFICATION_KEY = 'arhio.notifications.enabled';

const LOCK_OPTIONS = [
  { label: 'Immediately', value: 0 },
  { label: 'After 1 minute', value: 60_000 },
  { label: 'After 5 minutes', value: 300_000 },
  { label: 'After 15 minutes', value: 900_000 },
];

function b64u(bytes: ArrayBuffer | Uint8Array) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64u(value: string) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function hashPin(pin: string) {
  const data = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function isAppLockEnabled() {
  return localStorage.getItem(LOCK_ENABLED_KEY) === 'true';
}

export async function isPinValid(pin: string) {
  const stored = localStorage.getItem(PIN_HASH_KEY);
  return !!stored && (await hashPin(pin)) === stored;
}

async function canUseBiometrics() {
  return 'credentials' in navigator && 'PublicKeyCredential' in window &&
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function' &&
    await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

async function registerBiometric() {
  if (!(await canUseBiometrics())) throw new Error('Biometric unlock is not available on this device/browser.');
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Arhio', id: location.hostname },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: 'Arhio app lock',
        displayName: 'Arhio app lock',
      },
      pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'discouraged',
      },
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null;

  if (!credential) throw new Error('Biometric setup was cancelled.');
  localStorage.setItem(BIOMETRIC_KEY, b64u(credential.rawId));
}

async function unlockWithBiometric() {
  const id = localStorage.getItem(BIOMETRIC_KEY);
  if (!id || !(await canUseBiometrics())) return false;

  const credential = await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ id: fromB64u(id), type: 'public-key' }],
      userVerification: 'required',
      timeout: 60_000,
    },
  });

  return !!credential;
}

export function AppLockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  useEffect(() => {
    setLocked(localStorage.getItem(LOCK_ENABLED_KEY) === 'true');
    canUseBiometrics().then(setBiometricAvailable).catch(() => setBiometricAvailable(false));

    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && localStorage.getItem(LOCK_ENABLED_KEY) === 'true') {
        hiddenAt = Date.now();
        if (Number(localStorage.getItem(LOCK_TIMEOUT_KEY) || '0') === 0) {
          setLocked(true);
          setPin('');
        }
      } else if (document.visibilityState === 'visible' && hiddenAt) {
        const timeout = Number(localStorage.getItem(LOCK_TIMEOUT_KEY) || '0');
        if (timeout === 0 || Date.now() - hiddenAt >= timeout) {
          setLocked(localStorage.getItem(LOCK_ENABLED_KEY) === 'true');
          setPin('');
        }
        hiddenAt = 0;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  async function unlock() {
    if (await isPinValid(pin)) {
      setLocked(false);
      setPin('');
      setError('');
    } else {
      setError('Incorrect PIN.');
      setPin('');
    }
  }

  async function biometricUnlock() {
    try {
      if (await unlockWithBiometric()) {
        setLocked(false);
        setError('');
      } else {
        setError('Biometric unlock is unavailable.');
      }
    } catch {
      setError('Biometric verification was cancelled or failed.');
    }
  }

  if (!locked) return <>{children}</>;

  return (
    <main className="min-h-screen bg-white px-6 py-10 text-neutral-900">
      <div className="mx-auto flex min-h-[80vh] max-w-sm flex-col items-center justify-center text-center">
        <div className="mb-5 rounded-2xl bg-neutral-100 p-4"><Lock size={30} /></div>
        <h1 className="text-2xl font-bold">Arhio is locked</h1>
        <p className="mt-2 text-sm text-neutral-500">Enter your app PIN to continue.</p>
        <input autoFocus inputMode="numeric" type="password" maxLength={6} value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => e.key === 'Enter' && unlock()}
          className="mt-6 w-full rounded-xl border border-neutral-200 px-4 py-3 text-center text-xl tracking-[0.5em] outline-none focus:border-neutral-400"
          aria-label="Arhio app PIN" />
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        <button onClick={unlock} className="mt-4 w-full rounded-xl bg-neutral-900 px-4 py-3 font-semibold text-white">Unlock Arhio</button>
        {biometricAvailable && localStorage.getItem(BIOMETRIC_KEY) && (
          <button onClick={biometricUnlock} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 px-4 py-3 font-semibold">
            <Fingerprint size={19} /> Unlock with biometrics
          </button>
        )}
      </div>
    </main>
  );
}

export async function enableAppLock(pin: string) {
  localStorage.setItem(PIN_HASH_KEY, await hashPin(pin));
  localStorage.setItem(LOCK_ENABLED_KEY, 'true');
  if (!localStorage.getItem(LOCK_TIMEOUT_KEY)) localStorage.setItem(LOCK_TIMEOUT_KEY, '0');
}

export function disableAppLock() {
  localStorage.removeItem(PIN_HASH_KEY);
  localStorage.removeItem(LOCK_ENABLED_KEY);
  localStorage.removeItem(BIOMETRIC_KEY);
}

export function SettingsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [notifications, setNotifications] = useState(localStorage.getItem(NOTIFICATION_KEY) !== 'false');
  const [hideContent, setHideContent] = useState(localStorage.getItem(HIDE_NOTIFICATION_KEY) === 'true');
  const [appLock, setAppLock] = useState(localStorage.getItem(LOCK_ENABLED_KEY) === 'true');
  const [timeoutMs, setTimeoutMs] = useState(Number(localStorage.getItem(LOCK_TIMEOUT_KEY) || '0'));
  const [biometric, setBiometric] = useState(!!localStorage.getItem(BIOMETRIC_KEY));
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [changeMode, setChangeMode] = useState(false);
  const [bioError, setBioError] = useState('');

  async function toggleNotifications(value: boolean) {
    setPinError('');
    if (value && 'Notification' in window) {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setNotifications(false);
        localStorage.setItem(NOTIFICATION_KEY, 'false');
        return;
      }
    }

    setNotifications(value);
    localStorage.setItem(NOTIFICATION_KEY, String(value));

    if (user) {
      try {
        const { syncPushSubscription } = await import('@/lib/notificationService');
        await syncPushSubscription(user.id);
      } catch (e) {
        setPinError(e instanceof Error ? e.message : 'Could not configure notifications.');
      }
    }
  }

  async function savePin() {
    setPinError('');
    if (!/^\d{4,6}$/.test(pin)) return setPinError('Use a 4–6 digit PIN.');
    if (pin !== pinConfirm) return setPinError('PINs do not match.');
    await enableAppLock(pin);
    setAppLock(true);
    setPin('');
    setPinConfirm('');
  }

  async function submitChangePin() {
    setPinError('');
    if (!(await isPinValid(currentPin))) return setPinError('Current PIN is incorrect.');
    if (!/^\d{4,6}$/.test(pin)) return setPinError('New PIN must be 4–6 digits.');
    if (pin !== pinConfirm) return setPinError('New PINs do not match.');
    await enableAppLock(pin);
    setPin('');
    setPinConfirm('');
    setCurrentPin('');
    setChangeMode(false);
  }

  async function setHideContentState(next: boolean) {
    setHideContent(next);
    localStorage.setItem(HIDE_NOTIFICATION_KEY, String(next));
    if (user) {
      try {
        const { syncPushPreferences } = await import('@/lib/notificationService');
        await syncPushPreferences(user.id);
      } catch (e) {
        setPinError(e instanceof Error ? e.message : 'Could not update notification privacy.');
      }
    }
  }

  async function enableBiometric() {
    setBioError('');
    try {
      await registerBiometric();
      setBiometric(true);
    } catch (e) {
      setBioError(e instanceof Error ? e.message : 'Biometric setup failed.');
    }
  }

  function disableBiometric() {
    localStorage.removeItem(BIOMETRIC_KEY);
    setBiometric(false);
  }

  function updateTimeout(value: number) {
    setTimeoutMs(value);
    localStorage.setItem(LOCK_TIMEOUT_KEY, String(value));
  }

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="mt-1 text-sm text-neutral-500">Privacy, notifications and security.</p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-neutral-200">
        <div className="border-b border-neutral-100 p-5">
          <div className="flex items-start gap-3">
            <Bell className="mt-0.5 text-neutral-700" size={20} />
            <div className="flex-1">
              <p className="font-semibold">Notifications</p>
              <p className="mt-1 text-sm text-neutral-500">Allow Arhio to send notifications, including when the PWA is in the background.</p>
            </div>
            <button onClick={() => toggleNotifications(!notifications)} className={`h-6 w-11 rounded-full p-1 transition ${notifications ? 'bg-emerald-500' : 'bg-neutral-300'}`} aria-label="Toggle notifications">
              <span className={`block h-4 w-4 rounded-full bg-white transition ${notifications ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-start gap-3">
            <EyeOff className="mt-0.5 text-neutral-700" size={20} />
            <div className="flex-1">
              <p className="font-semibold">Hide notification content</p>
              <p className="mt-1 text-sm text-neutral-500">Background notifications show only a generic Arhio message when enabled.</p>
            </div>
            <button onClick={() => setHideContentState(!hideContent)} disabled={!notifications}
              className={`h-6 w-11 rounded-full p-1 transition disabled:opacity-40 ${hideContent ? 'bg-emerald-500' : 'bg-neutral-300'}`} aria-label="Toggle hidden notification content">
              <span className={`block h-4 w-4 rounded-full bg-white transition ${hideContent ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      <section className="mt-6 overflow-hidden rounded-2xl border border-neutral-200">
        <div className="p-5">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 text-neutral-700" size={20} />
            <div className="flex-1">
              <p className="font-semibold">App Lock</p>
              <p className="mt-1 text-sm text-neutral-500">A separate PIN protects Arhio without signing you out.</p>
            </div>
            <button onClick={() => { if (appLock) { disableAppLock(); setAppLock(false); } }}
              className={`h-6 w-11 rounded-full p-1 transition ${appLock ? 'bg-emerald-500' : 'bg-neutral-300'}`} aria-label="Toggle app lock">
              <span className={`block h-4 w-4 rounded-full bg-white transition ${appLock ? 'translate-x-5' : ''}`} />
            </button>
          </div>

          {!appLock && (
            <div className="mt-5 space-y-3">
              <input inputMode="numeric" type="password" maxLength={6} placeholder="Create PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-neutral-200 px-4 py-3 outline-none" />
              <input inputMode="numeric" type="password" maxLength={6} placeholder="Confirm PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-neutral-200 px-4 py-3 outline-none" />
              <button onClick={savePin} className="w-full rounded-xl bg-neutral-900 px-4 py-3 font-semibold text-white">Enable App Lock</button>
            </div>
          )}

          {appLock && (
            <div className="mt-5 space-y-4">
              <div>
                <label className="text-sm font-semibold">Lock when leaving Arhio</label>
                <select value={timeoutMs} onChange={(e) => updateTimeout(Number(e.target.value))} className="mt-2 w-full rounded-xl border border-neutral-200 bg-white px-4 py-3">
                  {LOCK_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>

              {!changeMode ? (
                <button onClick={() => setChangeMode(true)} className="rounded-xl border border-neutral-200 px-4 py-2 text-sm font-semibold">Change PIN</button>
              ) : (
                <div className="space-y-3 rounded-xl bg-neutral-50 p-4">
                  <input inputMode="numeric" type="password" maxLength={6} placeholder="Current PIN" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-neutral-200 px-4 py-3 outline-none" />
                  <input inputMode="numeric" type="password" maxLength={6} placeholder="New PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-neutral-200 px-4 py-3 outline-none" />
                  <input inputMode="numeric" type="password" maxLength={6} placeholder="Confirm new PIN" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))} className="w-full rounded-xl border border-neutral-200 px-4 py-3 outline-none" />
                  <div className="flex gap-2">
                    <button onClick={submitChangePin} className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white">Save new PIN</button>
                    <button onClick={() => { setChangeMode(false); setCurrentPin(''); setPin(''); setPinConfirm(''); }} className="rounded-xl border border-neutral-200 px-4 py-2 text-sm font-semibold">Cancel</button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-neutral-200 p-4">
                <div className="flex items-start gap-3">
                  <Fingerprint size={19} className="mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">Biometric unlock</p>
                    <p className="mt-1 text-sm text-neutral-500">Use a supported fingerprint, face, or platform authenticator.</p>
                  </div>
                </div>
                {biometric ? (
                  <button onClick={disableBiometric} className="mt-3 rounded-xl border border-neutral-200 px-4 py-2 text-sm font-semibold">Disable biometrics</button>
                ) : (
                  <button onClick={enableBiometric} className="mt-3 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white">Enable biometrics</button>
                )}
                {bioError && <p className="mt-2 text-sm text-red-600">{bioError}</p>}
              </div>
            </div>
          )}
          {pinError && <p className="mt-3 text-sm text-red-600">{pinError}</p>}
        </div>
      </section>

      <section className="mt-6 rounded-2xl border border-neutral-200">
        <button onClick={() => navigate('/contact')} className="flex w-full items-center gap-3 p-5 text-left">
          <ShieldCheck size={20} />
          <span className="flex-1"><span className="block font-semibold">Contact Arhio Support</span><span className="text-sm text-neutral-500">Report bugs, ask for help or suggest a feature.</span></span>
          <ChevronRight size={18} className="text-neutral-400" />
        </button>
      </section>

      <p className="mt-6 text-xs text-neutral-400">Notification previews are also affected by your device's lock-screen privacy settings.</p>
    </div>
  );
}