# NestJS Backend Skeleton

A reusable starting point for a new backend project — NestJS 11 + TypeORM + PostgreSQL + Redis,
with the infrastructure a real project needs on day one already wired up, and no business logic
baked in. Clone or fork it, extend the pieces called out below, and start building the actual
domain modules for whatever the project is.

## What's included

- **Auth**: JWT via Passport, signed with **RS256** (asymmetric — the private key never has to
  live anywhere the public key does), access + refresh tokens (refresh tokens live in Redis, not
  the JWT itself, so they can be revoked). Register / login / refresh / logout / change-password /
  me.
- **Email verification & password reset**: OTP-code based (6-digit codes, 15min TTL, 5 wrong-
  attempt lockout), fully generic — not tied to any particular signup flow.
- **Users**: role-based (`USER` / `ADMIN` / `SUPER_ADMIN` by default — extend the enum for a real
  hierarchy), admin-created accounts get a temp password + forced change-password on first login,
  self-registered accounts verify by email instead.
- **Audit log**: generic `log()` / `findByEntity()` / `findAll()` — add entity-specific joins to
  `findAll()` as domain modules take shape (see the comment in `audit.service.ts`).
- **PostgreSQL via TypeORM**: snake_case naming strategy, migrations split into `ddl/` and `dml/`
  folders, migrations run automatically on boot (`migrationsRun: true`).
- **Redis**: thin `ioredis` wrapper used for refresh tokens and rate-limit storage today — reach
  for it for caching/queues as needed. The client is configured with a `commandTimeout` so that a
  Redis outage fails fast and predictably instead of individual requests hanging for several
  seconds while ioredis retries in the background.
- **Rate limiting**: Redis-backed via `@nest-lab/throttler-storage-redis` (60 requests/60s by
  default, see `app.module.ts`) so the limit is enforced correctly across multiple deployed
  replicas instead of each instance counting independently. The global guard is wrapped
  (`AppThrottlerGuard`) to fail *open* if Redis itself is unreachable — a rate-limiter outage
  degrades to "no rate limiting" rather than 500ing every request in the app, including the health
  check.
- **Health checks**: a liveness probe at `GET /health` that stays fast and dependency-free by
  design, and a readiness probe at `GET /health/ready` that actually checks Postgres and Redis and
  returns 503 if either is down. Point your platform's health check at `/health/ready` if you want
  it to stop routing traffic to an instance that's up but can't actually serve requests.
- **Standard API envelope**: every response is `{ success, message, data?, error?, meta? }` via
  `createResponse()`, with Swagger decorators (`ApiOkResponseData`) that document the wrapped shape
  correctly.
- **Global exception handling**: Postgres constraint violations (`23505`, `23503`, etc.) are
  mapped to stable error codes instead of leaking raw driver errors.
- **Helmet, CORS** with an extra-origins allow-list for preview/staging deploys.
- **`.gitlab-ci.yml`**: install → lint → test → build → deploy, wired for a `main`/`development`
  branching model and Railway CLI deploy, plus GitLab's free-tier SAST scan and an `npm audit`
  dependency check (non-blocking by default — see the CI/CD section below).

## What's deliberately NOT included

File storage, PDF generation, spreadsheet export, CAPTCHA, and i18n are all straightforward NestJS
modules that plenty of projects need — they're just not included here because not *every* project
needs them, and it's easier to add a module than to strip one out cleanly. Add them per-project
when the actual requirement shows up.

## Getting started

1. `npm install`
2. Generate JWT RS256 keys and paste them into `.env` (see `.env.example` for the exact `openssl`
   commands).
3. `docker compose up -d --wait db redis` (or point `DB_*` / `REDIS_URL` at existing instances).
4. `npm run migrate` — runs the starter migrations (users, otp_codes, audit_logs).
5. `npm run start:dev`. Swagger docs at `http://localhost:3000/docs` (local only).
6. Optional: set `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` in `.env` to auto-create an admin on
   first boot.

## Extending for a real project

- **`RegisterDto`** (`src/auth/dtos/register.dto.ts`) is intentionally bare-bones (name/email/
  password). This is the file you'll extend immediately — add whatever fields the real
  registration form actually needs.
- **`UserRole`** (`src/users/enums/user.enum.ts`) ships with 3 generic tiers. Extend the enum and
  `CREATABLE_ROLES` together.
- **Email templates** live inline in `src/common/services/email.service.ts` (a `TEMPLATES` map)
  rather than as separate `.hbs` files — swap in a `templates/` directory + filesystem loader once
  there are more than a couple of emails to send.
- **Email provider**: `EmailService` + `ResendClient` assume Resend. Swap `resend-client.service.ts`
  for another provider's SDK if preferred — nothing else needs to change.

## CI/CD

`.gitlab-ci.yml` expects `RAILWAY_TOKEN_STAGING` / `RAILWAY_TOKEN_PRODUCTION` as protected,
environment-scoped GitLab CI/CD variables, and deploys on push to `development` (staging) / `main`
(production). Fill in the `# TODO` placeholders (Railway service ID, deploy URLs) before first use.
The `dependency-audit` job (`npm audit`) is set to `allow_failure: true` so it doesn't block the
pipeline on pre-existing advisories from day one — remove that line once the project is ready to
actually gate merges on new high/critical CVEs.
