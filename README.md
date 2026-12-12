# LifeOS

LifeOS is a personal planning workspace with accounts, an annual calendar, events and reminders. See [ARCHITECTURE.md](ARCHITECTURE.md) for the roadmap and [PROGRESS.md](PROGRESS.md) for verification and phase status.

## Run locally

Use Node.js 24, npm and MySQL 8.0. Provision a dedicated application schema and an isolated `lifeos_test` schema. Create `.env` from `.env.example`, using the runtime account and a random JWT signing secret. Put the dedicated schema migration connection in `.env.migration` and the isolated test connection in `.env.test`, each as `DATABASE_URL`.

Run from the workspace root.

```powershell
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:deploy
npm.cmd run db:test:deploy
npm.cmd test
npm.cmd run dev
```

Open http://localhost:5173 and create an account. The Vite development proxy forwards `/api` to the Express server on port 3001. Use the same host in the browser and `PUBLIC_ORIGIN`. The initial time zone is Asia/Karachi. Update it or the theme through Settings.

For production, run `npm.cmd run build`, serve `apps/web/dist` with browser-route fallback, and reverse proxy `/api` to Express. Run the API with its runtime environment and `npm.cmd start -w @lifeos/api`. Set `NODE_ENV=production`, configure the HTTPS origin, and set `TRUST_PROXY_HOPS` to the actual number of trusted proxy hops when applicable. Apply the migration independently with the migration account. The API uses a process-local rate limiter, so a multi-replica deployment needs a shared rate-limit store or equivalent gateway controls.

## Event reminder delivery

`npm.cmd run dev` starts the reminder worker alongside the web and API processes. In production, supervise the worker separately with `npm.cmd run start:worker -w @lifeos/api` and give it the same database and channel configuration as the API. The worker polls MySQL every five seconds, publishes due in-app notifications, and processes queued external deliveries even while the site is closed.

- **In-app** works with the default configuration. Open Notifications to read reminder history. During an outage, reminders can be recovered through one hour after the occurrence ends.
- **Browser push** requires VAPID credentials, a secure browser origin and per-device opt-in from Notifications. Generate keys using `npm exec -w @lifeos/api -- web-push generate-vapid-keys`. Store the keys and contact subject in the local environment or secret store, then restart the API and worker. Supported devices can display push when the LifeOS page is closed. A fully exited browser depends on the operating system and browser. [MDN Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API)
- **Email** uses Resend. Configure the API key and verified sender, and set `REMINDER_EMAIL_USER_ID` to the ID of the account whose email address the operator has verified. The authenticated `GET /api/v1/auth/me` response exposes the current account ID. Restart the API and worker, then turn on Email reminders in Notifications. [Resend idempotency keys](https://resend.com/changelog/idempotency-keys)

Delivery status shows provider acceptance. Retries use a lease, backoff and an attempt log. Web Push topic replacement and notification tags reduce duplicates when a provider accepts a request before the worker loses its response.

The worker logs a JSON summary after cycles that find work and about once a minute while idle. The summary includes cycle duration, publication and queue counts, and delivery outcomes such as retries and recovered leases. Failure entries identify the publication or delivery stage and the number of consecutive failed cycles.

Recurring series support daily, weekly, monthly and yearly repetition through an inclusive end date up to two years from the first occurrence. The series keeps the time zone it was created with. Monthly and yearly repetitions skip dates missing from the target month or year. Occurrence completion is an explicit action in My Day.

## API

All routes use `/api/v1`. State-changing requests require the configured Origin header and browser clients authenticate through HttpOnly cookies.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Database readiness |
| POST | `/auth/register` | Create an account and start a session |
| POST | `/auth/login` | Start a session |
| POST | `/auth/refresh` | Rotate the refresh credential |
| POST | `/auth/logout` | Revoke the session and clear cookies |
| GET | `/auth/me` | Return the current account and preferences |
| GET, PATCH | `/settings` | Read or update the current account's preferences |
| GET | `/calendar` | Read date marks over a bounded range |
| PUT, DELETE | `/calendar/marks`, `/calendar/marks/:id` | Save or remove a date mark |
| GET, POST | `/categories` | List or create calendar categories |
| GET, POST | `/events` | List or create event series |
| GET, PUT, DELETE | `/events/:id` | Read, edit or remove an event series |
| GET, PATCH | `/events/occurrences`, `/events/occurrences/:id` | Read a date range or update occurrence completion |
| GET | `/notifications` | Read paginated inbox history and unread count |
| PATCH | `/notifications/:id/read` | Mark a reminder as read |
| GET, PATCH | `/notifications/preferences` | Read or update delivery preferences |
| GET | `/push/key` | Read the configured public VAPID key |
| POST, DELETE | `/push/subscriptions` | Register or remove a browser subscription |
