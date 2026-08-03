# NestJS Backend Skeleton

Reusable starting point for new projects — lifted from `masrentable-core` and stripped of every business-specific piece (companies, cohorts, diagnosis, meetings, etc.), keeping the infrastructure that's genuinely reusable.

## What's included

- **Auth**: JWT via Passport, signed with **RS256** (asymmetric — the private key never has to live anywhere the public key does), access + refresh tokens (refresh tokens live in Redis, not the JWT itself, so they can be revoked). Register / login / refresh / logout / change-password / me.
- **Email verification & password reset**: OTP-code based (6-digit codes, 15min TTL, 5 wrong-attempt lockout), fully generic — not tied to any business flow.
- **Users**: role-based (`USER` / `ADMIN` / `SUPER_ADMIN` by default — extend the enum for your real hierarchy), admin-created accounts get a temp password + forced change-password on first login, self-registered accounts verify by email instead.
- **Audit log**: generic `log()` / `findByEntity()` / `findAll()` — add entity-specific joins to `findAll()` as your domain modules take shape (see the comment in `audit.service.ts`).
- **PostgreSQL via TypeORM**: snake_case naming strategy, migrations split into `ddl/` and `dml/` folders, migrations run automatically on boot (`migrationsRun: true`).
- **Redis**: thin `ioredis` wrapper, used for refresh tokens today — reach for it for caching/rate-limiting/queues as needed.
- **Standard API envelope**: every response is `{ success, message, data?, error?, meta? }` via `createResponse()`, with Swagger decorators (`ApiOkResponseData`) that document the wrapped shape correctly.
- **Global exception handling**: Postgres constraint violations (`23505`, `23503`, etc.) are mapped to stable error codes instead of leaking raw driver errors.
- **Health check**, **rate limiting** (`@nestjs/throttler`), **Helmet**, CORS with an extra-origins allow-list for preview/staging deploys.
- **`.gitlab-ci.yml`**: install → lint → test → build → deploy, wired for the `main`/`development` branching model and Railway CLI deploy — see the project's DevOps pipeline blueprint doc for the full rationale.

## What's deliberately NOT included

These were business-specific to MasRentable (Cloudflare R2 storage, PDF generation via Puppeteer, XLSX export, Cloudflare Turnstile captcha, Firebase legacy password migration, i18n) or added real complexity for no generic benefit. Add them back per-project if needed — they're straightforward NestJS modules, just not ones every project needs.

## Getting started

1. `npm install`
2. Generate JWT RS256 keys and paste them into `.env` (see `.env.example` for the exact `openssl` commands).
3. `docker compose up -d --wait db redis` (or point `DB_*`/`REDIS_URL` at existing instances).
4. `npm run migrate` — runs the 3 starter migrations (users, otp_codes, audit_logs).
5. `npm run start:dev`. Swagger docs at `http://localhost:3000/docs` (local only).
6. Optional: set `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` in `.env` to auto-create an admin on first boot.

## Extending for a real project

- **`RegisterDto`** (`src/auth/dtos/register.dto.ts`) is intentionally bare-bones (name/email/password). This is the one file you will extend immediately — add whatever business fields the real registration form needs, the way MasRentable's did for company registration.
- **`UserRole`** (`src/users/enums/user.enum.ts`) ships with 3 generic tiers. Extend the enum and `CREATABLE_ROLES` together.
- **Email templates** live inline in `src/common/services/email.service.ts` (a `TEMPLATES` map) rather than as separate `.hbs` files — swap in a `templates/` directory + filesystem loader once you have more than a couple of emails to send (MasRentable's `email.service.ts` is the reference for that pattern).
- **Email provider**: `EmailService` + `ResendClient` assume Resend. Swap `resend-client.service.ts` for another provider's SDK if preferred — nothing else needs to change.

## CI/CD

`.gitlab-ci.yml` expects `RAILWAY_TOKEN_STAGING` / `RAILWAY_TOKEN_PRODUCTION` as protected, environment-scoped GitLab CI/CD variables, and deploys on push to `development` (staging) / `main` (production). Fill in the `# TODO` placeholders (Railway service ID, deploy URLs) before first use. Full rationale in the DevOps pipeline blueprint doc from the same conversation this skeleton was built in.
