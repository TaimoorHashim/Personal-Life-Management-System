import { Router } from 'express';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { HttpError } from './http.ts';

const title = z.string().trim().min(1).max(160);
const date = z.iso.date().refine((value) => value >= '1000-01-01')
  .transform((value) => new Date(value + 'T00:00:00.000Z')).nullable().default(null);
const goalFields = {
  title,
  description: z.string().trim().max(4000).nullable().default(null),
  endDate: date,
};
const goalInput = z.discriminatedUnion('mode', [
  z.strictObject({ ...goalFields, mode: z.literal('TASKS') }),
  z.strictObject({
    ...goalFields, mode: z.literal('MEASURABLE'),
    current: z.number().nonnegative(), target: z.number().positive(),
  }),
]).transform((input) => input.mode === 'TASKS' ? { ...input, current: null, target: null } : input);
const milestoneInput = z.strictObject({
  title, dueDate: date, position: z.number().int().min(0).max(2_147_483_647).default(0),
});
const statusInput = z.strictObject({
  status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']),
});
const completionInput = z.strictObject({ completed: z.boolean() });
const filters = z.strictObject({ status: statusInput.shape.status.optional() });
const dateString = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

function requireMatch(count: number) {
  if (!count) throw new HttpError(404, 'NOT_FOUND');
}

export function createGoals(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const router = Router();

  router.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const { status } = filters.parse(request.query);
    const [goals, settings] = await Promise.all([
      db.goal.findMany({
        where: { userId, status }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: { milestones: { orderBy: [{ position: 'asc' }, { id: 'asc' }] } },
      }),
      db.userSettings.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } }),
    ]);
    const today = Temporal.Now.plainDateISO(settings.timeZone).toString();
    response.json(goals.map(({ userId: _owner, milestones, ...goal }) => {
      const endDate = dateString(goal.endDate);
      return {
        ...goal, endDate,
        overdue: goal.status === 'ACTIVE' && endDate !== null && endDate < today,
        progress: goal.current === null || goal.target === null
          ? null : Math.min(100, (goal.current / goal.target) * 100),
        milestones: milestones.map(({ userId: _owner, dueDate, ...item }) => ({
          ...item, dueDate: dateString(dueDate),
        })),
      };
    }));
  });

  router.post('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const goal = await db.goal.create({
      data: { userId, ...goalInput.parse(request.body) }, select: { id: true },
    });
    response.status(201).json(goal);
  });

  router.put('/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const { count } = await db.goal.updateMany({ where: { userId, id }, data: goalInput.parse(request.body) });
    requireMatch(count);
    response.status(204).end();
  });

  router.patch('/:id/status', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const { status } = statusInput.parse(request.body);
    const count = await db.$executeRaw`
      UPDATE Goal SET status = ${status}, updatedAt = CURRENT_TIMESTAMP(3),
        completedAt = CASE WHEN ${status} = 'COMPLETED'
          THEN COALESCE(completedAt, CURRENT_TIMESTAMP(3)) ELSE NULL END
      WHERE userId = ${userId} AND id = ${id}
    `;
    if (!count) requireMatch(await db.goal.count({ where: { userId, id } }));
    response.status(204).end();
  });

  router.delete('/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    requireMatch((await db.goal.deleteMany({ where: { userId, id } })).count);
    response.status(204).end();
  });

  router.post('/:id/milestones', async (request, response) => {
    const { userId } = await requireUser(request);
    const goalId = z.uuid().parse(request.params.id);
    const data = milestoneInput.parse(request.body);
    try {
      const milestone = await db.goalMilestone.create({ data: { ...data, userId, goalId }, select: { id: true } });
      response.status(201).json(milestone);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new HttpError(404, 'NOT_FOUND');
      }
      throw error;
    }
  });

  router.put('/:id/milestones/:milestoneId', async (request, response) => {
    const { userId } = await requireUser(request);
    const goalId = z.uuid().parse(request.params.id);
    const id = z.uuid().parse(request.params.milestoneId);
    const data = milestoneInput.parse(request.body);
    requireMatch((await db.goalMilestone.updateMany({ where: { userId, goalId, id }, data })).count);
    response.status(204).end();
  });

  router.patch('/:id/milestones/:milestoneId/completion', async (request, response) => {
    const { userId } = await requireUser(request);
    const goalId = z.uuid().parse(request.params.id);
    const id = z.uuid().parse(request.params.milestoneId);
    const { completed } = completionInput.parse(request.body);
    const count = await db.$executeRaw`
      UPDATE GoalMilestone SET updatedAt = CURRENT_TIMESTAMP(3),
        completedAt = CASE WHEN ${completed}
          THEN COALESCE(completedAt, CURRENT_TIMESTAMP(3)) ELSE NULL END
      WHERE userId = ${userId} AND goalId = ${goalId} AND id = ${id}
    `;
    if (!count) requireMatch(await db.goalMilestone.count({ where: { userId, goalId, id } }));
    response.status(204).end();
  });

  router.delete('/:id/milestones/:milestoneId', async (request, response) => {
    const { userId } = await requireUser(request);
    const goalId = z.uuid().parse(request.params.id);
    const id = z.uuid().parse(request.params.milestoneId);
    requireMatch((await db.goalMilestone.deleteMany({ where: { userId, goalId, id } })).count);
    response.status(204).end();
  });

  return router;
}
