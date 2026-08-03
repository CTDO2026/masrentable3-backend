import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { CommonModule } from '@common/common.module';
import { UsersModule } from 'src/users/users.module';
import { RedisModule } from 'src/redis/redis.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OtpModule } from 'src/otp/otp.module';
import { AuditModule } from '@audit/audit.module';

@Module({
  imports: [CommonModule, UsersModule, RedisModule, OtpModule, AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtStrategy,
    // These two run globally on EVERY route (see their file comments) — @Public() opts a
    // route out of auth entirely, @Roles(...) narrows it beyond "any authenticated user."
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
