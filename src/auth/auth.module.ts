import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CommonModule } from '@common/common.module';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { TurnstileGuard } from '@common/guards/turnstile.guard';

@Module({
  imports: [CommonModule],
  controllers: [AuthController],
  providers: [
    JwtStrategy,
    // First: an unverified request to the public attendance form stops here, before any work.
    // Does nothing on routes without @Turnstile().
    { provide: APP_GUARD, useClass: TurnstileGuard },
    // These two run globally on EVERY route. @Public() opts a route out of auth entirely;
    // @Roles(...) narrows it beyond "any MR2 account allowed into MR3" (see ROLES_MR3).
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
