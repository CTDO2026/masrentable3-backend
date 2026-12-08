export const Properties = () => ({
  environment: process.env.ENVIRONMENT || 'local',
  port: process.env.PORT || 3001,
  frontend_url: process.env.FRONTEND_URL,
  /** Comma-separated extra CORS origins (preview/staging urls). Unioned with FRONTEND_URL. */
  cors_extra_origins: process.env.CORS_EXTRA_ORIGINS,

  // ── MasRentable3's own database ─────────────────────────────────────────────────────
  // Connection options themselves are resolved in database/config/database.config.ts, the
  // single place both the app and the migration CLI read them from.
  /**
   * Whether the app runs pending migrations on boot. Off outside local: deployed environments
   * migrate once in a release step, because TypeORM takes no lock and two replicas would race.
   * This only ever applies to MasRentable3's OWN database — the `mr2` connection has no
   * migrations at all (see mr2/mr2-database.module.ts).
   */
  db_migrations_run: process.env.DB_MIGRATIONS_RUN
    ? process.env.DB_MIGRATIONS_RUN === 'true'
    : (process.env.ENVIRONMENT || 'local') === 'local',

  // ── MasRentable2 ────────────────────────────────────────────────────────────────────
  /**
   * MasRentable2's Postgres, as the SELECT-only `mr3_lector` role (MR2 repo:
   * scripts/sql/mr3-lector.sql). Reads only. Every write to MR2 goes through its API.
   */
  mr2_db_url: process.env.MR2_DB_URL,
  /** TLS to MR2's Postgres. Same rule as our own: on except local, unless told otherwise. */
  mr2_db_ssl: process.env.MR2_DB_SSL ? process.env.MR2_DB_SSL === 'true' : (process.env.ENVIRONMENT || 'local') !== 'local',
  /** MR2's API base, including its `api/v1` prefix. */
  mr2_api_url: process.env.MR2_API_URL,
  /** The shared secret MR2 knows as MR3_SERVICE_SECRET. Sent in `x-servicio-secreto`. */
  mr2_service_secret: process.env.MR2_SERVICE_SECRET,

  /**
   * MR2's JWT PUBLIC key. MasRentable3 issues no tokens: people log in to MR2, and the access
   * token MR2 signs is the one this API accepts. There is deliberately no private key here.
   */
  jwt_public_key: process.env.JWT_PUBLIC_KEY,

  /** How often the intake looks for newly signed actas with a follow-up plan. */
  intake_intervalo_segundos: Number.parseInt(process.env.INTAKE_INTERVALO_SEGUNDOS ?? '', 10) || 60,

  // Redis — rate-limit counters only (refresh tokens live in MR2).
  redis_url: process.env.REDIS_URL,
});
