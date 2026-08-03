import { Injectable, Logger } from '@nestjs/common';
import Handlebars from 'handlebars';
import { ResendClient } from './resend-client.service';

/**
 * Minimal inline templates, keyed by name — swap this map (or point compileTemplate at a
 * templates/ directory of .hbs files, like MasRentable did) for anything more elaborate.
 * Kept inline here so the skeleton doesn't ship a templates folder nobody's customized yet.
 */
const TEMPLATES: Record<string, string> = {
  'otp-verification': `
    <p>Hi,</p>
    <p>Your verification code is: <strong>{{code}}</strong></p>
    <p>It expires in {{expiresInMinutes}} minutes.</p>
  `,
  'otp-password-reset': `
    <p>Hi,</p>
    <p>Your password reset code is: <strong>{{code}}</strong></p>
    <p>It expires in {{expiresInMinutes}} minutes. If you didn't request this, ignore this email.</p>
  `,
  'welcome-credentials': `
    <p>Hi {{name}},</p>
    <p>An account was created for you.</p>
    <p>Email: {{email}}<br/>Temporary password: <strong>{{tempPassword}}</strong></p>
    <p>You'll be asked to set a new password on first login.</p>
  `,
};

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly resendClient: ResendClient,
    private readonly fromEmail: string,
    /**
     * ENVIRONMENT. Real email is sent ONLY when this is exactly `'prod'`. The allowed values
     * are fixed by the Joi schema: local | dev | staging | prod. Do NOT loosen this to a
     * substring/`includes` check — a typo like "production" would then still count as prod.
     */
    private readonly environment: string = 'local',
    /**
     * Optional escape hatch: when set, non-production email is delivered to THIS address
     * instead of the real recipient, so delivery/templates can still be tested safely.
     */
    private readonly redirectTo?: string,
  ) {}

  /**
   * THE ONLY PLACE THAT ACTUALLY SENDS MAIL.
   *
   * Real email goes out **only in production**. Everywhere else (local, dev, staging) it is
   * logged and dropped. Keep this guard here, not at call sites — duplicating an
   * `environment === 'local'` check at every call site is how MasRentable ended up with a
   * staging environment (running against a copy of REAL user data) that nobody had actually
   * silenced, because each new sender had to remember to opt in separately.
   */
  async sendEmail({
    subject,
    templateName,
    to,
    templateData,
  }: {
    templateName: keyof typeof TEMPLATES | string;
    to: string;
    subject: string;
    templateData?: Record<string, unknown>;
  }): Promise<void> {
    const isProd = this.environment === 'prod';

    if (!isProd && !this.redirectTo) {
      this.logger.log(
        `[EMAIL SUPPRESSED · ${this.environment}] to="${to}" subject="${subject}" template="${templateName}" data=${JSON.stringify(templateData ?? {})}`,
      );
      return;
    }

    const html = this.compileTemplate(templateName, templateData);

    if (!isProd && this.redirectTo) {
      this.logger.warn(`[EMAIL REDIRECTED · ${this.environment}] intended="${to}" → sent to "${this.redirectTo}"`);
      await this.resendClient.send({
        to: this.redirectTo,
        from: this.fromEmail,
        subject: `[${this.environment.toUpperCase()} → ${to}] ${subject}`,
        html,
      });
      return;
    }

    await this.resendClient.send({ to, from: this.fromEmail, subject, html });
  }

  private compileTemplate(templateName: string, data?: Record<string, unknown>): string {
    const source = TEMPLATES[templateName];
    if (!source) {
      throw new Error(`Unknown email template "${templateName}" — add it to TEMPLATES in email.service.ts`);
    }
    return Handlebars.compile(source)(data ?? {});
  }
}
