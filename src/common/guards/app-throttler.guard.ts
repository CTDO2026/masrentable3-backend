import { ExecutionContext, HttpException, Injectable, Logger } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Redis-backed rate limiting (see app.module.ts) makes the limit correct across replicas — a
 * plain in-memory ThrottlerGuard would let each replica enforce its own counter, silently
 * multiplying the effective limit by replica count. But it introduces a new failure mode: since
 * ThrottlerGuard is registered globally via APP_GUARD, EVERY request now has to reach Redis
 * before it can proceed — including GET /health, which is specifically supposed to stay up
 * regardless of what else is down. A Redis blip would otherwise 500 the entire API, which is a
 * worse outcome than the thing rate limiting protects against.
 *
 * This fails OPEN: if the storage backend itself is unreachable (a plain infra error, not an
 * HttpException), the request is allowed through and a warning is logged. A genuine
 * ThrottlerException (the limit was actually exceeded) is a normal HttpException and is
 * rethrown as-is — this only relaxes enforcement during a Redis outage, it doesn't disable it.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(AppThrottlerGuard.name);

  async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      return await super.canActivate(context);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.warn(`Rate limiter storage unreachable — allowing request through: ${error instanceof Error ? error.message : error}`);
      return true;
    }
  }
}
