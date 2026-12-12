import { Router } from 'express';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import type { PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { HttpError } from './http.ts';

const localDate = z.iso.date().refine((value) => value >= '1000-01-01')
  .transform((value) => Temporal.PlainDate.from(value));
const noteInput = z.strictObject({ body: z.string().max(3000) });
const habitInput = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(''),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7)
    .transform((days) => days.reduce((mask, day) => mask | (1 << (day - 1)), 0)),
});
const completionInput = z.strictObject({ completed: z.boolean() });
const compare = Temporal.PlainDate.compare;
const dateKey = (date: Temporal.PlainDate) => new Date(date.toString() + 'T00:00:00.000Z');
const plainDate = (date: Date) => Temporal.PlainDate.from(date.toISOString().slice(0, 10));

function habitSummary(
  habit: { startDate: Date; archivedOn: Date | null; weekdays: number; logs: { date: Date }[] },
  date: Temporal.PlainDate,
  today: Temporal.PlainDate,
) {
  const start = plainDate(habit.startDate);
  const archived = habit.archivedOn && plainDate(habit.archivedOn);
  const through = compare(date, today) <= 0 ? date : today;
  const completed = new Set(habit.logs.map((log) => plainDate(log.date).toString()));
  const scheduled = (day: Temporal.PlainDate) =>
    compare(day, start) >= 0 && (!archived || compare(day, archived) < 0)
    && Boolean(habit.weekdays & (1 << (day.dayOfWeek - 1)));

  function adherence(first: Temporal.PlainDate) {
    let scheduledCount = 0;
    let completedCount = 0;
    for (let day = first; compare(day, through) <= 0; day = day.add({ days: 1 })) {
      if (!scheduled(day)) continue;
      scheduledCount++;
      if (completed.has(day.toString())) completedCount++;
    }
    return { scheduled: scheduledCount, completed: completedCount };
  }

  let streak = 0;
  let day = archived && compare(through, archived) >= 0 ? archived.subtract({ days: 1 }) : through;
  for (; compare(day, start) >= 0; day = day.subtract({ days: 1 })) {
    if (!scheduled(day)) continue;
    if (completed.has(day.toString())) streak++;
    else if (!day.equals(today)) break;
  }

  return {
    scheduled: scheduled(date), completed: completed.has(date.toString()), streak,
    week: adherence(date.subtract({ days: date.dayOfWeek - 1 })),
    month: adherence(date.with({ day: 1 })),
  };
}

export function createPlanner(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const planner = Router();
  const notes = Router();
  const habits = Router();

  async function todayFor(userId: string) {
    const settings = await db.userSettings.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } });
    return Temporal.Now.plainDateISO(settings.timeZone);
  }

  planner.get('/:date', async (request, response) => {
    const { userId } = await requireUser(request);
    const date = localDate.parse(request.params.date);
    const today = await todayFor(userId);
    const [note, records] = await Promise.all([
      db.dailyNote.findUnique({ where: { userId_date: { userId, date: dateKey(date) } }, select: { body: true } }),
      db.habit.findMany({
        where: { userId, startDate: { lte: dateKey(date) }, OR: [{ archivedOn: null }, { archivedOn: { gt: dateKey(date) } }] },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        include: { logs: { where: { date: { lte: dateKey(compare(date, today) <= 0 ? date : today) } }, select: { date: true } } },
      }),
    ]);
    response.json({
      body: note?.body ?? '',
      canLog: compare(date, today) <= 0,
      habits: records.map((habit) => ({
        id: habit.id, title: habit.title, description: habit.description, archived: habit.archivedOn !== null,
        ...habitSummary(habit, date, today),
      })),
    });
  });

  notes.put('/:date', async (request, response) => {
    const { userId } = await requireUser(request);
    const date = dateKey(localDate.parse(request.params.date));
    const { body } = noteInput.parse(request.body);
    if (body.trim()) {
      await db.$executeRaw`
        INSERT INTO DailyNote (userId, date, body, updatedAt)
        VALUES (${userId}, ${date}, ${body}, CURRENT_TIMESTAMP(3))
        ON DUPLICATE KEY UPDATE body = ${body}, updatedAt = CURRENT_TIMESTAMP(3)
      `;
    } else {
      await db.dailyNote.deleteMany({ where: { userId, date } });
    }
    response.status(204).end();
  });

  habits.post('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const data = habitInput.parse(request.body);
    const habit = await db.habit.create({
      data: { userId, ...data, startDate: dateKey(await todayFor(userId)) }, select: { id: true },
    });
    response.status(201).json(habit);
  });

  habits.patch('/:id/archive', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const archivedOn = dateKey((await todayFor(userId)).add({ days: 1 }));
    const count = await db.$executeRaw`
      UPDATE Habit SET archivedOn = COALESCE(archivedOn, ${archivedOn})
      WHERE userId = ${userId} AND id = ${id}
    `;
    if (!count && !(await db.habit.count({ where: { userId, id } }))) throw new HttpError(404, 'NOT_FOUND');
    response.status(204).end();
  });

  habits.put('/:id/logs/:date', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const day = localDate.parse(request.params.date);
    const date = dateKey(day);
    const { completed } = completionInput.parse(request.body);
    const habit = await db.habit.findUnique({ where: { userId_id: { userId, id } } });
    if (!habit) throw new HttpError(404, 'NOT_FOUND');
    if (date < habit.startDate || (habit.archivedOn && date >= habit.archivedOn)
      || compare(day, await todayFor(userId)) > 0 || !(habit.weekdays & (1 << (day.dayOfWeek - 1)))) {
      throw new HttpError(400, 'INVALID_INPUT');
    }
    if (completed) {
      await db.$executeRaw`
        INSERT INTO HabitLog (userId, habitId, date) VALUES (${userId}, ${id}, ${date})
        ON DUPLICATE KEY UPDATE completedAt = completedAt
      `;
    } else {
      await db.habitLog.deleteMany({ where: { userId, habitId: id, date } });
    }
    response.status(204).end();
  });

  return { planner, notes, habits };
}
