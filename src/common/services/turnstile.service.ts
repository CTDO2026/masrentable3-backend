import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Cloudflare answers in tens of milliseconds; past this it is down, not slow. */
const TIMEOUT_MS = 5_000;

interface RespuestaSiteverify {
  success: boolean;
  'error-codes'?: string[];
  challenge_ts?: string;
  hostname?: string;
}

/**
 * Verifies a Cloudflare Turnstile token against siteverify.
 *
 * Only the public attendance form carries it (see @Turnstile()). It is the one route in
 * MasRentable3 that anyone can reach without a session. The throttler already caps it per IP;
 * this stops the automation that a per-minute cap alone still lets through over hours.
 *
 * Disabled when TURNSTILE_SECRET_KEY is blank, so local development runs without a Cloudflare
 * account. Production refuses to boot in that state: a control that silently turns itself off
 * because of a typo in one variable is worse than no control, because nobody notices.
 */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);
  private readonly secreto: string;

  constructor(config: ConfigService) {
    this.secreto = (config.get<string>('turnstile_secret_key') ?? '').trim();
    const entorno = config.get<string>('environment');

    if (!this.secreto) {
      if (entorno === 'prod') {
        throw new Error(
          'TURNSTILE_SECRET_KEY no está definida y el entorno es prod. El formulario público de ' +
            'asistencia quedaría sin verificación de bot.',
        );
      }
      this.logger.warn('Turnstile sin configurar: los endpoints públicos no exigen token. No apto para producción.');
    }
  }

  /** False when no secret is configured, which is the only way the guard lets a request pass unchecked. */
  get activo(): boolean {
    return this.secreto.length > 0;
  }

  /**
   * Throws unless Cloudflare confirms the token.
   *
   * Fails OPEN when Cloudflare itself cannot be reached, and CLOSED on a negative verdict.
   * The asymmetry is deliberate: a verdict of "not human" is information, while a network
   * timeout is not, and treating one as the other would lock every company out of confirming
   * attendance because a third party is having an outage. What remains standing in that
   * window is the per-IP throttle, and a submission only ever marks companies assigned to that
   * session. Every such window is logged at error level so it is visible afterwards.
   */
  async verificar(token: string | undefined, ip: string | undefined): Promise<void> {
    if (!this.activo) return;

    if (!token) {
      throw new ForbiddenException({
        code: 'TURNSTILE_REQUERIDO',
        message: 'Falta la verificación de seguridad. Recargue la página e inténtelo de nuevo.',
      });
    }

    let respuesta: RespuestaSiteverify;
    try {
      const cuerpo = new URLSearchParams({ secret: this.secreto, response: token });
      if (ip) cuerpo.set('remoteip', ip);

      const http = await fetch(SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: cuerpo,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!http.ok) throw new Error(`siteverify respondió ${http.status}`);
      respuesta = (await http.json()) as RespuestaSiteverify;
    } catch (error) {
      this.logger.error(`Turnstile no verificable, se deja pasar la petición: ${String(error)}`);
      return;
    }

    if (respuesta.success) return;

    const codigos = respuesta['error-codes'] ?? [];
    this.logger.warn(`Turnstile rechazó un token desde ${ip ?? 'ip desconocida'}: ${codigos.join(', ') || 'sin código'}`);

    // A token is single-use and lives five minutes. Reusing an expired or spent one is what a
    // person retrying a stale form does, not what an attacker does — so it gets its own code,
    // and the frontend resets the widget instead of showing "acceso denegado".
    if (codigos.includes('timeout-or-duplicate')) {
      throw new ForbiddenException({
        code: 'TURNSTILE_EXPIRADO',
        message: 'La verificación de seguridad caducó. Inténtelo de nuevo.',
      });
    }

    throw new ForbiddenException({
      code: 'TURNSTILE_INVALIDO',
      message: 'No se pudo verificar la solicitud.',
    });
  }
}
