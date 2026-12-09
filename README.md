# MasRentable3 — API

Follow-up plans for companies attended in **MasRentable2** (MR2). A company enters MasRentable3
when the consultant ticks *plan de seguimiento* in the MR2 acta and the empresario signs it.

NestJS 11 + TypeORM + PostgreSQL + Redis, from the same skeleton as MR2's backend.

## How it relates to MasRentable2

The coupling runs **one way**. MasRentable3 reads and calls MR2. MR2 never calls MasRentable3
and holds no MasRentable3 URL or credential.

| Need | How | Where |
| --- | --- | --- |
| Read MR2 data (companies, actas, users) | Directly from MR2's Postgres, as the SELECT-only role `mr3_lector` | `src/mr2/` (`Mr2LecturaService`) |
| Write to MR2 | MR2's API under `/servicio-mr3/*`, with a shared secret | `src/mr2/mr2-api.client.ts` |
| Log in | With the MR2 account. MR2 issues the token; this API verifies it with MR2's **public** key | `src/auth/strategies/jwt.strategy.ts` |
| MasRentable3's own data | Its own Postgres and migrations | `src/seguimientos/`, `src/database/` |

- **No accounts here.** There is no `users` table, no login, no refresh and no password change.
  `JwtStrategy` re-reads the MR2 user on every request, so a deactivation or role change in
  MR2 applies at once.
- **No copies of MR2 data.** Rows here store MR2 uuids (no cross-database FKs). Names and
  states are read live, so they cannot drift.
- **Schema drift fails the boot.** `Mr2SchemaCheck` compares every mirrored column in
  `src/mr2/entities/mr2.entities.ts` with what `mr3_lector` can see. A rename in MR2, or a grant
  missing from MR2's `scripts/sql/mr3-lector.sql`, stops the deploy with the column named.
  To mirror a new column, add it to the entity **and** grant it in MR2's script.
- **Intake.** `SeguimientosIntakeService` polls MR2 for signed actas with the plan
  (`INTAKE_INTERVALO_SEGUNDOS`, default 60) and creates one `seguimiento` per acta. It is
  idempotent (UNIQUE `sesion_id`), so overlap windows, retries and several replicas are all
  safe. `POST /api/v1/seguimientos/intake` runs a pass immediately.
- **Writes to MR2** need the acting user: pass `actuadoPor: user.sub` to `Mr2ApiClient`. MR2
  then applies that person's role and entidad scope and audits under their id. Add the route on
  MR2's `ServicioMr3Controller` first.
- **Follow-up progress goes back to MR2** for its dashboard and its "Base del hito con
  seguimiento" report. Database triggers (migration 005) mark a follow-up in
  `sincronizaciones_mr2` whenever it, one of its seats, or the date or title of a session it
  sits in changes. `SincronizacionMr2Service` sends a full snapshot every 15 s to MR2's
  `PUT /servicio-mr3/seguimientos`, the one MR2 write with no acting user. It retries with
  backoff and never gives up, so MR2's copy converges. `POST /api/v1/seguimientos/sincronizar-mr2`
  (SUPER_USER) queues every follow-up again. Deploy MR2's side first; until then the pushes
  just retry.

## Getting started

1. `npm ci`
2. MR2 running locally (its API on :3000, its Postgres on :7600), with:
   - `MR3_SERVICE_SECRET` set in MR2's `.env` (at least 32 chars);
   - the `mr3_lector` role created from MR2's `scripts/sql/mr3-lector.sql`.
3. `cp .env.example .env`, then fill in:
   - `MR2_DB_URL` with `mr3_lector`'s password;
   - `MR2_SERVICE_SECRET` with the same value as MR2's `MR3_SERVICE_SECRET`;
   - `JWT_PUBLIC_KEY` with MR2's public key.
4. `npm run dev`. It starts this app's Postgres (:7610) and Redis (:7611) and runs on :3001.
   Migrations run on boot locally. Swagger is at `http://localhost:3001/docs`.

`/health/ready` checks this app's Postgres and Redis, MR2's Postgres, and MR2's API with the
secret.

## Deploying

- Run migrations in a release step (`npm run migrate:prod`) with `DB_MIGRATIONS_RUN` unset.
  That applies only to this app's own database: the `mr2` connection has no migrations.
- MR2's Postgres must be reachable from wherever this runs: Railway's private network if it is
  in the same project, otherwise MR2's public proxy over TLS.
- Add this app's frontend origin to MR2's `CORS_EXTRA_ORIGINS`, and its hostname to MR2's
  Turnstile widget. The frontend logs in against MR2's API.
