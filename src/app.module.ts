import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';
import { RedisService } from './redis/redis.service';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { Mr2Module } from './mr2/mr2.module';
import { SeguimientosModule } from './seguimientos/seguimientos.module';
import { CorreosModule } from './correos/correos.module';
import { SesionesGrupalesModule } from './sesiones-grupales/sesiones-grupales.module';

@Module({
  imports: [
    HealthModule,
    // Redis-backed so the limit holds across replicas and restarts (see the skeleton note).
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redisService: RedisService) => ({
        throttlers: [{ ttl: 60000, limit: 60 }],
        storage: new ThrottlerStorageRedisService(redisService.getClient()),
      }),
    }),
    ScheduleModule.forRoot(),
    CommonModule,
    RedisModule,
    // MasRentable2: read-only database connection + API client. Global.
    Mr2Module,
    AuthModule,
    AuditModule,
    // Outbox for every email to a company. Global.
    CorreosModule,
    SeguimientosModule,
    // Group sessions, seats, attendance links (and the one public route).
    SesionesGrupalesModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}
