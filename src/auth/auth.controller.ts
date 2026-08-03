import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createResponse } from '@common/mapper/api-response.mapper';
import { ApiOkResponseData } from '@common/decorators/api-response.decorator';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { AuthResponseDto, UserProfileDto } from './dtos/auth-response.dto';
import { LoginDto } from './dtos/login.dto';
import { RefreshDto } from './dtos/refresh.dto';
import { RegisterDto } from './dtos/register.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { VerifyEmailDto } from 'src/otp/dtos/verify-email.dto';
import { ResendVerificationDto } from 'src/otp/dtos/resend-verification.dto';
import { ForgotPasswordDto } from 'src/otp/dtos/forgot-password.dto';
import { ResetPasswordDto } from 'src/otp/dtos/reset-password.dto';
import { ChangePasswordDto } from './dtos/change-password.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('check-email')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'Check whether an email address is available for registration' })
  async checkEmail(@Body() dto: { email: string }) {
    const data = await this.authService.checkEmailAvailable(dto.email?.trim().toLowerCase());
    return createResponse({ success: true, message: 'Email available', data });
  }

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'Self-register a new account (role: USER)' })
  async register(@Body() dto: RegisterDto) {
    const data = await this.authService.register(dto);
    return createResponse({ success: true, message: 'Account created. Check your email to verify it.', data });
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'Authenticate and receive tokens' })
  @ApiOkResponseData(AuthResponseDto)
  async login(@Body() dto: LoginDto) {
    const data = await this.authService.login(dto);
    return createResponse({ success: true, message: 'Login successful', data });
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and receive a new token pair' })
  @ApiOkResponseData(AuthResponseDto)
  async refresh(@Body() dto: RefreshDto) {
    const data = await this.authService.refresh(dto);
    return createResponse({ success: true, message: 'Tokens refreshed', data });
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Invalidate a refresh token' })
  async logout(@Body() dto: RefreshDto, @CurrentUser() actor: JwtPayload) {
    await this.authService.logout(dto.refreshToken, actor.sub);
    return createResponse({ success: true, message: 'Logged out' });
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Change temporary password (requires bearer token from login with temp password)' })
  async changePassword(@CurrentUser() actor: JwtPayload, @Body() dto: ChangePasswordDto) {
    const data = await this.authService.changePassword(actor.sub, dto);
    return createResponse({ success: true, message: 'Password updated', data });
  }

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Return current authenticated user profile (from the JWT — no DB round-trip)' })
  @ApiOkResponseData(UserProfileDto)
  me(@CurrentUser() user: JwtPayload) {
    const data: UserProfileDto = {
      id: user.sub,
      name: user.name,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };
    return createResponse({ success: true, message: 'Profile retrieved', data });
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify email address with OTP code' })
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    await this.authService.verifyEmail(dto);
    return createResponse({ success: true, message: 'Email verified successfully' });
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resend email verification OTP' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    await this.authService.resendVerification(dto);
    return createResponse({ success: true, message: 'If that email exists and is unverified, a code was sent' });
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'Request a password reset code' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    await this.authService.forgotPassword(dto.email);
    return createResponse({ success: true, message: 'If that email exists, a code was sent' });
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'Reset password using OTP code' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto);
    return createResponse({ success: true, message: 'Password updated' });
  }
}
