import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { EmailService } from '@common/services/email.service';
import { ASUNTOS, NombrePlantilla, PLANTILLAS } from '@common/services/email.plantillas';
import { CorreoEstado } from './entities/correo-saliente.entity';

const TAREA = 'correos-salientes';
const INTERVALO_MS = 30_000;
const LOTE = 20;
/** Tries before giving up and marking the email FALLIDO. */
export const MAX_INTENTOS = 5;
/**
 * How long a claimed email stays reserved for the replica sending it. Long enough for any send
 * to finish; short enough that a replica dying mid-send only delays that email.
 */
const RESERVA = '5 minutes';

/** Minutes until the next try after the n-th failure: 1, 5, 15, 60. */
export function esperaTrasFallo(intentos: number): number {
  return [1, 5, 15, 60][Math.min(intentos, 4) - 1] ?? 60;
}

type DatosDe<N extends NombrePlantilla> = Parameters<(typeof PLANTILLAS)[N]>[0];

export interface CorreoNuevo<N extends NombrePlantilla> {
  destinatario: string;
  plantilla: N;
  datos: DatosDe<N>;
  /** Dedup key. A second email with the same one is silently not queued. */
  referencia?: string;
}

interface FilaReservada {
  id: string;
  destinatario: string;
  asunto: string;
  plantilla: NombrePlantilla;
  datos: Record<string, unknown>;
  intentos: number;
}

/**
 * Every email MasRentable3 sends goes through this outbox.
 *
 * **Why not send inline, as MR2 does.** The public attendance form must answer exactly the same,
 * in the same time, whether or not the address belongs to a company. Sending the confirmation
 * inline would make a matching address a few hundred milliseconds slower, which is enough to
 * tell. Queueing is a single insert either way. The outbox also gives every email retries,
 * which a synchronous send inside a request cannot.
 *
 * **Queue inside the caller's transaction** (`encolar(manager, …)`): an invitation is queued if
 * and only if the seat it announces was really assigned.
 *
 * **Several replicas are safe.** The worker claims a batch with `FOR UPDATE SKIP LOCKED` and
 * reserves it for a few minutes by pushing `proximo_intento_at` ahead, then sends outside any
 * transaction. A replica that dies mid-send leaves the email to be retried after the reservation.
 * A send that succeeded but could not be recorded is sent again: at-least-once, which for
 * these emails beats at-most-once.
 */
@Injectable()
export class CorreosService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CorreosService.name);
  private corriendo = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly email: EmailService,
    private readonly registro: SchedulerRegistry,
  ) {}

  onApplicationBootstrap(): void {
    this.registro.addInterval(
      TAREA,
      setInterval(() => void this.programado(), INTERVALO_MS),
    );
  }

  onModuleDestroy(): void {
    if (this.registro.doesExist('interval', TAREA)) this.registro.deleteInterval(TAREA);
  }

  /** Queues one email inside the caller's transaction. Returns false when `referencia` was already used. */
  async encolar<N extends NombrePlantilla>(manager: EntityManager, correo: CorreoNuevo<N>): Promise<boolean> {
    const asunto = (ASUNTOS[correo.plantilla] as (d: DatosDe<N>) => string)(correo.datos);
    const filas: unknown[] = await manager.query(
      `INSERT INTO correos_salientes (destinatario, asunto, plantilla, datos, referencia)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (referencia) DO NOTHING
       RETURNING id`,
      [correo.destinatario, asunto.slice(0, 200), correo.plantilla, JSON.stringify(correo.datos), correo.referencia ?? null],
    );
    return filas.length > 0;
  }

  /** One pass of the worker. Returns how many it sent. */
  async procesar(): Promise<number> {
    if (this.corriendo) return 0;
    this.corriendo = true;
    try {
      const [lote] = (await this.db.query(
        `UPDATE correos_salientes c
            SET intentos = c.intentos + 1, proximo_intento_at = now() + interval '${RESERVA}', updated_at = now()
          WHERE c.id IN (
            SELECT id FROM correos_salientes
             WHERE estado = 'PENDIENTE' AND proximo_intento_at <= now()
             ORDER BY proximo_intento_at
             LIMIT ${LOTE}
             FOR UPDATE SKIP LOCKED
          )
          RETURNING c.id, c.destinatario, c.asunto, c.plantilla, c.datos, c.intentos`,
      )) as [FilaReservada[], number];

      let enviados = 0;
      for (const fila of lote ?? []) {
        try {
          await this.email.sendEmail({
            templateName: fila.plantilla,
            to: fila.destinatario,
            subject: fila.asunto,
            templateData: fila.datos as never,
          });
          await this.db.query(
            `UPDATE correos_salientes SET estado = $2, enviado_at = now(), error = NULL, updated_at = now() WHERE id = $1`,
            [fila.id, CorreoEstado.ENVIADO],
          );
          enviados++;
        } catch (error) {
          const mensaje = error instanceof Error ? error.message : String(error);
          const agotado = fila.intentos >= MAX_INTENTOS;
          await this.db.query(
            `UPDATE correos_salientes
                SET estado = $2, error = $3, updated_at = now(),
                    proximo_intento_at = now() + make_interval(mins => $4)
              WHERE id = $1`,
            [fila.id, agotado ? CorreoEstado.FALLIDO : CorreoEstado.PENDIENTE, mensaje.slice(0, 1000), esperaTrasFallo(fila.intentos)],
          );
          this.logger[agotado ? 'error' : 'warn'](
            `Email ${fila.id} (${fila.plantilla}) failed, attempt ${fila.intentos}/${MAX_INTENTOS}: ${mensaje}`,
          );
        }
      }
      return enviados;
    } finally {
      this.corriendo = false;
    }
  }

  private async programado(): Promise<void> {
    try {
      await this.procesar();
    } catch (error) {
      this.logger.error(`Email worker pass failed: ${String(error)}`);
    }
  }
}
