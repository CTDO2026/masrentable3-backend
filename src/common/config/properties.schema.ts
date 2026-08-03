import * as Joi from 'joi';

export const PropertiesValidationSchema = Joi.object({
  PORT: Joi.number().default(3000),
  ENVIRONMENT: Joi.string().valid('local', 'dev', 'staging', 'prod').default('local'),
  FRONTEND_URL: Joi.string().uri().optional(),
  /**
   * Extra origins allowed through CORS, comma-separated. Unioned with FRONTEND_URL.
   * Needed when the browser reaches the API from an origin that ISN'T the canonical one —
   * e.g. smoke-testing a Railway *.up.railway.app url before DNS flips to the real domain.
   * Without it, CORS rejects the preflight and the browser reports "Failed to fetch" with
   * NOTHING in the backend logs.
   */
  CORS_EXTRA_ORIGINS: Joi.string().optional(),

  // Database
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),

  // Email — RESEND_API_KEY is blank-safe on purpose: EmailService (see
  // common/services/email.service.ts) only ever calls out to Resend when ENVIRONMENT === 'prod',
  // or when EMAIL_REDIRECT_TO is set for local testing. .env.example ships this blank, so — same
  // reasoning as the SUPER_ADMIN_* fields above — it needs .allow('') on top of .optional(),
  // or every non-prod boot crashes here before the app even starts.
  RESEND_API_KEY: Joi.string().allow('').optional(),
  FROM_EMAIL: Joi.string().email().required(),
  EMAIL_REDIRECT_TO: Joi.string().email().optional(),

  // JWT RS256
  JWT_PRIVATE_KEY: Joi.string().required(),
  JWT_PUBLIC_KEY: Joi.string().required(),

  // Redis
  REDIS_URL: Joi.string().required(),

  // Super Admin seed — optional, seed is skipped if unset. allow('') matters here: an env var
  // present but blank (as in .env.example) is a different case from the var being absent
  // entirely, and Joi's .optional() alone only covers the latter.
  SUPER_ADMIN_NAME: Joi.string().allow('').optional(),
  SUPER_ADMIN_EMAIL: Joi.string().email().allow('').optional(),
  SUPER_ADMIN_PASSWORD: Joi.string().allow('').optional(),
});
