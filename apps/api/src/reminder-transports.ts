import webPush from 'web-push';
import { isPushEndpoint, type DeliveryConfig } from './delivery-config.ts';
import type { Send } from './reminder-worker.ts';

export function createSender(config: DeliveryConfig, origin: string): Send {
  return async (channel, context, subscription) => {
    if (channel === 'EMAIL' && config.email) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
        headers: {
          Authorization: 'Bearer ' + config.email.RESEND_API_KEY,
          'Content-Type': 'application/json',
          'Idempotency-Key': context.id,
        },
        body: JSON.stringify({
          from: config.email.REMINDER_EMAIL_FROM, to: [context.email],
          subject: 'LifeOS event reminder',
          text: 'Open LifeOS to view your scheduled event: ' + origin + '/notifications',
        }),
      });
      if (response.ok) {
        const data = await response.json() as { id?: string };
        return { outcome: 'ACCEPTED', providerId: data.id };
      }
      return { outcome: 'EMAIL_HTTP_' + response.status, retry: response.status === 429 || response.status === 409 || response.status >= 500 };
    }
    if (channel === 'PUSH' && config.push && subscription && isPushEndpoint(subscription.endpoint)) {
      try {
        await webPush.sendNotification({
          endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, JSON.stringify({ tag: context.id, path: '/notifications' }), {
          TTL: 300, topic: context.id.replaceAll('-', '').slice(0, 32), timeout: 12_000,
          vapidDetails: {
            subject: config.push.VAPID_SUBJECT, publicKey: config.push.VAPID_PUBLIC_KEY, privateKey: config.push.VAPID_PRIVATE_KEY,
          },
        });
        return { outcome: 'ACCEPTED' };
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        return {
          outcome: status ? 'PUSH_HTTP_' + status : 'TRANSPORT_ERROR',
          retry: !status || status === 429 || status >= 500,
          expired: status === 404 || status === 410,
        };
      }
    }
    return { outcome: 'CANCELLED' };
  };
}
