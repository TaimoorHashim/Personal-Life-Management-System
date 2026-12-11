import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';
import { HttpError } from './http.ts';

const date = z.iso.date().refine((value) => value >= '1000-01-01')
  .transform((value) => new Date(value + 'T00:00:00.000Z'));
const range = z.object({ start: date, end: date }).refine(({ start, end }) =>
  end > start && end.getTime() - start.getTime() <= 370 * 86_400_000,
);
const newCategory = z.strictObject({
  name: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
const markInput = z.strictObject({
  date,
  categoryId: z.uuid(),
  label: z.string().trim().max(100).optional(),
});
const categorySelect = { id: true, name: true, color: true, kind: true } as const;
const markSelect = { id: true, date: true, label: true, categoryId: true } as const;
const publicMark = (mark: { id: string; date: Date; label: string | null; categoryId: string }) =>
  ({ ...mark, date: mark.date.toISOString().slice(0, 10) });

export function createCalendar(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const calendar = Router();
  const categories = Router();

  categories.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    response.json(await db.calendarCategory.findMany({ where: { userId }, select: categorySelect, orderBy: { name: 'asc' } }));
  });

  categories.post('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const data = newCategory.parse(request.body);
    const category = await db.calendarCategory.create({
      data: { ...data, userId, kind: 'CUSTOM' }, select: categorySelect,
    });
    response.status(201).json(category);
  });

  calendar.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const { start, end } = range.parse(request.query);
    const marks = await db.calendarMark.findMany({
      where: { userId, date: { gte: start, lt: end } },
      select: markSelect, orderBy: [{ date: 'asc' }, { categoryId: 'asc' }],
    });
    response.json({ marks: marks.map(publicMark) });
  });

  calendar.put('/marks', async (request, response) => {
    const { userId } = await requireUser(request);
    const { categoryId, date: day, label } = markInput.parse(request.body);
    const category = await db.calendarCategory.findUnique({
      where: { userId_id: { userId, id: categoryId } }, select: { id: true },
    });
    if (!category) throw new HttpError(404, 'NOT_FOUND');
    const identity = { userId, categoryId, date: day };
    const text = label || null;
    const mark = await db.calendarMark.upsert({
      where: { userId_date_categoryId: identity },
      create: { ...identity, label: text }, update: { label: text }, select: markSelect,
    });
    response.json(publicMark(mark));
  });

  calendar.delete('/marks/:id', async (request, response) => {
    const { userId } = await requireUser(request);
    const id = z.uuid().parse(request.params.id);
    const { count } = await db.calendarMark.deleteMany({ where: { id, userId } });
    if (!count) throw new HttpError(404, 'NOT_FOUND');
    response.status(204).end();
  });

  return { calendar, categories };
}
