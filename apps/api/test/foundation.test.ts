import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { loadEnvFile } from 'node:process';
import test from 'node:test';
import { PrismaClient } from '@lifeos/db';
import { createApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';

test('production config rejects insecure origin and invalid secrets', () => {
  const config = {
    DATABASE_URL: 'mysql://localhost/lifeos_test',
    PUBLIC_ORIGIN: 'http://localhost:5173',
    JWT_SECRET: 'x'.repeat(32),
    NODE_ENV: 'production',
  };
  assert.throws(() => readConfig(config), /HTTPS/);
  assert.throws(() => readConfig({ ...config, JWT_SECRET: 'short' }), /JWT_SECRET/);
});

test('foundation works against a migrated MySQL test database', async (context) => {
  if (!process.env.LIFEOS_TEST_DATABASE_URL && !process.env.DATABASE_URL) {
    loadEnvFile(new URL('../../../.env.test', import.meta.url));
  }
  const databaseUrl = process.env.LIFEOS_TEST_DATABASE_URL ?? process.env.DATABASE_URL!;
  assert.equal(new URL(databaseUrl).pathname, '/lifeos_test', 'Integration tests require an isolated lifeos_test database');
  const origin = 'http://localhost:5173';
  const config = readConfig({
    DATABASE_URL: databaseUrl, JWT_SECRET: randomUUID(), PUBLIC_ORIGIN: origin, NODE_ENV: 'test',
  });
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  const server = createApp(db, config).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/v1';
  const password = randomUUID();
  const emails = [randomUUID() + '@example.test', randomUUID() + '@example.test'];
  context.after(async () => {
    server.close();
    try {
      await db.user.deleteMany({ where: { email: { in: emails } } });
    } finally {
      await db.$disconnect();
    }
  });

  function send(path: string, options: { method?: string; body?: object; cookie?: string; origin?: string } = {}) {
    return fetch(base + path, {
      method: options.method,
      headers: {
        Origin: options.origin ?? origin,
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  }
  function cookies(response: Response) {
    return response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');
  }

  assert.equal((await send('/health')).status, 200);
  assert.equal((await send('/auth/me')).status, 401);
  assert.equal((await send('/settings')).status, 401);
  assert.equal((await send('/auth/register', { method: 'POST', origin: 'https://other.example' })).status, 403);
  assert.equal((await send('/auth/register', { method: 'POST', body: { password: 'short' } })).status, 400);

  const register = (email: string) => send('/auth/register', { method: 'POST', body: { name: 'Test user', email, password } });
  const first = await register(emails[0].toUpperCase());
  assert.equal(first.status, 201);
  assert.match(first.headers.getSetCookie()[0], /HttpOnly.*SameSite=Strict/i);
  const firstCookie = cookies(first);
  const user = await first.json();
  assert.equal(user.email, emails[0]);
  assert.deepEqual(user.settings, { timeZone: 'Asia/Karachi', theme: 'SYSTEM' });
  assert.equal('passwordHash' in user, false);
  const stored = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.match(stored.passwordHash, /^\$argon2id\$/);
  assert.equal((await register(emails[0])).status, 409);

  const second = await register(emails[1]);
  assert.equal(second.status, 201);
  const secondCookie = cookies(second);
  const patch = (body: object) => send('/settings', { method: 'PATCH', cookie: firstCookie, body });
  assert.equal((await patch({ timeZone: 'Unknown/Zone' })).status, 400);
  assert.equal((await patch({ userId: (await second.json()).id, theme: 'DARK' })).status, 400);
  const settings = { theme: 'DARK', timeZone: 'America/Chicago' };
  assert.deepEqual(await (await patch(settings)).json(), settings);
  assert.deepEqual(await (await send('/settings', { cookie: secondCookie })).json(), { timeZone: 'Asia/Karachi', theme: 'SYSTEM' });

  const calendarRange = '/calendar?start=2028-02-28&end=2028-03-01';
  assert.equal((await send(calendarRange)).status, 401);
  for (const bounds of [
    'start=2027-02-29&end=2027-03-01',
    'start=2028-03-01&end=2028-02-28',
    'start=2027-01-01&end=2029-01-01',
  ]) {
    assert.equal((await send('/calendar?' + bounds, { cookie: firstCookie })).status, 400);
  }

  const firstCategories = await (await send('/categories', { cookie: firstCookie })).json();
  const secondCategories = await (await send('/categories', { cookie: secondCookie })).json();
  assert.equal(firstCategories.length, 7);
  assert.equal(secondCategories.length, 7);
  assert.equal(firstCategories.some((category: { id: string }) => category.id === secondCategories[0].id), false);
  const categoryResponse = await send('/categories', {
    method: 'POST', cookie: firstCookie, body: { name: 'Leap day plans', color: '#5841ad' },
  });
  assert.equal(categoryResponse.status, 201);
  const custom = await categoryResponse.json();
  assert.equal(custom.kind, 'CUSTOM');
  const saveMark = (categoryId: string, label: string) => send('/calendar/marks', {
    method: 'PUT', cookie: firstCookie, body: { date: '2028-02-29', categoryId, label },
  });
  assert.equal((await saveMark(secondCategories[0].id, 'Cross-account')).status, 404);
  const createdMark = await saveMark(custom.id, 'Original');
  assert.equal(createdMark.status, 200);
  const mark = await createdMark.json();
  const updatedMark = await (await saveMark(custom.id, 'Updated')).json();
  assert.equal(updatedMark.id, mark.id);
  assert.equal(updatedMark.date, '2028-02-29');
  assert.equal(updatedMark.label, 'Updated');
  assert.deepEqual(await (await send(calendarRange, { cookie: firstCookie })).json(), { marks: [updatedMark] });
  assert.deepEqual(await (await send(calendarRange, { cookie: secondCookie })).json(), { marks: [] });
  assert.deepEqual(await (await send('/calendar?start=2028-02-28&end=2028-02-29',
    { cookie: firstCookie })).json(), { marks: [] });
  const markPath = '/calendar/marks/' + mark.id;
  assert.equal((await send(markPath, { method: 'DELETE', cookie: secondCookie })).status, 404);
  assert.equal((await send(markPath, { method: 'DELETE', cookie: firstCookie })).status, 204);
  assert.deepEqual(await (await send(calendarRange, { cookie: firstCookie })).json(), { marks: [] });

  const refresh = await send('/auth/refresh', { method: 'POST', cookie: firstCookie });
  assert.equal(refresh.status, 204);
  const rotated = cookies(refresh);
  assert.notEqual(rotated, firstCookie);
  assert.equal((await send('/auth/me', { cookie: firstCookie })).status, 401);
  assert.equal((await send('/auth/me', { cookie: rotated })).status, 200);
  assert.equal((await send('/auth/refresh', { method: 'POST', cookie: firstCookie })).status, 401);
  assert.equal((await send('/auth/me', { cookie: rotated })).status, 401);

  const login = (attempt: string) => send('/auth/login', { method: 'POST', body: { email: emails[0], password: attempt } });
  assert.equal((await login('wrong')).status, 401);
  const signedIn = await login(password);
  assert.equal(signedIn.status, 200);
  assert.deepEqual((await signedIn.json()).settings, settings);
  const signedInCookie = cookies(signedIn);
  assert.equal((await send('/auth/logout', { method: 'POST', cookie: signedInCookie })).status, 204);
  assert.equal((await send('/auth/refresh', { method: 'POST', cookie: signedInCookie })).status, 401);
});
