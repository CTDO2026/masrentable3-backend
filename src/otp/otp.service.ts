import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OtpCode } from './entities/otp.entity';
import { IsNull, Repository } from 'typeorm';
import { EmailService } from '@common/services/email.service';
import { ConfigService } from '@nestjs/config';
import { OtpType } from './enums/otp.enum';
import { AuditService } from '@audit/audit.service';
import { AuditAction } from '@audit/enums/audit.enum';
import { randomInt } from 'crypto';

const OTP_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectRepository(OtpCode)
    private readonly repo: Repository<OtpCode>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async generate(userId: string, email: string, type: OtpType): Promise<void> {
    // Invalidate any previous unused codes of the same type.
    await this.repo.update({ user: { id: userId }, type, usedAt: IsNull() }, { usedAt: new Date() });

    const code = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

    await this.repo.save(this.repo.create({ user: { id: userId }, code, type, expiresAt }));

    const isLocal = this.configService.get<string>('environment') === 'local';

    if (isLocal) {
      this.logger.log(`[OTP] ${type} code for ${email}: ${code} (expires in ${OTP_TTL_MINUTES}min)`);
    } else {
      const isVerification = type === OtpType.EMAIL_VERIFICATION;
      await this.emailService.sendEmail({
        to: email,
        subject: isVerification ? 'Verify your email' : 'Reset your password',
        templateName: isVerification ? 'otp-verification' : 'otp-password-reset',
        templateData: { code, expiresInMinutes: String(OTP_TTL_MINUTES) },
      });
    }
  }

  async verify(userId: string, code: string, type: OtpType): Promise<boolean> {
    const otp = await this.repo.findOne({ where: { user: { id: userId }, type, usedAt: IsNull() } });

    if (!otp) return false;
    if (new Date() > otp.expiresAt) return false;

    if (otp.attempts >= MAX_ATTEMPTS) {
      await this.repo.update(otp.id, { usedAt: new Date() });
      this.logger.warn(`[OTP] ${type} code for user ${userId} already exhausted and has been invalidated`);
      await this.auditService.log({
        action: AuditAction.OTP_ATTEMPT,
        entityName: 'otp_codes',
        entityId: otp.id,
        changedBy: userId,
        metadata: { type, result: 'EXHAUSTED' },
      });
      return false;
    }

    if (otp.code !== code) {
      const newAttempts = otp.attempts + 1;
      await this.repo.increment({ id: otp.id }, 'attempts', 1);
      this.logger.warn(`[OTP] Wrong ${type} code for user ${userId} — attempt ${newAttempts}/${MAX_ATTEMPTS}`);
      await this.auditService.log({
        action: AuditAction.OTP_ATTEMPT,
        entityName: 'otp_codes',
        entityId: otp.id,
        changedBy: userId,
        metadata: { type, result: 'WRONG_CODE', attempt: newAttempts, maxAttempts: MAX_ATTEMPTS },
      });
      return false;
    }

    await this.repo.update(otp.id, { usedAt: new Date() });
    await this.auditService.log({
      action: AuditAction.OTP_ATTEMPT,
      entityName: 'otp_codes',
      entityId: otp.id,
      changedBy: userId,
      metadata: { type, result: 'SUCCESS' },
    });

    return true;
  }
}
