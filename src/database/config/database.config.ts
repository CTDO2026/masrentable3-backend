import { registerAs } from '@nestjs/config';
import * as dotenv from 'dotenv';
import { DataSourceOptions } from 'typeorm';

dotenv.config();

/**
 * The one place connection options are resolved.
 *
 * Two things read them and they must not disagree: the app (through DatabaseModule) and the
 * TypeORM CLI (through datasource.ts, which the release-phase migration invokes). The CLI has no
 * Nest DI, so this reads process.env directly and DatabaseModule spreads the result rather than
 * rebuilding it from ConfigService.
 *
 * They used to be built separately, and the two rules drifted: the app honoured DB_SSL while
 * this file keyed SSL off ENVIRONMENT alone. The app booted happily against a non-TLS database
 * and the pre-deploy migration died with "The server does not support SSL connections" — a
 * failure that only appears in a deploy, never in local work.
 */

/** A full connection string wins outright over the discrete fields — never a merge of the two. */
const url = process.env.DATABASE_URL;

const environment = process.env.ENVIRONMENT || 'local';

/**
 * TLS to Postgres. Defaults to on everywhere except local, which is right for a managed provider
 * reached over the internet — and wrong for a provider's PRIVATE network (*.railway.internal and
 * similar), which does not terminate TLS. Set DB_SSL=false there; a mismatch surfaces as a
 * connection error while the database itself reports perfectly healthy.
 */
const ssl = process.env.DB_SSL ? process.env.DB_SSL === 'true' : environment !== 'local';

const connection = url
  ? { url }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number.parseInt(process.env.DB_PORT, 10) || 5432,
      username: process.env.DB_USERNAME || 'app',
      password: process.env.DB_PASSWORD || 'app',
      database: process.env.DB_NAME || 'app',
    };

export const databaseConfig: DataSourceOptions = {
  type: 'postgres',
  ...connection,
  synchronize: false,
  ssl: ssl ? { rejectUnauthorized: false } : false,
};

export const databaseConfigToken = registerAs('database', (): DataSourceOptions => ({ ...databaseConfig }));
