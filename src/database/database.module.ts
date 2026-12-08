import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { databaseConfig, databaseConfigToken } from './config/database.config';
import { join } from 'node:path';

@Module({
  imports: [
    ConfigModule.forRoot({ load: [databaseConfigToken] }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        return {
          /**
           * Connection and TLS come from database.config.ts rather than being rebuilt from
           * ConfigService here. The TypeORM CLI reads that same file for the release-phase
           * migration, and when the two were built separately their rules drifted — the app
           * honoured DB_SSL while the CLI keyed off ENVIRONMENT, so the app booted and the
           * pre-deploy migration failed against the very same database.
           */
          ...databaseConfig,
          autoLoadEntities: true,
          namingStrategy: new SnakeNamingStrategy(),
          migrations: [join(__dirname, 'migrations', 'ddl', '*.js'), join(__dirname, 'migrations', 'dml', '*.js')],
          // Off outside local — see the db_migrations_run note in common/config/properties.ts.
          // Deployed environments migrate once in a release step, not once per replica.
          migrationsRun: configService.get<boolean>('db_migrations_run'),
          migrationsTableName: 'schema_migrations',
          migrationsTransactionMode: 'each',
        };
      },
      inject: [ConfigService],
    }),
  ],
})
export class DatabaseModule {}
