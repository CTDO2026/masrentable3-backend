import * as Joi from 'joi';

export const PropertiesValidationSchema = Joi.object({
  PORT: Joi.number().default(3001),
  ENVIRONMENT: Joi.string().valid('local', 'dev', 'staging', 'prod').default('local'),
  FRONTEND_URL: Joi.string().uri().optional(),
  /**
   * Extra origins allowed through CORS, comma-separated. Unioned with FRONTEND_URL.
   * Without the right one, CORS rejects the preflight and the browser reports "Failed to
   * fetch" with NOTHING in the backend logs.
   */
  CORS_EXTRA_ORIGINS: Joi.string().optional(),

  // MasRentable3's own database: either a full URL or the discrete fields.
  DATABASE_URL: Joi.string().optional(),
  DB_HOST: Joi.string().optional(),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().optional(),
  DB_PASSWORD: Joi.string().optional(),
  DB_NAME: Joi.string().optional(),
  DB_SSL: Joi.boolean().optional(),
  DB_MIGRATIONS_RUN: Joi.boolean().optional(),

  // MasRentable2 — all required: without them this app has no users and no companies.
  MR2_DB_URL: Joi.string().required(),
  MR2_DB_SSL: Joi.boolean().optional(),
  MR2_API_URL: Joi.string().uri().required(),
  MR2_SERVICE_SECRET: Joi.string().min(32).required(),
  JWT_PUBLIC_KEY: Joi.string().required(),

  INTAKE_INTERVALO_SEGUNDOS: Joi.number().integer().min(10).optional(),

  REDIS_URL: Joi.string().required(),
});
