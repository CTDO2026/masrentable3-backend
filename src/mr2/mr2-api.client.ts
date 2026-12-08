import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** MR2 answered with an error, or could not be reached at all (`status` 0). */
export class Mr2ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'Mr2ApiError';
  }
}

export interface OpcionesMr2 {
  body?: unknown;
  /**
   * The MR2 user on whose behalf this call is made, the `sub` of the token this request came
   * in with. Required by MR2 on every write: the call then runs with that person's role and
   * entidad scope, and MR2's audit trail names them.
   */
  actuadoPor?: string;
  /** Milliseconds before giving up. */
  timeout?: number;
}

/**
 * MasRentable2's API, server to server. This is the only way MasRentable3 writes to MR2.
 *
 * Reads go to MR2's database directly (Mr2LecturaService). Writes come here, so that they pass
 * MR2's own validation, business rules and audit trail instead of going around them. The
 * routes live under MR2's `/servicio-mr3` and are added there one at a time as MasRentable3
 * needs them.
 *
 * Native fetch, no HTTP library: the same choice MR2 made for its own outbound clients.
 */
@Injectable()
export class Mr2ApiClient {
  private readonly base: string;
  private readonly secreto: string;

  constructor(config: ConfigService) {
    this.base = (config.get<string>('mr2_api_url') ?? '').replace(/\/+$/, '');
    this.secreto = config.get<string>('mr2_service_secret') ?? '';
  }

  /** Proves the secret works. Used by /health/ready. */
  verificar(): Promise<{ cuenta: { id: string; nombre: string; rol: string } | null }> {
    return this.solicitar('GET', '/servicio-mr3/verificar', { timeout: 3000 });
  }

  async solicitar<T>(metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', ruta: string, opciones: OpcionesMr2 = {}): Promise<T> {
    const cabeceras: Record<string, string> = { 'x-servicio-secreto': this.secreto, accept: 'application/json' };
    if (opciones.actuadoPor) cabeceras['x-actuado-por'] = opciones.actuadoPor;
    if (opciones.body !== undefined) cabeceras['content-type'] = 'application/json';

    let respuesta: Response;
    try {
      respuesta = await fetch(`${this.base}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
        signal: AbortSignal.timeout(opciones.timeout ?? 10_000),
      });
    } catch (error) {
      throw new Mr2ApiError(0, 'MR2_INALCANZABLE', `MasRentable2 no respondió: ${String(error)}`);
    }

    const cuerpo = (await respuesta.json().catch((): null => null)) as {
      data?: T;
      message?: string;
      code?: string;
      error?: { code?: string; message?: string };
    } | null;

    if (!respuesta.ok) {
      const code = cuerpo?.code ?? cuerpo?.error?.code ?? `HTTP_${respuesta.status}`;
      const message = cuerpo?.message ?? cuerpo?.error?.message ?? respuesta.statusText;
      throw new Mr2ApiError(respuesta.status, code, message);
    }

    // MR2 wraps every answer in { success, message, data, meta }.
    return cuerpo?.data as T;
  }
}
