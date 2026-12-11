import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { isPushEndpoint, readDeliveryConfig } from './delivery-config.ts';
import { HttpError } from './http.ts';

const endpoint = z.string().max(2048).refine(isPushEndpoint);
const subscription = z.strictObject({
  endpoint,
  keys: z.strictObject({
    p256dh: z.string().regex(/^[\w-]{87}$/),
    auth: z.string().regex(/^[\w-]{22}$/),
  }),
});
const endpointHash = (value: string) => createHash('sha256').update(value).digest('hex');
const preferenceSelect = { pushReminders: true, emailReminders: true } as const;

export function createNotifications(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const notifications = Router();
  const push = Router();
  const config = readDeliveryConfig(process.env);
  const capabilities = (userId: string) => ({
    pushAvailable: !!config.push, emailAvailable: config.email?.REMINDER_EMAIL_USER_ID === userId,
  });

  notifications.get('/preferences', async (request, response) => {
    const { userId } = await requireUser(request);
    const preferences = await db.userSettings.findUniqueOrThrow({ where: { userId }, select: preferenceSelect });
    response.json({ ...preferences, ...capabilities(userId) });
  });
  notifications.patch('/preferences', async (request, response) => {
    const { userId } = await requireUser(request);
    const data = z.strictObject({ pushReminders: z.boolean().optional(), emailReminders: z.boolean().optional() })
      .refine((value) => Object.keys(value).length > 0).parse(request.body);
    const available = capabilities(userId);
    if ((data.pushReminders && !available.pushAvailable) || (data.emailReminders && !available.emailAvailable)) {
      throw new HttpError(409, 'CHANNEL_UNAVAILABLE');
    }
    const preferences = await db.userSettings.update({ where: { userId }, data, select: preferenceSelect });
    response.json({ ...preferences, ...available });
  });

  notifications.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const { before } = z.object({ before: z.uuid().optional() }).parse(request.query);
    const cursor = before ? await db.notification.findFirst({
      where: { id: before, userId }, select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) throw new HttpError(404, 'NOT_FOUND');
    const [items, unread] = await Promise.all([
      db.notification.findMany({
        where: {
          userId,
          ...(cursor && { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 51,
        select: {
          id: true, eventId: true, startsAt: true, title: true, offsetMinutes: true, readAt: true, createdAt: true,
          deliveries: { select: { channel: true, state: true, attempts: true } },
        },
      }),
      db.notification.count({ where: { userId, readAt: null } }),
    ]);
    response.json({ items: items.slice(0, 50), unread, next: items.length > 50 ? items[49].id : null });
  });
  notifications.patch('/:id/read', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const result = await db.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    if (!result.count && !await db.notification.findFirst({ where: { id, userId }, select: { id: true } })) {
      throw new HttpError(404, 'NOT_FOUND');
    }
    response.status(204).end();
  });

  push.get('/key', async (request, response) => {
    await requireUser(request);
    response.json({ key: config.push?.VAPID_PUBLIC_KEY ?? null });
  });
  push.post('/subscriptions', async (request, response) => {
    const { userId } = await requireUser(request);
    if (!config.push) throw new HttpError(409, 'CHANNEL_UNAVAILABLE');
    const { endpoint, keys } = subscription.parse(request.body);
    const hash = endpointHash(endpoint);
    await db.$transaction(async (tx) => {
      const existing = await tx.pushSubscription.findUnique({ where: { endpointHash: hash } });
      if (existing?.userId !== undefined && existing.userId !== userId) throw new HttpError(409, 'CONFLICT');
      if (existing) await tx.pushSubscription.update({ where: { id: existing.id }, data: keys });
      else {
        if (await tx.pushSubscription.count({ where: { userId } }) >= 10) throw new HttpError(409, 'SUBSCRIPTION_LIMIT');
        await tx.pushSubscription.create({ data: { userId, endpoint, endpointHash: hash, ...keys } });
      }
      await tx.userSettings.update({ where: { userId }, data: { pushReminders: true } });
    });
    response.status(204).end();
  });
  push.delete('/subscriptions', async (request, response) => {
    const { userId } = await requireUser(request);
    const value = z.strictObject({ endpoint }).parse(request.body);
    await db.pushSubscription.deleteMany({ where: { userId, endpointHash: endpointHash(value.endpoint) } });
    response.status(204).end();
  });

  return { notifications, push };
}
