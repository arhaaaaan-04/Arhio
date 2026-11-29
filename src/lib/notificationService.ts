import { supabase } from '@/lib/supabase';

const ENABLED = 'arhio.notifications.enabled';
const HIDE = 'arhio.notifications.hideContent';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

async function getPushRegistration() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

export async function syncPushSubscription(userId: string) {
  const registration = await getPushRegistration();
  if (!registration) return null;

  const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!publicKey) throw new Error('Arhio push notifications are not configured yet.');

  let subscription = await registration.pushManager.getSubscription();

  if (localStorage.getItem(ENABLED) === 'false') {
    if (subscription) await subscription.unsubscribe();
    await supabase.from('push_subscriptions').delete().eq('user_id', userId);
    return null;
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = subscription.toJSON();
  const keys = json.keys;
  if (!json.endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error('Arhio could not create a push subscription.');
  }

  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: json.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    enabled: true,
    hide_content: localStorage.getItem(HIDE) === 'true',
    updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' });

  if (error) throw error;
  return subscription;
}

export async function syncPushPreferences(userId: string) {
  if (localStorage.getItem(ENABLED) === 'false') {
    await syncPushSubscription(userId);
    return;
  }

  await supabase.from('push_subscriptions').update({
    enabled: true,
    hide_content: localStorage.getItem(HIDE) === 'true',
    updated_at: new Date().toISOString(),
  }).eq('user_id', userId);

  await syncPushSubscription(userId);
}

export async function requestArhioNotifications(userId?: string) {
  if (!('Notification' in window)) return false;
  const permission = await Notification.requestPermission();

  if (permission === 'granted') {
    localStorage.setItem(ENABLED, 'true');
    if (userId) await syncPushSubscription(userId);
    return true;
  }

  localStorage.setItem(ENABLED, 'false');
  if (userId) await syncPushSubscription(userId);
  return false;
}

export function showArhioNotification(title: string, body: string) {
  if (localStorage.getItem(ENABLED) === 'false') return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const hidden = localStorage.getItem(HIDE) === 'true';
  const notification = new Notification('Arhio', {
    body: hidden ? 'You have a new notification.' : body,
    tag: 'arhio-notification',
  });

  notification.onclick = () => {
    window.focus();
    notification.close();
  };
}

export function subscribeToArhioNotifications(userId: string) {
  const channel = supabase
    .channel(`arhio-notifications-${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      async (payload) => {
        const n = payload.new as { actor_id?: string; type?: string };
        let body = 'You have a new notification.';

        if (localStorage.getItem(HIDE) !== 'true' && n.actor_id) {
          const { data } = await supabase.from('profiles').select('username').eq('id', n.actor_id).maybeSingle();
          body = data?.username ? `${data.username} sent you a ${n.type ?? 'notification'}.` : body;
        }

        showArhioNotification('Arhio', body);
      },
    )
    .subscribe();

  return channel;
}