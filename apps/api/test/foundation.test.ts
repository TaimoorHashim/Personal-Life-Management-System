import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { loadEnvFile } from 'node:process';
import test from 'node:test';
import { PrismaClient } from '@lifeos/db';
import { Temporal } from '@js-temporal/polyfill';
import { createApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { processDeliveries, publishReminders } from '../src/reminder-worker.ts';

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

  const goalInput = { title: 'Read 12 books', mode: 'MEASURABLE', current: 14, target: 12, endDate: '2000-01-01' };
  const createGoal = (body: object) => send('/goals', { method: 'POST', cookie: firstCookie, body });
  assert.equal((await createGoal({ ...goalInput, target: 0 })).status, 400);
  const createdGoal = await createGoal(goalInput);
  assert.equal(createdGoal.status, 201);
  const goalPath = '/goals/' + (await createdGoal.json()).id;
  const milestonesPath = goalPath + '/milestones';
  const goalRequest = (path: string, method: string, body?: object, cookie = firstCookie) =>
    send(path, { method, body, cookie });
  assert.deepEqual(await (await goalRequest('/goals', 'GET', undefined, secondCookie)).json(), []);
  assert.equal((await goalRequest(milestonesPath, 'POST', { title: 'First book' }, secondCookie)).status, 404);
  const createdMilestone = await goalRequest(milestonesPath, 'POST', { title: 'First book', dueDate: '2000-02-29' });
  assert.equal(createdMilestone.status, 201);
  const milestonePath = milestonesPath + '/' + (await createdMilestone.json()).id;
  const getGoal = async () => (await (await goalRequest('/goals', 'GET')).json())[0];
  const activeGoal = await getGoal();
  assert.equal(activeGoal.progress, 100);
  assert.equal(activeGoal.status, 'ACTIVE');
  assert.equal(activeGoal.overdue, true);
  assert.equal(activeGoal.milestones[0].dueDate, '2000-02-29');
  assert.equal((await goalRequest(milestonePath + '/completion', 'PATCH', { completed: true }, secondCookie)).status, 404);
  assert.equal((await goalRequest(milestonePath + '/completion', 'PATCH', { completed: true })).status, 204);
  assert.equal((await goalRequest(goalPath + '/status', 'PATCH', { status: 'COMPLETED' })).status, 204);
  const completedGoal = await getGoal();
  assert.ok(completedGoal.completedAt);
  assert.ok(completedGoal.milestones[0].completedAt);
  assert.equal(completedGoal.overdue, false);
  assert.equal((await goalRequest(goalPath + '/status', 'PATCH', { status: 'COMPLETED' })).status, 204);
  assert.equal((await getGoal()).completedAt, completedGoal.completedAt);
  assert.equal((await goalRequest(goalPath, 'DELETE', undefined, secondCookie)).status, 404);
  assert.equal((await goalRequest(goalPath, 'DELETE')).status, 204);
  assert.deepEqual(await (await goalRequest('/goals', 'GET')).json(), []);

  const planDay = Temporal.Now.plainDateISO(settings.timeZone);
  const planPath = '/planner/' + planDay.toString();
  const notePath = '/notes/' + planDay.toString();
  const planRequest = (path: string, method: string, body?: object, cookie = firstCookie) =>
    send(path, { method, body, cookie });
  const getPlan = async (cookie = firstCookie) => (await planRequest(planPath, 'GET', undefined, cookie)).json();
  assert.equal((await send(planPath)).status, 401);
  assert.equal((await planRequest('/notes/2027-02-29', 'PUT', { body: 'Invalid' })).status, 400);
  assert.equal((await planRequest(notePath, 'PUT', { body: 'Plan the week' })).status, 204);
  assert.equal((await getPlan()).body, 'Plan the week');
  assert.equal((await getPlan(secondCookie)).body, '');
  assert.equal((await planRequest(notePath, 'PUT', { body: '' })).status, 204);
  assert.equal((await getPlan()).body, '');

  const createdHabit = await planRequest('/habits', 'POST', {
    title: 'Read', weekdays: [1, 2, 3, 4, 5, 6, 7],
  });
  assert.equal(createdHabit.status, 201);
  const habitId = (await createdHabit.json()).id;
  const habitPath = '/habits/' + habitId;
  const logPath = habitPath + '/logs/' + planDay.toString();
  assert.deepEqual((await getPlan(secondCookie)).habits, []);
  assert.equal((await planRequest(logPath, 'PUT', { completed: true }, secondCookie)).status, 404);
  assert.equal((await planRequest(habitPath + '/logs/' + planDay.add({ days: 1 }).toString(), 'PUT', { completed: true })).status, 400);
  await db.habit.update({
    where: { id: habitId }, data: { startDate: new Date(planDay.subtract({ days: 1 }).toString() + 'T00:00:00Z') },
  });
  const yesterdayLog = habitPath + '/logs/' + planDay.subtract({ days: 1 }).toString();
  assert.equal((await planRequest(yesterdayLog, 'PUT', { completed: true })).status, 204);
  assert.equal((await getPlan()).habits[0].streak, 1);
  assert.equal((await planRequest(logPath, 'PUT', { completed: true })).status, 204);
  assert.equal((await planRequest(logPath, 'PUT', { completed: true })).status, 204);
  const loggedHabit = (await getPlan()).habits[0];
  assert.equal(loggedHabit.completed, true);
  assert.equal(loggedHabit.streak, 2);
  const daysInWeek = Math.min(planDay.dayOfWeek, 2);
  const daysInMonth = Math.min(planDay.day, 2);
  assert.deepEqual(loggedHabit.week, { completed: daysInWeek, scheduled: daysInWeek });
  assert.deepEqual(loggedHabit.month, { completed: daysInMonth, scheduled: daysInMonth });
  assert.equal((await planRequest(logPath, 'PUT', { completed: false })).status, 204);
  assert.equal((await getPlan()).habits[0].streak, 1);
  assert.equal((await planRequest(habitPath + '/archive', 'PATCH', {})).status, 204);
  const nextPlan = await (await planRequest('/planner/' + planDay.add({ days: 1 }).toString(), 'GET')).json();
  assert.deepEqual(nextPlan.habits, []);

  assert.equal((await send('/dashboard')).status, 401);
  const dashboardTomorrow = planDay.add({ days: 1 }).toString();
  const dashboardYesterday = planDay.subtract({ days: 1 }).toString();
  const dashboardEvent = await planRequest('/events', 'POST', {
    title: 'Tomorrow meeting', description: '', location: '', categoryId: null,
    priority: 'MEDIUM', recurrence: 'NONE', repeatUntil: null, offsets: [],
    startLocal: dashboardTomorrow + 'T12:00', endLocal: dashboardTomorrow + 'T13:00',
  });
  assert.equal(dashboardEvent.status, 201);
  const categoriesForDashboard = await (await planRequest('/categories', 'GET')).json() as { id: string; kind: string }[];
  for (const [kind, label] of [['IMPORTANT', 'Important tomorrow'], ['DEADLINE', 'Submit tomorrow']]) {
    const categoryId = categoriesForDashboard.find((category) => category.kind === kind)?.id;
    assert.ok(categoryId);
    const mark = await planRequest('/calendar/marks', 'PUT', { categoryId, date: dashboardTomorrow, label });
    assert.equal(mark.status, 200);
  }
  const overdueGoal = await createGoal({ title: 'Overdue goal', mode: 'TASKS', endDate: dashboardYesterday });
  assert.equal(overdueGoal.status, 201);
  const overdueGoalPath = '/goals/' + (await overdueGoal.json()).id;
  const upcomingMilestone = await planRequest(overdueGoalPath + '/milestones', 'POST', {
    title: 'Upcoming milestone', dueDate: dashboardTomorrow,
  });
  assert.equal(upcomingMilestone.status, 201);
  const getDashboard = async (cookie = firstCookie) => {
    const result = await planRequest('/dashboard', 'GET', undefined, cookie);
    assert.equal(result.status, 200);
    return result.json();
  };
  const dashboard = await getDashboard();
  assert.equal(dashboard.tomorrow, dashboardTomorrow);
  assert.deepEqual(dashboard.tomorrowEvents.map((event: { title: string }) => event.title), ['Tomorrow meeting']);
  assert.equal(dashboard.importantDates[0].title, 'Important tomorrow');
  assert.deepEqual(dashboard.approaching.map((item: { kind: string }) => item.kind).sort(), ['DEADLINE', 'MILESTONE']);
  assert.equal(dashboard.overdue[0].title, 'Overdue goal');
  const otherDashboard = await getDashboard(secondCookie);
  for (const group of ['tomorrowEvents', 'importantDates', 'approaching', 'overdue']) {
    assert.deepEqual(otherDashboard[group], []);
  }
  assert.equal((await planRequest(overdueGoalPath + '/status', 'PATCH', { status: 'PAUSED' })).status, 204);
  const pausedDashboard = await getDashboard();
  assert.deepEqual(pausedDashboard.overdue, []);
  assert.deepEqual(pausedDashboard.approaching.map((item: { kind: string }) => item.kind), ['DEADLINE']);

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

  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const following = new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const body = {
    title: 'Reminder integration fixture', startLocal: day + 'T09:00', endLocal: day + 'T10:00',
    location: '', description: '', priority: 'HIGH', recurrence: 'NONE', repeatUntil: null,
    categoryId: custom.id, offsets: [15, 15],
  };
  assert.equal((await send('/events', { method: 'POST', cookie: firstCookie,
    body: { ...body, categoryId: secondCategories[0].id } })).status, 404);
  const createdEvent = await send('/events', { method: 'POST', cookie: firstCookie, body });
  assert.equal(createdEvent.status, 201);
  const event = await createdEvent.json();
  assert.deepEqual(event.offsets, [15]);
  assert.equal((await send('/events/' + event.id, { cookie: secondCookie })).status, 404);
  const eventRange = '/events/occurrences?start=' + day + '&end=' + following;
  const { occurrences } = await (await send(eventRange, { cookie: firstCookie })).json();
  assert.equal(occurrences.length, 1);
  assert.deepEqual(await (await send(eventRange, { cookie: secondCookie })).json(), { occurrences: [] });
  const occurrencePath = '/events/occurrences/' + occurrences[0].id;
  assert.equal((await send(occurrencePath, { method: 'PATCH', cookie: secondCookie, body: { completed: true } })).status, 404);
  await db.userSettings.update({ where: { userId: user.id }, data: { emailReminders: true } });
  const delivery = { push: null, email: {
    RESEND_API_KEY: 'fake-test-token', REMINDER_EMAIL_FROM: 'fixture@example.test', REMINDER_EMAIL_USER_ID: user.id,
  } };
  const due = new Date(occurrences[0].startsAt);
  const publications = await Promise.all([publishReminders(db, delivery, due), publishReminders(db, delivery, due)]);
  assert.equal(publications.reduce((sum, batch) => sum + batch.published, 0), 1);
  assert.equal(publications.reduce((sum, batch) => sum + batch.queued, 0), 1);
  const history = await (await send('/notifications', { cookie: firstCookie })).json();
  assert.equal(history.items.length, 1);
  assert.equal(history.unread, 1);
  assert.equal((await send('/notifications/' + history.items[0].id + '/read', { method: 'PATCH', cookie: secondCookie })).status, 404);
  assert.equal((await send('/notifications/' + history.items[0].id + '/read', { method: 'PATCH', cookie: firstCookie })).status, 204);
  assert.equal((await (await send('/notifications', { cookie: firstCookie })).json()).unread, 0);
  const item = await db.notificationDelivery.findFirstOrThrow({ where: { notificationId: history.items[0].id } });
  let sends = 0;
  await Promise.all([1, 2].map(() => processDeliveries(db, delivery, async () => {
    sends++;
    return { outcome: 'TRANSPORT_ERROR', retry: true };
  }, due)));
  assert.equal(sends, 1);
  const retry = await db.notificationDelivery.findUniqueOrThrow({ where: { id: item.id } });
  assert.equal(retry.state, 'PENDING');
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const stalled = processDeliveries(db, delivery, async () => {
    entered.resolve();
    await release.promise;
    return { outcome: 'ACCEPTED', providerId: 'stale-provider-id' };
  }, retry.availableAt);
  try {
    await Promise.race([entered.promise, stalled.then(() => { throw new Error('Expected a claimed delivery'); })]);
    const leased = await db.notificationDelivery.findUniqueOrThrow({ where: { id: item.id } });
    assert.ok(leased.leaseUntil);
    const reclaimed = await processDeliveries(db, delivery,
      async () => ({ outcome: 'ACCEPTED', providerId: 'test-provider-id' }), leased.leaseUntil);
    assert.equal(reclaimed.recovered, 1);
    assert.equal(reclaimed.sent, 1);
  } finally {
    release.resolve();
    assert.equal((await stalled).fenced, 1);
  }
  const delivered = await db.notificationDelivery.findUniqueOrThrow({
    where: { id: item.id }, include: { history: { orderBy: { number: 'asc' } } },
  });
  assert.equal(delivered.state, 'SENT');
  assert.equal(delivered.providerId, 'test-provider-id');
  assert.deepEqual(delivered.history.map((attempt: { outcome: string | null }) => attempt.outcome),
    ['TRANSPORT_ERROR', 'LEASE_EXPIRED', 'ACCEPTED']);

  assert.equal((await send(occurrencePath, { method: 'PATCH', cookie: firstCookie, body: { completed: true } })).status, 204);
  assert.equal((await send('/events/' + event.id, { method: 'PUT', cookie: firstCookie, body: { ...body, title: 'Edited' } })).status, 200);
  const edited = await (await send(eventRange, { cookie: firstCookie })).json();
  assert.equal(edited.occurrences.length, 1);
  assert.ok(edited.occurrences[0].completedAt);
  assert.equal((await send('/events/' + event.id, { method: 'DELETE', cookie: firstCookie })).status, 204);
  assert.deepEqual(await (await send(eventRange, { cookie: firstCookie })).json(), { occurrences: [] });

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
