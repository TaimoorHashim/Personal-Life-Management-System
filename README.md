# LifeOS

LifeOS is a personal planning workspace. Phase 2 establishes accounts, preferences and the application shell. Calendar and planning modules follow the roadmap in [ARCHITECTURE.md](ARCHITECTURE.md). See [PROGRESS.md](PROGRESS.md) for verification and phase status.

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
