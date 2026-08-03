import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: RedisService,
      useFactory: (configService: ConfigService) => new RedisService(configService.get<string>('redis_url')),
      inject: [ConfigService],
    },
  ],
  exports: [RedisService],
})
export class RedisModule {}
