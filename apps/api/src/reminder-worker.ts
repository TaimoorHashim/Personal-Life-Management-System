import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@lifeos/db';
import type { DeliveryConfig } from './delivery-config.ts';

const retryLimit = 5;
const leaseMs = 60_000;
const graceMs = 60 * 60_000;
const transaction = { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted };
type Context = { id: string; title: string; email: string; startsAt: Date };
type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Result = { outcome: string; retry?: boolean; providerId?: string; expired?: boolean };
export type Send = (channel: 'EMAIL' | 'PUSH', context: Context, subscription?: Subscription) => Promise<Result>;

export async function publishReminders(db: PrismaClient, config: DeliveryConfig, now = new Date()) {
  const ready = await db.reminder.findMany({
    where: { processedAt: null, dueAt: { lte: now } },
    take: 100, orderBy: { dueAt: 'asc' },
    select: { id: true, occurrence: { select: { eventId: true } } },
  });
  const stats = { scanned: ready.length, published: 0, queued: 0 };
  for (const candidate of ready) {
    const result = await db.$transaction(async (tx) => {
      // Event edits and reminder publication take the same row lock first.
      await tx.$queryRaw`SELECT id FROM Event WHERE id = ${candidate.occurrence.eventId} FOR UPDATE`;
      const reminder = await tx.reminder.findUnique({
        where: { id: candidate.id },
        include: { occurrence: { include: { event: { include: { user: { include: { settings: true } } } } } } },
      });
      if (!reminder || reminder.processedAt) return;
      const { occurrence } = reminder;
      const { event } = occurrence;
      await tx.reminder.update({ where: { id: reminder.id }, data: { processedAt: now } });
      if (event.deletedAt || occurrence.completedAt || event.revision !== occurrence.revision ||
        occurrence.endsAt.getTime() + graceMs < now.getTime()) return;
      const { userId } = reminder;
      const key = { eventId: event.id, startsAt: occurrence.startsAt, offsetMinutes: reminder.offsetMinutes };
      const { count } = await tx.notification.createMany({
        data: { ...key, userId, title: event.title, createdAt: now }, skipDuplicates: true,
      });
      if (!count) return;
      const notification = await tx.notification.findUniqueOrThrow({ where: { eventId_startsAt_offsetMinutes: key } });
      const common = { userId, notificationId: notification.id, availableAt: now };
      const deliveries: Prisma.NotificationDeliveryCreateManyInput[] = [];
      if (config.email?.REMINDER_EMAIL_USER_ID === userId && event.user.settings?.emailReminders) {
        deliveries.push({ ...common, channel: 'EMAIL', destination: userId });
      }
      if (config.push && event.user.settings?.pushReminders) {
        const subscriptions = await tx.pushSubscription.findMany({ where: { userId }, take: 10, select: { id: true } });
        deliveries.push(...subscriptions.map(({ id }) => ({ ...common, channel: 'PUSH' as const, destination: id })));
      }
      if (deliveries.length) await tx.notificationDelivery.createMany({ data: deliveries });
      return deliveries.length;
    }, transaction);
    if (result !== undefined) {
      stats.published++;
      stats.queued += result;
    }
  }
  return stats;
}

function readyAt(now: Date): Prisma.NotificationDeliveryWhereInput {
  return { OR: [{ state: 'PENDING', availableAt: { lte: now } }, { state: 'PROCESSING', leaseUntil: { lte: now } }] };
}

