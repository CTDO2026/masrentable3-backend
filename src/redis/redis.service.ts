import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(url: string) {
    this.client = new Redis(url, {
      // ioredis's own defaults (maxRetriesPerRequest: 20) mean a command issued during an outage
      // sits queued for 10-20+ seconds before finally rejecting — every caller (rate limiting,
      // health checks, refresh-token lookups) would appear to hang rather than fail, which is
      // worse than a clean, fast error.
      //
      // maxRetriesPerRequest + retryStrategy alone are NOT enough: retryStrategy's backoff climbs
      // toward its cap as reconnect attempts keep failing during a sustained outage, and
      // maxRetriesPerRequest counts against however long that backoff currently is — so "a couple
      // of quick retries" quietly turns into several seconds once the outage has lasted a while
      // (measured: climbed from ~1s right after the outage started to 5-7s a few seconds later).
      // commandTimeout bounds every individual command by a wall-clock deadline instead, so the
      // wait stays flat and predictable no matter how long Redis has been down or how far the
      // reconnect backoff has climbed.
      commandTimeout: 750,
      maxRetriesPerRequest: 1,
      retryStrategy: (times) => Math.min(times * 200, 2000),
    });
    this.client.on('connect', () => this.logger.log('Redis connected'));
    this.client.on('error', (err) => this.logger.error('Redis error', err));
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) {
      await this.client.set(key, value, 'EX', ttlSeconds);
    } else {
      await this.client.set(key, value);
    }
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(key);
    return result === 1;
  }

  /** Raw ioredis client — for callers that need it directly (rate-limit storage, health checks). */
  getClient(): Redis {
    return this.client;
  }

  /** Used by the /health/ready check. Resolves to 'PONG' or throws if Redis is unreachable. */
  async ping(): Promise<string> {
    return this.client.ping();
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
