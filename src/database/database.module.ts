import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { databaseConfigToken } from './config/database.config';
import { join } from 'node:path';

@Module({
  imports: [
    ConfigModule.forRoot({ load: [databaseConfigToken] }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const isLocal = configService.get<string>('environment') === 'local';
        return {
          type: 'postgres',
          host: configService.get<string>('db_host'),
          port: configService.get<number>('db_port'),
          username: configService.get<string>('db_username'),
          password: configService.get<string>('db_password'),
          database: configService.get<string>('db_name'),
          autoLoadEntities: true,
          synchronize: false,
          ssl: isLocal ? false : { rejectUnauthorized: false },
          namingStrategy: new SnakeNamingStrategy(),
          migrations: [join(__dirname, 'migrations', 'ddl', '*.js'), join(__dirname, 'migrations', 'dml', '*.js')],
          migrationsRun: true,
          migrationsTableName: 'schema_migrations',
          migrationsTransactionMode: 'each',
        };
      },
      inject: [ConfigService],
    }),
  ],
})
export class DatabaseModule {}
