import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type CookieOptions, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { hash, verify, argon2id } from 'argon2';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '@lifeos/db';
import type { Config } from './config.ts';
import { HttpError } from './http.ts';
import { defaultCategories } from './calendar-categories.ts';

const accessLifetime = 10 * 60_000;
const sessionLifetime = 30 * 24 * 60 * 60_000;
const authPrefix = '/api/v1/auth';
const accessCookie = 'lifeos_access';
const refreshCookie = 'lifeos_refresh';
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const credentials = z.object({ email, password: z.string().min(1).max(128) });
const registration = credentials.extend({
  name: z.string().trim().min(1).max(100),
  password: z.string().min(12).max(128),
});
const publicUser = {
  id: true, email: true, name: true,
  settings: { select: { timeZone: true, theme: true } },
} satisfies Prisma.UserSelect;

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const passwordOptions = { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function createAuth(db: PrismaClient, config: Config) {
  const router = Router();
  const key = new TextEncoder().encode(config.JWT_SECRET);
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.NODE_ENV === 'production' };
  let fallbackHash: Promise<string> | undefined;

  function newSession(userId: string, familyId = randomUUID() as string, expiresAt = new Date(Date.now() + sessionLifetime)) {
    const refreshToken = randomBytes(32).toString('base64url');
    const data = { id: randomUUID(), userId, familyId, expiresAt, refreshHash: digest(refreshToken) };
    return { refreshToken, data };
  }

  async function setCookies(response: import('express').Response, session: ReturnType<typeof newSession>) {
    const token = await new SignJWT({ sid: session.data.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('lifeos')
      .setAudience('lifeos-web')
      .setSubject(session.data.userId)
      .setIssuedAt()
      .setExpirationTime(Math.floor((Date.now() + accessLifetime) / 1000))
      .sign(key);
    response.cookie(accessCookie, token, { ...cookie, path: '/api/v1', maxAge: accessLifetime });
    response.cookie(refreshCookie, session.refreshToken, {
      ...cookie, path: authPrefix, expires: session.data.expiresAt,
    });
  }

  async function requireUser(request: Request) {
    let payload;
    try {
      ({ payload } = await jwtVerify(request.cookies[accessCookie], key, {
        algorithms: ['HS256'], issuer: 'lifeos', audience: 'lifeos-web',
      }));
    } catch {
      throw new HttpError(401, 'AUTH_REQUIRED');
    }
    if (typeof payload.sid !== 'string' || typeof payload.sub !== 'string') {
      throw new HttpError(401, 'AUTH_REQUIRED');
    }
    const session = await db.authSession.findFirst({
      where: { id: payload.sid, userId: payload.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { userId: true, familyId: true },
    });
    if (!session) throw new HttpError(401, 'AUTH_REQUIRED');
    return session;
  }

  const authLimit = rateLimit({
    windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, 'RATE_LIMITED')),
  });

  router.post('/register', authLimit, async (request, response) => {
    const { name, email: address, password } = registration.parse(request.body);
    const passwordHash = await hash(password, passwordOptions);
    const { session, user } = await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name, email: address, passwordHash,
          settings: { create: {} }, categories: { create: defaultCategories },
        },
        select: publicUser,
      });
      const session = newSession(user.id);
      await tx.authSession.create({ data: session.data });
      return { session, user };
    });
    await setCookies(response, session);
    response.status(201).json(user);
  });

  router.post('/login', authLimit, async (request, response) => {
    const { email: address, password } = credentials.parse(request.body);
    const record = await db.user.findUnique({
      where: { email: address }, select: { ...publicUser, passwordHash: true },
    });
    const passwordHash = record?.passwordHash ?? await (fallbackHash ??= hash(randomUUID(), passwordOptions));
    const valid = await verify(passwordHash, password);
    if (!record || !valid) throw new HttpError(401, 'INVALID_CREDENTIALS');
    const { passwordHash: _hash, ...user } = record;
    const session = newSession(user.id);
    await db.authSession.create({ data: session.data });
    await setCookies(response, session);
    response.json(user);
  });

  router.post('/refresh', async (request, response) => {
    const token = request.cookies[refreshCookie];
    if (typeof token !== 'string') throw new HttpError(401, 'AUTH_REQUIRED');
    const session = await db.$transaction(async (tx) => {
      const current = await tx.authSession.findUnique({ where: { refreshHash: digest(token) } });
      const now = new Date();
      if (!current || current.expiresAt <= now) return null;
      const claimed = await tx.authSession.updateMany({
        where: { id: current.id, revokedAt: null, expiresAt: { gt: now } }, data: { revokedAt: now },
      });
      if (!claimed.count) {
        await tx.authSession.updateMany({
          where: { familyId: current.familyId, revokedAt: null }, data: { revokedAt: now },
        });
        return null;
      }
      const replacement = newSession(current.userId, current.familyId, current.expiresAt);
      await tx.authSession.create({ data: replacement.data });
      return replacement;
    });
    if (!session) throw new HttpError(401, 'AUTH_REQUIRED');
    await setCookies(response, session);
    response.status(204).end();
  });

  router.post('/logout', async (request, response) => {
    const token = request.cookies[refreshCookie];
    if (typeof token === 'string') {
      const session = await db.authSession.findUnique({ where: { refreshHash: digest(token) } });
      if (session) await db.authSession.updateMany({
        where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() },
      });
    } else {
      const session = await requireUser(request).catch((error) => {
        if (error instanceof HttpError && error.status === 401) return null;
        throw error;
      });
      if (session) await db.authSession.updateMany({
        where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() },
      });
    }
    response.clearCookie(accessCookie, { ...cookie, path: '/api/v1' });
    response.clearCookie(refreshCookie, { ...cookie, path: authPrefix });
    response.status(204).end();
  });

  router.get('/me', async (request, response) => {
    const { userId } = await requireUser(request);
    const user = await db.user.findUnique({ where: { id: userId }, select: publicUser });
    if (!user) throw new HttpError(401, 'AUTH_REQUIRED');
    response.json(user);
  });

  return { router, requireUser };
}
