import { registerAs } from '@nestjs/config';
import * as dotenv from 'dotenv';
import { DataSourceOptions } from 'typeorm';

dotenv.config();

export const databaseConfig: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: Number.parseInt(process.env.DB_PORT, 10) || 5432,
  username: process.env.DB_USERNAME || 'app',
  password: process.env.DB_PASSWORD || 'app',
  database: process.env.DB_NAME || 'app',
  synchronize: false,
  // Local Postgres (docker) doesn't speak SSL → disabled by default.
  // For a managed provider (RDS, Railway, etc.) with SSL, this flips on automatically
  // once ENVIRONMENT is anything other than 'local'.
  ssl: process.env.ENVIRONMENT !== 'local' ? { rejectUnauthorized: false } : false,
};

export const databaseConfigToken = registerAs('database', (): DataSourceOptions => ({ ...databaseConfig }));
