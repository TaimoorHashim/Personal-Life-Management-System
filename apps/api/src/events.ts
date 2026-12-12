import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { eventRange, expandOccurrences } from './event-dates.ts';
import { HttpError } from './http.ts';

const localDateTime = z.string().regex(/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const validLocalDateTime = localDateTime.refine((value) => {
  const [date, time] = value.split('T');
  return z.iso.date().safeParse(date).success && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
});
const eventInput = z.strictObject({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(4000),
  location: z.string().trim().max(200),
  categoryId: z.uuid().nullable(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  startLocal: validLocalDateTime,
  endLocal: validLocalDateTime,
  recurrence: z.enum(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
  repeatUntil: z.iso.date().nullable(),
  offsets: z.array(z.number().int().min(0).max(43_200)).max(12).transform((values) =>
    [...new Set(values)].sort((a, b) => a - b)),
});
const eventSelect = {
  id: true, title: true, description: true, location: true, categoryId: true,
  priority: true, startLocal: true, endLocal: true, timeZone: true,
  recurrence: true, repeatUntil: true, offsets: true,
} satisfies Prisma.EventSelect;

export async function readOccurrences(db: PrismaClient, userId: string, start: string, end: string, previewLimit?: number) {
  const settings = await db.userSettings.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } });
  const range = eventRange(start, end, settings.timeZone);
  const rows = await db.$queryRaw<Array<{ id: string; eventId: string; title: string; categoryId: string | null;
    startsAt: Date; endsAt: Date; completedAt: Date | null; priority: string }>>`
    SELECT o.id, e.id AS eventId, e.title, e.categoryId, o.startsAt, o.endsAt, o.completedAt, e.priority
    FROM EventOccurrence o JOIN Event e ON e.id = o.eventId AND e.userId = o.userId AND e.revision = o.revision
    WHERE o.userId = ${userId} AND e.deletedAt IS NULL AND o.startsAt < ${range.end} AND o.endsAt > ${range.start}
    ORDER BY o.startsAt, o.id
    LIMIT ${previewLimit ?? 5001}
  `;
  if (rows.length > 5000) throw new HttpError(422, 'CALENDAR_RANGE_TOO_DENSE');
  return rows;
}

export function createEvents(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const router = Router();

  router.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const { before } = z.object({ before: z.uuid().optional() }).parse(request.query);
    const cursor = before ? await db.event.findFirst({
      where: { userId, id: before, deletedAt: null }, select: { id: true, createdAt: true },
    }) : null;
    if (before && !cursor) throw new HttpError(404, 'NOT_FOUND');
    const events = await db.event.findMany({
      where: {
        userId, deletedAt: null,
        ...(cursor && { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 51, select: eventSelect,
    });
    response.json({ events: events.slice(0, 50), next: events.length > 50 ? events[49].id : null });
  });

  router.get('/occurrences', async (request, response) => {
    const { userId } = await requireUser(request);
    const { start, end } = z.object({ start: z.iso.date(), end: z.iso.date() }).parse(request.query);
    response.json({ occurrences: await readOccurrences(db, userId, start, end) });
  });

  router.get('/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const event = await db.event.findFirst({ where: { id, userId, deletedAt: null }, select: eventSelect });
    if (!event) throw new HttpError(404, 'NOT_FOUND');
    response.json(event);
  });

  async function save(userId: string, input: z.infer<typeof eventInput>, id?: string) {
    return db.$transaction(async (tx) => {
      const existing = id ? await tx.event.findFirst({ where: { id, userId, deletedAt: null } }) : null;
      if (id && !existing) throw new HttpError(404, 'NOT_FOUND');
      const { categoryId } = input;
      if (categoryId && !await tx.calendarCategory.findUnique({ where: { userId_id: { userId, id: categoryId } } })) {
        throw new HttpError(404, 'NOT_FOUND');
      }
      const timeZone = existing?.timeZone ?? (await tx.userSettings.findUniqueOrThrow({ where: { userId } })).timeZone;
      const occurrences = expandOccurrences({ ...input, timeZone });
      const eventId = id ?? randomUUID();
      const data = { ...input, timeZone };
      const revision = (existing?.revision ?? 0) + 1;
      if (existing) {
        const { count } = await tx.event.updateMany({
          where: { id: eventId, userId, revision: existing.revision, deletedAt: null }, data: { ...data, revision },
        });
        if (!count) throw new HttpError(409, 'CONFLICT');
      } else {
        await tx.event.create({ data: { id: eventId, userId, ...data } });
      }
      const previous = existing ? await tx.eventOccurrence.findMany({
        where: { userId, eventId, revision: existing.revision, completedAt: { not: null } },
        select: { startsAt: true, completedAt: true },
      }) : [];
      const completions = new Map(previous.map((item) => [item.startsAt.getTime(), item.completedAt]));
      const rows = occurrences.map((item) => ({
        ...item, id: randomUUID(), userId, eventId, revision, completedAt: completions.get(item.startsAt.getTime()) ?? null,
      }));
      await tx.eventOccurrence.createMany({ data: rows });
      const now = Date.now();
      const jobs = rows.filter((item) => !item.completedAt && item.endsAt.getTime() > now).flatMap((item) =>
        input.offsets.map((offsetMinutes) => ({
          userId, occurrenceId: item.id, offsetMinutes, dueAt: new Date(item.startsAt.getTime() - offsetMinutes * 60_000),
        })),
      );
      if (jobs.length) await tx.reminder.createMany({ data: jobs });
      if (existing) await tx.reminder.deleteMany({
        where: { userId, processedAt: null, occurrence: { eventId, revision: existing.revision } },
      });
      return tx.event.findUniqueOrThrow({ where: { id: eventId }, select: eventSelect });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20_000 });
  }

  router.post('/', async (request, response) => {
    const { userId } = await requireUser(request);
    response.status(201).json(await save(userId, eventInput.parse(request.body)));
  });
  router.put('/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    response.json(await save(userId, eventInput.parse(request.body), z.uuid().parse(request.params.id)));
  });
  router.delete('/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const count = await db.$transaction(async (tx) => {
      const result = await tx.event.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() } });
      if (result.count) await tx.reminder.deleteMany({ where: { userId, processedAt: null, occurrence: { eventId: id } } });
      return result.count;
    });
    if (!count) throw new HttpError(404, 'NOT_FOUND');
    response.status(204).end();
  });

  router.patch('/occurrences/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const { completed } = z.strictObject({ completed: z.boolean() }).parse(request.body);
    const changed = await db.$executeRaw`
      UPDATE EventOccurrence o JOIN Event e ON e.id = o.eventId AND e.userId = o.userId AND e.revision = o.revision
      SET o.completedAt = ${completed ? new Date() : null}
      WHERE o.id = ${id} AND o.userId = ${userId} AND e.deletedAt IS NULL
    `;
    if (!changed) {
      const current = await db.eventOccurrence.findFirst({
        where: { id, userId, event: { deletedAt: null } },
        select: { revision: true, event: { select: { revision: true } } },
      });
      if (!current || current.revision !== current.event.revision) throw new HttpError(404, 'NOT_FOUND');
    }
    response.status(204).end();
  });

  return router;
}