export async function processDeliveries(db: PrismaClient, config: DeliveryConfig, send: Send, now = new Date()) {
  const candidates = await db.notificationDelivery.findMany({ where: readyAt(now), take: 20, orderBy: { availableAt: 'asc' } });
  const stats = { scanned: candidates.length, claimed: 0, recovered: 0, sent: 0, retried: 0, failed: 0, cancelled: 0, fenced: 0 };
  for (const candidate of candidates) {
    const startedAt = new Date(Math.max(Date.now(), now.getTime()));
    const leaseToken = randomUUID();
    const number = candidate.attempts + 1;
    const claimed = await db.$transaction(async (tx) => {
      const match = { id: candidate.id, attempts: candidate.attempts, ...readyAt(startedAt) };
      const terminal = candidate.attempts >= retryLimit;
      const { count } = await tx.notificationDelivery.updateMany({
        where: match,
        data: terminal ? { state: 'FAILED', lastOutcome: 'LEASE_EXPIRED', leaseUntil: null, leaseToken: null }
          : { state: 'PROCESSING', attempts: number, leaseToken, leaseUntil: new Date(startedAt.getTime() + leaseMs) },
      });
      if (!count) return 'skipped';
      if (candidate.state === 'PROCESSING') await tx.deliveryAttempt.updateMany({
        where: { deliveryId: candidate.id, number: candidate.attempts, endedAt: null },
        data: { endedAt: startedAt, outcome: 'LEASE_EXPIRED' },
      });
      if (terminal) return 'exhausted';
      await tx.deliveryAttempt.create({ data: { deliveryId: candidate.id, number, startedAt } });
      return 'claimed';
    }, transaction);
    if (claimed === 'skipped') continue;
    if (claimed === 'exhausted') {
      stats.failed++;
      continue;
    }
    stats.claimed++;
    if (candidate.state === 'PROCESSING') stats.recovered++;
    const notification = await db.notification.findUniqueOrThrow({
      where: { id: candidate.notificationId }, include: { user: { include: { settings: true } } },
    });
    const event = await db.event.findFirst({
      where: { id: notification.eventId, userId: candidate.userId, deletedAt: null }, select: { id: true, revision: true, offsets: true },
    });
    const occurrence = event && await db.eventOccurrence.findUnique({
      where: { eventId_revision_startsAt: { eventId: event.id, revision: event.revision, startsAt: notification.startsAt } },
    });
    const eligible = event && occurrence && !occurrence.completedAt && occurrence.endsAt.getTime() + graceMs >= startedAt.getTime() &&
      Array.isArray(event.offsets) && event.offsets.includes(notification.offsetMinutes);
    const subscription = candidate.channel === 'PUSH' && config.push && notification.user.settings?.pushReminders
      ? await db.pushSubscription.findFirst({ where: { id: candidate.destination, userId: candidate.userId } }) : null;
    const emailAllowed = candidate.channel === 'EMAIL' && config.email?.REMINDER_EMAIL_USER_ID === candidate.userId &&
      notification.user.settings?.emailReminders;
    let result: Result = { outcome: 'CANCELLED' };
    if (eligible && (subscription || emailAllowed)) {
      try {
        result = await send(candidate.channel, {
          id: candidate.id, title: notification.title, email: notification.user.email, startsAt: notification.startsAt,
        }, subscription ?? undefined);
      } catch {
        result = { outcome: 'TRANSPORT_ERROR', retry: true };
      }
    }
    const finished = new Date(Math.max(Date.now(), startedAt.getTime()));
    const state = await db.$transaction(async (tx) => {
      const retry = result.outcome !== 'ACCEPTED' && result.outcome !== 'CANCELLED' && result.retry && number < retryLimit;
      const state = result.outcome === 'ACCEPTED' ? 'SENT' : result.outcome === 'CANCELLED' ? 'CANCELLED' : retry ? 'PENDING' : 'FAILED';
      const { count } = await tx.notificationDelivery.updateMany({
        where: { id: candidate.id, leaseToken },
        data: {
          state, lastOutcome: result.outcome, providerId: result.providerId?.slice(0, 200),
          leaseToken: null, leaseUntil: null,
          availableAt: retry ? new Date(finished.getTime() + 30_000 * 2 ** (number - 1) + Math.floor(Math.random() * 5000)) : finished,
        },
      });
      if (!count) return;
      await tx.deliveryAttempt.update({
        where: { deliveryId_number: { deliveryId: candidate.id, number } },
        data: { endedAt: finished, outcome: result.outcome },
      });
      if (result.expired && subscription) await tx.pushSubscription.deleteMany({
        where: { id: subscription.id, userId: candidate.userId, updatedAt: subscription.updatedAt },
      });
      return state;
    }, transaction);
    switch (state) {
      case 'SENT': stats.sent++; break;
      case 'PENDING': stats.retried++; break;
      case 'FAILED': stats.failed++; break;
      case 'CANCELLED': stats.cancelled++; break;
      default: stats.fenced++;
    }
  }
  return stats;
}
