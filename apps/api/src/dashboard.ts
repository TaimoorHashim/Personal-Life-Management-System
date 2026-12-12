import { Router } from 'express';
import { Temporal } from '@js-temporal/polyfill';
import type { PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { readOccurrences } from './events.ts';

const previewSize = 6;
const dateColumn = (date: Temporal.PlainDate) => new Date(date.toString() + 'T00:00:00Z');
const dateLabel = (date: Date | null) => date?.toISOString().slice(0, 10);

export function createDashboard(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const router = Router();

  router.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const { timeZone } = await db.userSettings.findUniqueOrThrow({ where: { userId }, select: { timeZone: true } });
    const today = Temporal.Now.plainDateISO(timeZone);
    const tomorrow = today.add({ days: 1 });
    const followingDay = tomorrow.add({ days: 1 });
    const first = dateColumn(today);
    const last = dateColumn(today.add({ days: 7 }));
    const activeGoal = { userId, status: 'ACTIVE' } as const;
    const markSelect = {
      id: true, date: true, label: true, category: { select: { name: true, kind: true } },
    } as const;

    const [events, importantDates, deadlines, approachingGoals, overdueGoals, approachingMilestones, overdueMilestones] =
      await Promise.all([
        readOccurrences(db, userId, tomorrow.toString(), followingDay.toString(), previewSize),
        db.calendarMark.findMany({
          where: { userId, date: dateColumn(tomorrow), category: { kind: 'IMPORTANT' } },
          select: markSelect, orderBy: { id: 'asc' }, take: previewSize,
        }),
        db.calendarMark.findMany({
          where: { userId, date: { gte: first, lte: last }, category: { kind: 'DEADLINE' } },
          select: markSelect, orderBy: [{ date: 'asc' }, { id: 'asc' }], take: previewSize,
        }),
        db.goal.findMany({
          where: { ...activeGoal, endDate: { gte: first, lte: last } },
          select: { id: true, title: true, endDate: true },
          orderBy: [{ endDate: 'asc' }, { id: 'asc' }], take: previewSize,
        }),
        db.goal.findMany({
          where: { ...activeGoal, endDate: { lt: first } },
          select: { id: true, title: true, endDate: true },
          orderBy: [{ endDate: 'asc' }, { id: 'asc' }], take: previewSize,
        }),
        db.goalMilestone.findMany({
          where: { userId, completedAt: null, goal: activeGoal, dueDate: { gte: first, lte: last } },
          select: { id: true, title: true, dueDate: true, goal: { select: { title: true } } },
          orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], take: previewSize,
        }),
        db.goalMilestone.findMany({
          where: { userId, completedAt: null, goal: activeGoal, dueDate: { lt: first } },
          select: { id: true, title: true, dueDate: true, goal: { select: { title: true } } },
          orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], take: previewSize,
        }),
      ]);

    function dueItems(goals: typeof approachingGoals, milestones: typeof approachingMilestones) {
      return [
        ...goals.map(({ endDate, ...goal }) => ({ ...goal, date: dateLabel(endDate)!, kind: 'GOAL', context: null })),
        ...milestones.map(({ dueDate, goal, ...milestone }) => ({
          ...milestone, date: dateLabel(dueDate)!, kind: 'MILESTONE', context: goal.title,
        })),
      ];
    }
    function marks(items: typeof deadlines) {
      return items.map(({ id, label, date, category }) => ({
        id, title: label || category.name, date: dateLabel(date)!, kind: category.kind, context: null,
      }));
    }
    function preview<T extends { date: string; id: string }>(items: T[]) {
      return items.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)).slice(0, previewSize);
    }

    response.json({
      today: today.toString(), tomorrow: tomorrow.toString(),
      tomorrowEvents: events,
      importantDates: marks(importantDates),
      approaching: preview([...marks(deadlines), ...dueItems(approachingGoals, approachingMilestones)]),
      overdue: preview(dueItems(overdueGoals, overdueMilestones)),
    });
  });

  return router;
}
