import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import type { PrismaClient } from '@lifeos/db';
import { createAuth } from './auth.ts';
import { createCalendar } from './calendar.ts';
import { createEvents } from './events.ts';
import { createGoals } from './goals.ts';
import { createPlanner } from './planner.ts';
import { createDashboard } from './dashboard.ts';
import { createNotifications } from './notifications.ts';
import { type Config } from './config.ts';
import { handleError, HttpError, identifyRequest } from './http.ts';
import { createSettings } from './settings.ts';

export function createApp(db: PrismaClient, config: Config) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(identifyRequest, helmet());
  app.use('/api/v1', rateLimit({
    windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, 'RATE_LIMITED')),
  }));
  app.use('/api/v1', (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (!safe && request.get('Origin') !== config.PUBLIC_ORIGIN) {
      return next(new HttpError(403, 'ORIGIN_DENIED'));
    }
    next();
  });
  app.use(express.json({ limit: '16kb' }), cookieParser());
  const auth = createAuth(db, config);
  app.get('/api/v1/health', async (_request, response) => {
    try {
      await db.$queryRaw`SELECT 1`;
      response.json({ status: 'ok' });
    } catch {
      throw new HttpError(503, 'DATABASE_UNAVAILABLE');
    }
  });
  app.use('/api/v1/auth', auth.router);
  app.use('/api/v1/settings', createSettings(db, auth.requireUser));
  const { calendar, categories } = createCalendar(db, auth.requireUser);
  app.use('/api/v1/calendar', calendar);
  app.use('/api/v1/categories', categories);
  app.use('/api/v1/events', createEvents(db, auth.requireUser));
  app.use('/api/v1/goals', createGoals(db, auth.requireUser));
  const { planner, notes, habits } = createPlanner(db, auth.requireUser);
  app.use('/api/v1/planner', planner);
  app.use('/api/v1/dashboard', createDashboard(db, auth.requireUser));
  app.use('/api/v1/notes', notes);
  app.use('/api/v1/habits', habits);
  const { notifications, push } = createNotifications(db, auth.requireUser);
  app.use('/api/v1/notifications', notifications);
  app.use('/api/v1/push', push);
  app.use((_request, _response, next) => next(new HttpError(404, 'NOT_FOUND')));
  app.use(handleError);
  return app;
}
