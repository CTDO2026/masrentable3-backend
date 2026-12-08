import { Public } from '@auth/decorators/public.decorator';
import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MR2 } from 'src/mr2/mr2.constants';
import { RedisHealthIndicator } from './indicators/redis.health';
import { Mr2ApiHealthIndicator } from './indicators/mr2-api.health';

export class HealthCheckDto {
  @ApiProperty({ example: 'ok' })
  status: string;

  @ApiProperty({ example: 'local', description: 'Current ENVIRONMENT variable' })
  environment: string;

  @ApiProperty({ example: '2026-05-15T12:34:56.789Z', description: 'Server timestamp (ISO 8601)' })
  timestamp: string;

  @ApiProperty({ example: 1234.56, description: 'Process uptime in seconds' })
  uptime: number;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly mr2Api: Mr2ApiHealthIndicator,
    @InjectDataSource(MR2) private readonly mr2Db: DataSource,
  ) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Liveness probe',
    description:
      'Returns service status, environment and uptime — does NOT touch Postgres or Redis, so it stays fast and cheap even if a dependency is degraded. ' +
      'Use this for "is the process alive" checks. For "is this instance actually able to serve traffic," use GET /health/ready instead.',
  })
  @ApiOkResponse({ type: HealthCheckDto, description: 'Service is up' })
  check(): HealthCheckDto {
    return {
      status: 'ok',
      environment: process.env.ENVIRONMENT,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }

  @Public()
  @Get('ready')
  @HealthCheck()
  @ApiOperation({
    summary: 'Readiness probe',
    description:
      "Pings our Postgres, Redis, MasRentable2's Postgres and MasRentable2's API; 503 if any is unreachable. Point Railway's health check " +
      'here instead of at GET /health if you want it to actually stop routing traffic to an instance ' +
      "whose database connection died — a liveness check alone can't detect that, since the process is " +
      'still technically "up" while every real request fails.',
  })
  ready() {
    return this.health.check([
      async () => this.db.pingCheck('database', { timeout: 1000 }),
      async () => this.redis.isHealthy('redis'),
      // MasRentable2: its database as mr3_lector, and its API with our shared secret. Without
      // either, this app has no users, no companies and no way to write back.
      async () => this.db.pingCheck('mr2_database', { connection: this.mr2Db, timeout: 1000 }),
      async () => this.mr2Api.isHealthy('mr2_api'),
    ]);
  }
}
