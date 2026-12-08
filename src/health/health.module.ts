import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { RedisModule } from 'src/redis/redis.module';
import { HealthController } from './health.controller';
import { RedisHealthIndicator } from './indicators/redis.health';
import { Mr2ApiHealthIndicator } from './indicators/mr2-api.health';

@Module({
  imports: [TerminusModule, RedisModule],
  controllers: [HealthController],
  providers: [RedisHealthIndicator, Mr2ApiHealthIndicator],
})
export class HealthModule {}
