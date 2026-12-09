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

  /** The MR2 direccionamiento whose signed actas become follow-ups here. */
  mr2_direccionamiento_seguimiento_id: process.env.MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID || null,
  /** How often the intake looks for newly signed actas with a follow-up plan. */
  intake_intervalo_segundos: Number.parseInt(process.env.INTAKE_INTERVALO_SEGUNDOS ?? '', 10) || 60,

  // Redis — rate-limit counters only (refresh tokens live in MR2).
  redis_url: process.env.REDIS_URL,

  // ── Email (the companies in the follow-up plan) ───────────────────────────────────────
  /** Blank is allowed: mail is only really sent in prod or with EMAIL_REDIRECT_TO. */
  resend_api_key: process.env.RESEND_API_KEY,
  from_email: process.env.FROM_EMAIL,
  /** Outside prod, deliver every email to this address instead of the company's. */
  email_redirect_to: process.env.EMAIL_REDIRECT_TO,

  /** Cloudflare Turnstile, on the public attendance form. Required in prod. */
  turnstile_secret_key: process.env.TURNSTILE_SECRET_KEY,

  /**
   * How long an attendance link stays open after a session ends, in minutes. Also how early
   * it opens: a quarter of this before the start, so people arriving early can register.
   */
  /**
   * Key the attendance-link tokens are derived from (HMAC of the link's id). Lets staff show a
   * link again without storing it. Rotating it invalidates every open link.
   */
  asistencia_enlace_secreto: process.env.ASISTENCIA_ENLACE_SECRETO,
  asistencia_gracia_minutos: Number.parseInt(process.env.ASISTENCIA_GRACIA_MINUTOS ?? '', 10) || 60,
});
