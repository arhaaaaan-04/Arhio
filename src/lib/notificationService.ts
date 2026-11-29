import { supabase } from '@/lib/supabase';

const ENABLED = 'arhio.notifications.enabled';
const HIDE = 'arhio.notifications.hideContent';

export async function requestArhioNotifications() {
  if (!('Notification' in window)) return false;
  const permission = await Notification.requestPermission();
  if (permission === 'granted') {
    localStorage.setItem(ENABLED, 'true');
    return true;
  }
  localStorage.setItem(ENABLED, 'false');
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
          body = data?.username ? `${data.username} sent you a ${n.type ?? 'notification'}.` : 'You have a new notification.';
        }
        showArhioNotification('Arhio', body);
      },
    )
    .subscribe();
  return channel;
}
