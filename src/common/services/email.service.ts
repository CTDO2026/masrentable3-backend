import { Injectable, Logger } from '@nestjs/common';
import { ResendClient } from './resend-client.service';
import { NombrePlantilla, PLANTILLAS } from './email.plantillas';

/**
 * Qué datos necesita cada plantilla, deducido de la propia plantilla.
 *
 * Sustituye a las cadenas de Handlebars del esqueleto, que se compilaban en tiempo de
 * ejecución: un dato mal nombrado —`password` donde la plantilla decía `tempPassword`— no
 * fallaba, mandaba el correo con un hueco en blanco. Con esto, el mismo error no compila.
 */
type DatosDe<N extends NombrePlantilla> = Parameters<(typeof PLANTILLAS)[N]>[0];

/**
 * Lo que sí tiene que pasar quien manda el correo: todo menos `enlace`.
 *
 * `enlace` es la URL de la plataforma y la pone este servicio desde la configuración. Sacarla
 * de los sitios que mandan correo evita que cada uno tenga que inyectar el ConfigService para
 * repetir el mismo dato — y evita el fallo real de que un entorno mande el enlace de otro.
 */
type DatosSinEnlace<N extends NombrePlantilla> = Omit<DatosDe<N>, 'enlace'>;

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
    /** La URL del frontend. Se inyecta en toda plantilla que lleve un botón. */
    private readonly frontendUrl: string = '',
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
  async sendEmail<N extends NombrePlantilla>({
    subject,
    templateName,
    to,
    templateData,
  }: {
    templateName: N;
    to: string;
    subject: string;
    templateData: DatosSinEnlace<N>;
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

  private compileTemplate<N extends NombrePlantilla>(templateName: N, data: DatosSinEnlace<N>): string {
    const plantilla = PLANTILLAS[templateName] as (datos: DatosDe<N>) => string;
    // El enlace va primero para que un dato con ese nombre no lo pise por accidente.
    return plantilla({ enlace: this.frontendUrl, ...data } as DatosDe<N>);
  }
}
