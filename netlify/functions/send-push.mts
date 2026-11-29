import webpush from 'web-push';

type PushSubscriptionRow = {
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  hide_content: boolean;
};

type Payload = {
  title?: string;
  body?: string;
  url?: string;
  subscriptions: PushSubscriptionRow[];
};

export default async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const secret = Netlify.env.get('ARHIO_PUSH_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-arhio-webhook-secret') !== secret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const payload = await req.json() as Payload;
  const vapidPublic = Netlify.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Netlify.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Netlify.env.get('VAPID_SUBJECT') || 'mailto:khanarhaan19512@gmail.com';

  if (!vapidPublic || !vapidPrivate) {
    return Response.json({ error: 'Push service is not configured.' }, { status: 500 });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const results = await Promise.allSettled(
    payload.subscriptions.filter((s) => s.enabled).map(async (s) => {
      const body = s.hide_content ? 'You have a new notification.' : (payload.body || 'You have a new notification.');
      await webpush.sendNotification({
        endpoint: s.endpoint,
        keys: { p256dh: s.p256dh, auth: s.auth },
      }, JSON.stringify({
        title: payload.title || 'Arhio',
        body,
        url: payload.url || '/',
        tag: 'arhio-notification',
      }));
    }),
  );

  return Response.json({
    sent: results.filter((result) => result.status === 'fulfilled').length,
    failed: results.filter((result) => result.status === 'rejected').length,
  });
};