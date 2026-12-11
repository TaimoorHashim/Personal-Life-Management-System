# LifeOS architecture

## Environment and scope

The workspace at `D:\2027` was empty at inspection and had no Git repository. The Windows host has Node.js 24.15.0, npm 12.2.3, Git, Docker CLI, and a running MySQL80 service. TCP port 3306 is reachable on localhost. The MySQL client is installed under Program Files. Phase 2 verified MySQL 8.0.46 and administrative authentication. It checked for the proposed schema names before provisioning isolated application and test databases.

Use local MySQL with a dedicated `lifeos` database and separate migration and runtime accounts. Use `lifeos_test` for integration tests. Review migration SQL before applying it. Keep database URLs, signing keys, Web Push credentials and mail settings in ignored environment files for development and in deployment secrets for production.

## Application structure

Use an npm workspace with TypeScript throughout.

| Path | Responsibility |
| --- | --- |
| `apps/web` | React, Vite, Tailwind CSS and React Router. Feature routes share accessible forms, navigation, dialogs, loading and error states. |
| `apps/api` | Express REST API. Domain modules own request validation, authorization, business logic and Prisma queries. |
| `apps/worker` | Independent process for recurrence materialization, scheduled alert generation and delivery retries. |
| `packages/db` | Prisma schema, reviewed migrations and shared client setup. Select a Prisma release compatible with the locally verified MySQL version. |
| `packages/contracts` | Shared input validation and public DTOs. Persistence models stay server-side. |
| `docs` | Architecture, phase reports and operating decisions. |

Deploy the web app and reverse-proxy the API under the same origin. Use HTTPS in production. Run the worker as an independently supervised process. Use MySQL for the initial durable queue. FullCalendar supplies annual multi-month, monthly, weekly and daily views. Selected dates link to `/day/YYYY-MM-DD`. Load one bounded visible date range at a time. Add category labels and indicators alongside color, keyboard navigation, and light/dark themes. Global search and keyboard-accessible quick add live in the shared application shell.

## Data model

Use UUID primary keys, ownership indexes, millisecond UTC timestamps for instants, and MySQL DATE for calendar dates. Personal tables carry a mandatory user ID and a unique key on `(userId, id)` where needed for composite foreign keys. Relations between personal records reference `(userId, parentId)` to reject cross-account links even below the API layer. Store creation and update timestamps on mutable records. Soft-delete primary user content and invalidate pending work transactionally when its source is deleted. API queries exclude soft-deleted records by default.

| Entity | Main fields and relationships | Constraints and access paths |
| --- | --- | --- |
| User | Email, display name, password hash | Unique normalized email |
| UserSettings | User, IANA timezone, theme, notification preferences, daily summary time | One per user, default Asia/Karachi |
| AuthSession | User, refresh token hash, family ID, expiry, revocation | Unique token hash, index on family and expiry |
| CalendarCategory | User, name, color, category kind | Unique per-user name, default categories created with account |
| CalendarMark | User, date, category, optional label | Unique user/date/category, index on user/date |
| Event | User, category, title, description, location, UTC start/end, source timezone, priority and recurrence configuration | Index on user/start and user/end, end at or after start |
| EventOccurrence | User, event, original recurrence instant, effective start/end, cancellation and completion | Unique event/original instant, index on user/effective start |
| Goal | User, title, description, start/end dates, priority, lifecycle status, progress mode, target/current value and unit | Index on user/status/end and user/start/end, ordered dates, positive measurable target |
| GoalMilestone | User, goal, title, due date, completion timestamp | Index on user/due date and goal/order |
| Task | User, optional goal, milestone and category, title, description, start/due dates, priority and recurrence configuration | Index on user/status/due date and user/start date, milestone must belong to the linked goal |
| TaskOccurrence | User, task, original occurrence date, effective scheduled/due dates, completion and cancellation | Unique task/original date, index on user/effective due date/completion |
| SubTask | User, task, label and position | Index on task/position. Track recurring checklist completion against the occurrence through a join keyed by occurrence and subtask |
| Habit | User, title, description, start date, weekday schedule, optional archive date | Index on user/archive date |
| HabitLog | User, habit, local date, completion timestamp | Unique habit/date, index on user/date |
| DailyNote | User, local date, body | Unique user/date, supports update by date and global search |
| ReminderRule | User, event, task, goal or milestone, lead time and channel choices | Exactly one source foreign key enforced by migration SQL and service validation |
| Notification | User, kind, source link, sanitized summary, scheduled time, read time, deduplication key | Unique user/deduplication key, indexes on user/read time and user/creation time |
| PushSubscription | User, endpoint, encryption keys, state | Unique endpoint, index on user/state |
| NotificationDelivery | User, notification, channel, destination key, state, next attempt, attempt count, lease, provider reference | Unique notification/channel/destination, index on state/next attempt and state/lease expiry |
| DeliveryAttempt | User, delivery, attempt number, start/end, sanitized outcome and provider reference | Unique delivery/attempt number |

