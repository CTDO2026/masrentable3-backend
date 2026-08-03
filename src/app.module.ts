import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { APP_GUARD } from '@nestjs/core';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';
import { RedisService } from './redis/redis.service';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { OtpModule } from './otp/otp.module';
import { SeederModule } from '@database/seeds/seed.module';

@Module({
  imports: [
    HealthModule,
    // Storage backend matters here, not just the limit: the default (no `storage` option) keeps
    // counters in-process. The moment this runs as more than one Railway replica, each instance
    // enforces the limit independently — N replicas silently means N× the intended rate — and
    // every redeploy resets everyone's counters to zero. Backing it with Redis (already a
    // dependency for refresh tokens) makes the limit real across replicas and restarts.
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redisService: RedisService) => ({
        throttlers: [{ ttl: 60000, limit: 60 }],
        storage: new ThrottlerStorageRedisService(redisService.getClient()),
      }),
    }),
    CommonModule,
    RedisModule,
    UsersModule,
    AuthModule,
    AuditModule,
    OtpModule,
    SeederModule,
    // Add your domain modules here as the project grows.
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class AppModule {}
