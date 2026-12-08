import { Resend } from 'resend';

/**
 * Thin wrapper so EmailService doesn't depend on the Resend SDK's shape directly.
 *
 * The Resend SDK's own constructor throws immediately if given a falsy API key — but
 * RESEND_API_KEY is intentionally allowed to be blank outside of production (see
 * properties.schema.ts and EmailService's "only sends in prod" guard). Building `Resend`
 * lazily, on the first actual send() call instead of here, means a blank key only ever
 * breaks the one code path that needed it (an outgoing email), not app boot itself.
 */
export class ResendClient {
  private client: Resend | undefined;

  constructor(private readonly apiKey: string) {}

  private getClient(): Resend {
    if (!this.apiKey) {
      throw new Error('RESEND_API_KEY is not set — cannot send email. Set it if ENVIRONMENT=prod or EMAIL_REDIRECT_TO is used.');
    }
    this.client ??= new Resend(this.apiKey);
    return this.client;
  }

  async send({ to, from, subject, html }: { to: string; from: string; subject: string; html: string }): Promise<void> {
    await this.getClient().emails.send({ to, from, subject, html });
  }
}
