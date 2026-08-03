import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { databaseConfig } from './database.config';

const migrationsConnection = new DataSource({
  ...databaseConfig,
  migrations: [join(__dirname, '../', 'migrations/{ddl,dml}/*{.ts,.js}')],
  dropSchema: false,
  logging: true,
  logger: 'file',
  migrationsTableName: 'schema_migrations',
  migrationsTransactionMode: 'each',
});

export default migrationsConnection;
