export const Properties = () => ({
  environment: process.env.ENVIRONMENT || 'local',
  port: process.env.PORT || 3000,
  frontend_url: process.env.FRONTEND_URL,
  /** Comma-separated extra CORS origins (preview/staging urls). Unioned with FRONTEND_URL. */
  cors_extra_origins: process.env.CORS_EXTRA_ORIGINS,

  // Database
  db_host: process.env.DB_HOST,
  db_port: parseInt(process.env.DB_PORT, 10) || 5432,
  db_username: process.env.DB_USERNAME,
  db_password: process.env.DB_PASSWORD,
  db_name: process.env.DB_NAME,

  // Email (Resend) — swap for another provider in email.service.ts if preferred
  resend_api_key: process.env.RESEND_API_KEY,
  from_email: process.env.FROM_EMAIL,
  /**
   * Non-production only. When set, every email is delivered to THIS address instead of the
   * real recipient (tagged with the intended one), so delivery can be tested without mailing
   * real users from a dev environment. Ignored entirely in production.
   */
  email_redirect_to: process.env.EMAIL_REDIRECT_TO,

  // JWT RS256 — PEM content (literal \n or real newlines)
  jwt_private_key: process.env.JWT_PRIVATE_KEY,
  jwt_public_key: process.env.JWT_PUBLIC_KEY,

  // Redis
  redis_url: process.env.REDIS_URL,

  // Super Admin seed
  super_admin_name: process.env.SUPER_ADMIN_NAME,
  super_admin_email: process.env.SUPER_ADMIN_EMAIL,
  super_admin_password: process.env.SUPER_ADMIN_PASSWORD,
});
