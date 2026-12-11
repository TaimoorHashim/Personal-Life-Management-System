import { z } from 'zod';

export function readDeliveryConfig(env: NodeJS.ProcessEnv) {
  const push = z.object({
    VAPID_PUBLIC_KEY: z.string().regex(/^[\w-]{87}$/),
    VAPID_PRIVATE_KEY: z.string().regex(/^[\w-]{43}$/),
    VAPID_SUBJECT: z.string().regex(/^(mailto:|https:\/\/).+/),
  }).safeParse(env);
  const email = z.object({
    RESEND_API_KEY: z.string().min(1),
    REMINDER_EMAIL_FROM: z.string().min(1).max(200),
    REMINDER_EMAIL_USER_ID: z.uuid(),
  }).safeParse(env);
  return { push: push.success ? push.data : null, email: email.success ? email.data : null };
}
export type DeliveryConfig = ReturnType<typeof readDeliveryConfig>;

const pushHosts = new Set([
  'fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com',
  'wns2-db5p.notify.windows.com', 'wns2-par02p.notify.windows.com',
]);

export function isPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.username && !url.password &&
      !url.port && !url.hash && (pushHosts.has(url.hostname) || /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname));
  } catch {
    return false;
  }
}
