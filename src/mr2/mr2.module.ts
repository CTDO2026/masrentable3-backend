import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { MR2 } from './mr2.constants';
import { MR2_ENTITIES } from './entities/mr2.entities';
import { Mr2LecturaService } from './mr2-lectura.service';
import { Mr2ApiClient } from './mr2-api.client';
import { Mr2SchemaCheck } from './mr2-schema.check';
import { SincronizacionMr2Service } from './sincronizacion-mr2.service';

/**
 * Everything MasRentable3 knows about MasRentable2: a read-only connection to its database,
 * and a client for its API.
 *
 * The connection is a second, named TypeORM data source (`mr2`) that is kept apart from
 * MasRentable3's own:
 * - **Explicit `entities`, never `autoLoadEntities`.** Our own entities must never be
 *   registered against MR2's database, and MR2's never against ours.
 * - **No migrations, no synchronize.** MR2 owns its schema. Nothing here can alter it, even by
 *   accident.
 * - **Read-only twice over.** The `mr3_lector` role is SELECT-only, and the session also opens
 *   every transaction read-only. A write that slipped through would fail at the database
 *   either way.
 * - **A small pool and a statement timeout.** This is someone else's production database.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      name: MR2,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        name: MR2,
        type: 'postgres',
        url: config.get<string>('mr2_db_url'),
        ssl: config.get<boolean>('mr2_db_ssl') ? { rejectUnauthorized: false } : false,
        entities: MR2_ENTITIES,
        synchronize: false,
        migrationsRun: false,
        migrations: [],
        namingStrategy: new SnakeNamingStrategy(),
        extra: {
          max: 5,
          options: '-c default_transaction_read_only=on -c statement_timeout=15000',
        },
      }),
    }),
    TypeOrmModule.forFeature(MR2_ENTITIES, MR2),
  ],
  providers: [Mr2LecturaService, Mr2ApiClient, Mr2SchemaCheck, SincronizacionMr2Service],
  exports: [Mr2LecturaService, Mr2ApiClient, SincronizacionMr2Service, TypeOrmModule],
})
export class Mr2Module {}