Use transaction boundaries for account provisioning, event or task recurrence edits and reminder invalidation, goal/milestone/task consistency, and notification creation with delivery rows. Validate date ranges and enum inputs on the server and mirror durable invariants with database constraints. Migrations may add check constraints or composite foreign keys using explicit SQL where required.

## Domain rules

- Treat calendar views as half-open date ranges in the user's timezone. Convert range boundaries to UTC for timed events. Date-only values remain the same when a user changes timezones. Event recurrence preserves wall-clock time in its source timezone. Generate only a bounded rolling horizon and backfill missing occurrences after downtime. Occurrence keys stay stable when an individual occurrence is moved.
- Require explicit user actions to complete events, tasks, subtasks, milestones and habits. Compute goal progress from completed eligible tasks or measurable current divided by target, clamped to 0–100%. Show overdue as a derived state for an eligible unfinished goal past its end date. Respect manually selected lifecycle statuses. A fully achieved target can display 100% while awaiting explicit completion.
- Calculate habit adherence against scheduled dates through the selected local date. Streaks count consecutive scheduled completions. An unfinished current day does not break the streak until it ends. Weekly and monthly views use the same logs.
- Dashboard and planner use authenticated per-user queries. Never Forget Again groups tomorrow's events, important dates, approaching deadlines and goal end dates, and overdue activities. Search returns bounded, typed results with links to their feature routes.

## Reminder delivery

The worker generates configured offsets and policy alerts for due-today tasks, overdue tasks, approaching deadlines and milestones, and daily plans. Rule-based deduplication keys combine the source, stable occurrence identity and rule. Policy alerts additionally include the applicable local date or threshold. Rescheduling invalidates old pending deliveries and recalculates their trigger. Workers recheck source state and preferences before dispatch.

Workers claim eligible rows in bounded batches using short MySQL transactions with row locks and skip-locked reads. Claims include an expiring lease and fencing token. Network calls run outside the transaction. Retry transient failures with exponential backoff and jitter. Permanently failed deliveries retain an outcome for diagnosis. Expired push endpoints are disabled. Use provider idempotency where supported. An external provider accepting a message immediately before the worker loses its connection can leave the outcome uncertain. Record that uncertainty and use provider reconciliation where available.

| Channel | Delivery conditions |
| --- | --- |
| In-app | Worker writes the durable inbox while the site is closed. The signed-in UI loads history and unread counts. |
| Browser push | VAPID, an HTTPS service worker, opt-in and an active subscription. The push service can reach supported devices while the site is unloaded. Browser and OS settings determine delivery when the browser is fully exited. |
| Email | Optional deployment configuration and a verified, opted-in destination. A running worker can request delivery independently of the browser. Provider acceptance and final delivery are distinct states. |

## Security and API conventions

Hash passwords with Argon2id. Use short-lived signed access JWTs, rotating opaque refresh credentials stored as hashes, and secure HttpOnly cookies. Validate issuer, audience, expiry and an active session. Apply Origin and CSRF checks to authenticated mutations. Scope every record lookup to the authenticated user ID. Use schema validation, standard security headers, request limits, bounded pagination and auth-specific throttling. Run runtime and migration connections with their respective MySQL privileges. Structured logs contain request and delivery IDs with secrets and payload bodies redacted. Return stable error codes and a request ID, and map cross-account resource requests to 404.

## Phase plan

| Phase | Deliverables and planned REST routes under /api/v1 | Exit verification |
| --- | --- | --- |
| 1 | Environment inventory, architecture, schema design, progress log | Confirm workspace and tooling, review design against requirements |
| 2 | Workspace, schema migration, auth, responsive layout and settings. `health`, `auth/{register,login,refresh,logout,me}`, `settings` | Production build, migration on isolated DB, session and account isolation tests |
| 3 | Annual/month/week/day calendar, marks and deep links. `calendar`, `calendar/marks`, `categories` | Leap/year boundaries, timezone navigation, keyboard and ownership tests |
| 4 | Event CRUD, recurrence, reminders, worker, notification center and preferences. `events`, `reminders`, `notifications`, `push/subscriptions` | Event edits and recurrence, worker downtime and recovery, concurrent claims, delivery and retry tests |
| 5 | Goals, milestones, tasks, subtasks and progress. `goals`, `goals/:id/milestones`, `tasks`, `tasks/:id/subtasks` | Progress strategies, explicit completion, recurrence, filters and cross-user relations |
| 6 | Planner, notes and habits. `planner/:date`, `notes`, `habits`, `habits/:id/logs/:date` | Notes persistence, rescheduling, streaks, weekly/monthly adherence |
| 7 | Dashboard, Never Forget Again, search and quick add. `dashboard`, `search` | Tomorrow and overdue grouping, aggregate accuracy, complete quick-add and deep-link flows |
| 8 | End-to-end hardening, responsive/accessibility checks, retention and worker observability | Integration suite, real delivery smoke tests, keyboard/mobile checks and range-query performance |

## References

- [Prisma MySQL connector](https://docs.prisma.io/docs/orm/v6/overview/databases/mysql)
- [FullCalendar React integration](https://fullcalendar.io/docs/react)
- [MySQL locking reads](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html)
