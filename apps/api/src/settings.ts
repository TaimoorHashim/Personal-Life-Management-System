import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '@lifeos/db';
import type { createAuth } from './auth.ts';

const timeZone = z.string().min(1).max(100).refine((value) => {
  if (/^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
const updateSettings = z.strictObject({
  timeZone: timeZone.optional(),
  theme: z.enum(['SYSTEM', 'LIGHT', 'DARK']).optional(),
}).refine((data) => Object.keys(data).length > 0);
const select = { timeZone: true, theme: true };

export function createSettings(db: PrismaClient, requireUser: ReturnType<typeof createAuth>['requireUser']) {
  const router = Router();
  router.get('/', async (request, response) => {
    const { userId } = await requireUser(request);
    response.json(await db.userSettings.findUniqueOrThrow({ where: { userId }, select }));
  });
  router.patch('/', async (request, response) => {
    const { userId } = await requireUser(request);
    const data = updateSettings.parse(request.body);
    response.json(await db.userSettings.update({ where: { userId }, data, select }));
  });
  return router;
}
