import { BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from 'src/redis/redis.service';
import { User } from 'src/users/entities/user.entity';
import { RegisterDto } from './dtos/register.dto';
import { AuthResponseDto, UserProfileDto } from './dtos/auth-response.dto';
import * as bcrypt from 'bcrypt';
import { UserRole } from 'src/users/enums/user.enum';
import { LoginDto } from './dtos/login.dto';
import { RefreshDto } from './dtos/refresh.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { randomUUID } from 'crypto';
import { UsersService } from 'src/users/users.service';
import { OtpService } from 'src/otp/otp.service';
import { OtpType } from 'src/otp/enums/otp.enum';
import { ResetPasswordDto } from 'src/otp/dtos/reset-password.dto';
import { AuditService } from '@audit/audit.service';
import { AuditAction } from '@audit/enums/audit.enum';
import { EmailService } from '@common/services/email.service';
import { ChangePasswordDto } from './dtos/change-password.dto';

const BCRYPT_SALT_ROUNDS = 12;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const REFRESH_PREFIX = 'refresh_token:';
/** Constant-time delay to prevent email-enumeration timing on reset-password. */
const timingSafeDelay = () => new Promise<void>((resolve) => setTimeout(resolve, 200));

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly usersService: UsersService,
    private readonly otpService: OtpService,
    private readonly auditService: AuditService,
    private readonly emailService: EmailService,
  ) {}

  async checkEmailAvailable(email: string): Promise<{ available: boolean }> {
    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new ConflictException({ code: 'EMAIL_IN_USE', message: 'This email is already registered' });
    }
    return { available: true };
  }

  /**
   * Self-registration. Deliberately minimal — see RegisterDto's comment. Does NOT issue
   * tokens: the user must verify their email (see verifyEmail) before their account is
   * fully usable, so login enforces emailVerifiedAt for non-admin-created accounts.
   */
  async register(dto: RegisterDto): Promise<{ email: string }> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) throw new ConflictException({ code: 'EMAIL_IN_USE', message: 'Email already registered' });

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const user = await this.usersService.createUser(dto.name, dto.email, passwordHash, UserRole.USER);

    await this.auditService.log({
      action: AuditAction.CREATE,
      entityName: 'users',
      entityId: user.id,
      changedBy: user.id,
      newValue: { email: user.email, role: user.role },
    });

    await this.otpService.generate(user.id, user.email, OtpType.EMAIL_VERIFICATION);

    return { email: user.email };
  }

  async login(dto: LoginDto): Promise<AuthResponseDto> {
    const user = await this.usersService.findByEmailWithPassword(dto.email);
    const valid = !!user && (await bcrypt.compare(dto.password, user.passwordHash));

    if (!valid) {
      throw new UnauthorizedException({ message: 'Invalid credentials', error: 'INVALID_CREDENTIALS' });
    }
    if (!user.isActive) {
      throw new UnauthorizedException({ message: 'Account inactive', error: 'ACCOUNT_INACTIVE' });
    }
    // Admin-created accounts (mustChangePassword=true) skip the emailVerified check — they
    // haven't gone through the verification flow yet. They get a restricted JWT and must
    // call POST /auth/change-password next.
    if (!user.mustChangePassword && !user.emailVerifiedAt) {
      throw new UnauthorizedException({ message: 'Account not verified', error: 'UNVERIFIED_ACCOUNT' });
    }

    await this.auditService.log({
      action: AuditAction.LOGIN,
      entityName: 'users',
      entityId: user.id,
      changedBy: user.id,
    });

    return this.issueTokens(user);
  }

  async refresh(dto: RefreshDto): Promise<AuthResponseDto> {
    const userId = await this.redis.get(`${REFRESH_PREFIX}${dto.refreshToken}`);
    if (!userId) {
      throw new UnauthorizedException({ message: 'Invalid or expired refresh token', error: 'INVALID_REFRESH_TOKEN' });
    }
    const user = await this.usersService.findById(userId);
    if (!user?.isActive) {
      throw new UnauthorizedException({ message: 'User not found or inactive', error: 'USER_NOT_FOUND' });
    }
    if (!user.mustChangePassword && !user.emailVerifiedAt) {
      await this.redis.del(`${REFRESH_PREFIX}${dto.refreshToken}`);
      throw new UnauthorizedException({ message: 'Account not verified', error: 'UNVERIFIED_ACCOUNT' });
    }
    await this.redis.del(`${REFRESH_PREFIX}${dto.refreshToken}`);
    return this.issueTokens(user);
  }

  async logout(refreshToken: string, actorId: string): Promise<void> {
    const userId = await this.redis.get(`${REFRESH_PREFIX}${refreshToken}`);

    // Only delete the token if it belongs to the requesting user. Silently ignore
    // mismatches or expired keys to avoid leaking session state.
    if (!userId || userId !== actorId) return;
    await this.redis.del(`${REFRESH_PREFIX}${refreshToken}`);
    await this.auditService.log({
      action: AuditAction.LOGOUT,
      entityName: 'users',
      entityId: actorId,
      changedBy: actorId,
    });
  }

  async verifyEmail(dto: { email: string; code: string }): Promise<void> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) return; // silently succeed for unknown emails to avoid enumeration
    if (user.emailVerifiedAt) return; // already verified — no-op
    const valid = await this.otpService.verify(user.id, dto.code, OtpType.EMAIL_VERIFICATION);
    if (!valid) {
      throw new UnauthorizedException({ message: 'Invalid or expired code', error: 'INVALID_OTP' });
    }
    await this.usersService.markEmailVerified(user.id);
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: user.id,
      changedBy: user.id,
      metadata: { event: 'EMAIL_VERIFIED' },
    });
  }

  async resendVerification(dto: { email: string }): Promise<void> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || user.emailVerifiedAt) return; // silently succeed
    await this.otpService.generate(user.id, dto.email, OtpType.EMAIL_VERIFICATION);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);
    if (!user) return;
    await this.otpService.generate(user.id, email, OtpType.PASSWORD_RESET);
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      // Equalize response time so attackers cannot distinguish "unknown email" from "wrong OTP".
      await timingSafeDelay();
      throw new UnauthorizedException({ message: 'Invalid code', error: 'INVALID_OTP' });
    }
    const valid = await this.otpService.verify(user.id, dto.code, OtpType.PASSWORD_RESET);
    if (!valid) throw new UnauthorizedException({ message: 'Invalid or expired code', error: 'INVALID_OTP' });
    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_SALT_ROUNDS);
    await this.usersService.updatePassword(user.id, passwordHash);
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: user.id,
      changedBy: user.id,
      metadata: { event: 'PASSWORD_RESET' },
    });
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<AuthResponseDto> {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user) throw new BadRequestException({ message: 'User not found', error: 'USER_NOT_FOUND' });

    const valid = await bcrypt.compare(dto.tempPassword, user.passwordHash);
    if (!valid) {
      throw new BadRequestException({
        message: user.mustChangePassword ? 'The temporary password is incorrect' : 'The current password is incorrect',
        error: 'CURRENT_PASSWORD_INVALID',
      });
    }

    if (dto.tempPassword === dto.newPassword) {
      throw new BadRequestException({ message: 'The new password must be different', error: 'TEMP_PASSWORD_CONFLICT' });
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_SALT_ROUNDS);
    await this.usersService.updatePassword(user.id, passwordHash);
    await this.usersService.setMustChangePassword(user.id, false);
    await this.usersService.markEmailVerified(user.id);

    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: user.id,
      changedBy: user.id,
      metadata: { event: 'PASSWORD_CHANGE' },
    });

    // Re-issue tokens so the new JWT has mustChangePassword: false.
    const updated = await this.usersService.findById(user.id);
    return this.issueTokens(updated);
  }

  private async issueTokens(user: User): Promise<AuthResponseDto> {
    const payload: JwtPayload = {
      sub: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };

    const accessToken = this.jwt.sign(payload);
    const refreshToken = randomUUID();
    await this.redis.set(`${REFRESH_PREFIX}${refreshToken}`, user.id, REFRESH_TTL_SECONDS);

    const profile: UserProfileDto = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };

    return { accessToken, refreshToken, user: profile };
  }
}
