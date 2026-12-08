import { Injectable } from '@nestjs/common';
import { HealthIndicatorResult, HealthIndicatorService } from '@nestjs/terminus';
import { Mr2ApiClient } from 'src/mr2/mr2-api.client';

/** MR2's API answers AND accepts our shared secret. A wrong secret is down, not up. */
@Injectable()
export class Mr2ApiHealthIndicator {
  constructor(
    private readonly indicator: HealthIndicatorService,
    private readonly mr2: Mr2ApiClient,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const check = this.indicator.check(key);
    try {
      await this.mr2.verificar();
      return check.up();
    } catch (error) {
      return check.down({ message: String(error) });
    }
  }
}
