import { Injectable } from '@nestjs/common';
import { HealthIndicatorResult, HealthIndicatorService } from '@nestjs/terminus';
import { RedisService } from 'src/redis/redis.service';

const PING_TIMEOUT_MS = 1000;

@Injectable()
export class RedisHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly redisService: RedisService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    try {
      // Bounded independently of RedisService's own retry settings — this endpoint needs to
      // answer fast regardless, since it's what tells Railway whether to keep routing traffic here.
      await Promise.race([
        this.redisService.ping(),
        new Promise((_resolve, reject) => setTimeout(() => reject(new Error('Redis ping timed out')), PING_TIMEOUT_MS)),
      ]);
      return indicator.up();
    } catch (error) {
      return indicator.down({ message: error instanceof Error ? error.message : 'Redis ping failed' });
    }
  }
}
