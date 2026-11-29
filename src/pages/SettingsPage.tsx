import { useEffect, useState } from 'react';
import { Bell, BellOff, EyeOff, Lock, ShieldCheck, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';

const PIN_HASH_KEY = 'arhio.appLock.pinHash';
const LOCK_ENABLED_KEY = 'arhio.appLock.enabled';
const HIDE_NOTIFICATION_KEY = 'arhio.notifications.hideContent';
const NOTIFICATION_KEY = 'arhio.notifications.enabled';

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

export function AppLockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setLocked(localStorage.getItem(LOCK_ENABLED_KEY) === 'true');
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && localStorage.getItem(LOCK_ENABLED_KEY) === 'true') {
        setLocked(true);
        setPin('');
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

  if (!locked) return <>{children}</>;

  return (
    <main className="min-h-screen bg-white px-6 py-10 text-neutral-900">
      <div className="mx-auto flex min-h-[80vh] max-w-sm flex-col items-center justify-center text-center">
        <div className="mb-5 rounded-2xl bg-neutral-100 p-4"><Lock size={30} /></div>
        <h1 className="text-2xl font-bold">Arhio is locked</h1>
        <p className="mt-2 text-sm text-neutral-500">Enter your app PIN to continue.</p>
        <input
          autoFocus
          inputMode="numeric"
          type="password"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => e.key === 'Enter' && unlock()}
          className="mt-6 w-full rounded-xl border border-neutral-200 px-4 py-3 text-center text-xl tracking-[0.5em] outline-none focus:border-neutral-400"
          aria-label="Arhio app PIN"
        />
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        <button onClick={unlock} className="mt-4 w-full rounded-xl bg-neutral-900 px-4 py-3 font-semibold text-white">
          Unlock Arhio
        </button>
      </div>
    </main>
  );
}

export async function enableAppLock(pin: string) {
  localStorage.setItem(PIN_HASH_KEY, await hashPin(pin));
  localStorage.setItem(LOCK_ENABLED_KEY, 'true');
}

export function disableAppLock() {
  localStorage.removeItem(PIN_HASH_KEY);
  localStorage.removeItem(LOCK_ENABLED_KEY);
}

export function SettingsPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState(localStorage.getItem(NOTIFICATION_KEY) !== 'false');
  const [hideContent, setHideContent] = useState(localStorage.getItem(HIDE_NOTIFICATION_KEY) === 'true');
  const [appLock, setAppLock] = useState(localStorage.getItem(LOCK_ENABLED_KEY) === 'true');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');

  async function toggleNotifications(value: boolean) {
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

  async function changePin() {
    setPinError('');
    if (!(await isPinValid(pin))) return setPinError('Current PIN is incorrect.');
    setPin('');
    setPinConfirm('');
    setPinError('Enter the new PIN below.');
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
              <p className="mt-1 text-sm text-neutral-500">Allow Arhio to send notifications.</p>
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
              <p className="mt-1 text-sm text-neutral-500">Show a generic Arhio notification instead of the sender and message preview.</p>
            </div>
            <button
              onClick={() => {
                const next = !hideContent;
                setHideContent(next);
                localStorage.setItem(HIDE_NOTIFICATION_KEY, String(next));
              }}
              disabled={!notifications}
              className={`h-6 w-11 rounded-full p-1 transition disabled:opacity-40 ${hideContent ? 'bg-emerald-500' : 'bg-neutral-300'}`}
              aria-label="Toggle hidden notification content"
            >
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
              <p className="mt-1 text-sm text-neutral-500">Protect Arhio with a separate 4–6 digit PIN. It does not sign you out.</p>
            </div>
            <button
              onClick={() => {
                if (appLock) {
                  disableAppLock();
                  setAppLock(false);
                }
              }}
              className={`h-6 w-11 rounded-full p-1 transition ${appLock ? 'bg-emerald-500' : 'bg-neutral-300'}`}
              aria-label="Toggle app lock"
            >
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
            <button onClick={changePin} className="mt-4 rounded-xl border border-neutral-200 px-4 py-2 text-sm font-semibold">
              Change PIN
            </button>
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
