import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { esperaTrasFallo } from 'src/correos/correos.service';
import { SESIONES_DEL_PLAN } from 'src/sesiones-grupales/entities/participacion.entity';
import { Mr2ApiClient, SnapshotSeguimiento } from './mr2-api.client';

const TAREA = 'sincronizacion-mr2';
const INTERVALO_MS = 15_000;
/** MR2 accepts at most 50 per call. */
export const LOTE_SINCRONIZACION = 50;
/** How long a claimed row stays reserved for the replica sending it. */
const RESERVA = '2 minutes';

interface FilaReservada {
  seguimiento_id: string;
  /**
   * As text, never as a Date: Postgres keeps microseconds and a Date keeps milliseconds, so a
   * Date read back would never equal the stored value and the row would never be deleted.
   */
  solicitado_at: string;
  intentos: number;
}

export interface SeguimientoParaSnapshot {
  id: string;
  sesion_id: string;
  estado: SnapshotSeguimiento['estado'];
  iniciado_at: Date;
}

export interface ParticipacionParaSnapshot {
  id: string;
  seguimiento_id: string;
  sesion_grupal_id: string;
  titulo: string;
  inicio_at: Date;
  fin_at: Date;
  modalidad: SnapshotSeguimiento['participaciones'][number]['modalidad'];
  estado: SnapshotSeguimiento['participaciones'][number]['estado'];
  asistencia_origen: SnapshotSeguimiento['participaciones'][number]['asistenciaOrigen'];
  asistencia_at: Date | null;
}

const iso = (fecha: Date | null): string | null => (fecha ? new Date(fecha).toISOString() : null);

/**
 * Turns database rows into the snapshots MR2 stores. Pure, so the counts and the finalization
 * date are tested without a database.
 *
 * `finalizadoAt` is when the third attended session was recorded: the moment the plan was
 * completed. It is null unless the follow-up is FINALIZADO, so a correction that reopens a
 * follow-up clears it in MR2 as well.
 */
export function armarSnapshots(
  seguimientos: SeguimientoParaSnapshot[],
  participaciones: ParticipacionParaSnapshot[],
  version: Date,
): SnapshotSeguimiento[] {
  const porSeguimiento = new Map<string, ParticipacionParaSnapshot[]>();
  for (const p of participaciones) {
    porSeguimiento.set(p.seguimiento_id, [...(porSeguimiento.get(p.seguimiento_id) ?? []), p]);
  }

  return seguimientos.map((s) => {
    const suyas = porSeguimiento.get(s.id) ?? [];
    const cuenta = (estado: ParticipacionParaSnapshot['estado']) => suyas.filter((p) => p.estado === estado).length;
    const asistidas = suyas
      .filter((p) => p.estado === 'ASISTIO' && p.asistencia_at)
      .map((p) => new Date(p.asistencia_at as Date).getTime())
      .sort((a, b) => a - b);
    const tercera = asistidas[SESIONES_DEL_PLAN - 1];

    return {
      id: s.id,
      sesionId: s.sesion_id,
      estado: s.estado,
      iniciadoAt: new Date(s.iniciado_at).toISOString(),
      finalizadoAt: s.estado === 'FINALIZADO' && tercera !== undefined ? new Date(tercera).toISOString() : null,
      version: version.toISOString(),
      asistidas: cuenta('ASISTIO'),
      asignadas: cuenta('ASIGNADA'),
      noAsistidas: cuenta('NO_ASISTIO'),
      reprogramadas: cuenta('REPROGRAMADA'),
      participaciones: suyas.map((p) => ({
        id: p.id,
        sesionGrupalId: p.sesion_grupal_id,
        titulo: p.titulo.slice(0, 160),
        inicioAt: new Date(p.inicio_at).toISOString(),
        finAt: new Date(p.fin_at).toISOString(),
        modalidad: p.modalidad,
        estado: p.estado,
        asistenciaOrigen: p.asistencia_origen,
        asistenciaAt: iso(p.asistencia_at),
      })),
    };
  });
}

/**
 * Pushes changed follow-ups to MasRentable2's mirror, which feeds MR2's dashboard and its
 * "Base del hito con seguimiento" report.
 *
 * The rows to send are marked by database triggers (migration 005). This worker only drains
 * them, the same way `CorreosService` drains its outbox:
 * - **Several replicas are safe.** A batch is claimed with `FOR UPDATE SKIP LOCKED` and
 *   reserved for a few minutes; the send happens outside any transaction.
 * - **A row that changed while it was being sent is kept.** It is deleted only if
 *   `solicitado_at` is still what the claim read, so the newer change goes in the next pass.
 * - **It never gives up.** The mirror has to converge, so a failure backs off 1, 5, 15, then
 *   60 minutes and keeps trying hourly, logging every error. An acta MR2 does not know
 *   (SESION_DESCONOCIDA) is an error too: it should not happen, and it is retried, not dropped.
 */
@Injectable()
export class SincronizacionMr2Service implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SincronizacionMr2Service.name);
  private corriendo = false;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly mr2: Mr2ApiClient,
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

  /** Queues every follow-up again. For a mirror that needs rebuilding. Returns how many. */
  async encolarTodos(): Promise<number> {
    const filas: unknown[] = await this.db.query(
      `INSERT INTO sincronizaciones_mr2 (seguimiento_id)
       SELECT id FROM seguimientos
       ON CONFLICT (seguimiento_id) DO UPDATE
         SET solicitado_at = clock_timestamp(), proximo_intento_at = now(), intentos = 0, error = NULL
       RETURNING seguimiento_id`,
    );
    return filas.length;
  }

  /** One pass of the worker. Returns how many follow-ups MR2 took. */
  async procesar(): Promise<number> {
    if (this.corriendo) return 0;
    this.corriendo = true;
    try {
      const [lote] = (await this.db.query(
        `UPDATE sincronizaciones_mr2 s
            SET intentos = s.intentos + 1, proximo_intento_at = now() + interval '${RESERVA}'
          WHERE s.seguimiento_id IN (
            SELECT seguimiento_id FROM sincronizaciones_mr2
             WHERE proximo_intento_at <= now()
             ORDER BY proximo_intento_at
             LIMIT ${LOTE_SINCRONIZACION}
             FOR UPDATE SKIP LOCKED
          )
          RETURNING s.seguimiento_id, s.solicitado_at::text AS solicitado_at, s.intentos`,
      )) as [FilaReservada[], number];
      if (!lote?.length) return 0;

      const ids = lote.map((fila) => fila.seguimiento_id);
      let snapshots: SnapshotSeguimiento[];
      let resultados: Map<string, string>;
      try {
        snapshots = await this.snapshots(ids);
        const respuesta = await this.mr2.sincronizarSeguimientos(snapshots);
        resultados = new Map(respuesta.map((r) => [r.id, r.resultado]));
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        for (const fila of lote) await this.fallo(fila, mensaje);
        this.logger.warn(`MR2 sync of ${lote.length} follow-up(s) failed: ${mensaje}`);
        return 0;
      }

      let aplicados = 0;
      for (const fila of lote) {
        const resultado = resultados.get(fila.seguimiento_id);
        if (resultado === 'APLICADO' || resultado === 'DESCARTADO_VIEJO') {
          await this.db.query(`DELETE FROM sincronizaciones_mr2 WHERE seguimiento_id = $1 AND solicitado_at = $2::timestamptz`, [
            fila.seguimiento_id,
            fila.solicitado_at,
          ]);
          aplicados++;
          continue;
        }
        const mensaje =
          resultado === 'SESION_DESCONOCIDA'
            ? 'MR2 has no acta for this follow-up (SESION_DESCONOCIDA)'
            : snapshots.some((s) => s.id === fila.seguimiento_id)
              ? `MR2 did not answer for this follow-up (${resultado ?? 'no result'})`
              : 'Follow-up no longer exists';
        await this.fallo(fila, mensaje);
        this.logger.error(`MR2 sync of follow-up ${fila.seguimiento_id}, attempt ${fila.intentos}: ${mensaje}`);
      }
      if (aplicados) this.logger.log(`MR2 sync: ${aplicados} follow-up(s) sent`);
      return aplicados;
    } finally {
      this.corriendo = false;
    }
  }

  /** The current state of these follow-ups, read now. `version` is the database clock, not this replica's. */
  private async snapshots(ids: string[]): Promise<SnapshotSeguimiento[]> {
    const [[{ ahora }], seguimientos, participaciones] = await Promise.all([
      this.db.query<Array<{ ahora: Date }>>(`SELECT clock_timestamp() AS ahora`),
      this.db.query<SeguimientoParaSnapshot[]>(`SELECT id, sesion_id, estado, iniciado_at FROM seguimientos WHERE id = ANY($1::uuid[])`, [
        ids,
      ]),
      this.db.query<ParticipacionParaSnapshot[]>(
        `SELECT p.id, p.seguimiento_id, p.sesion_grupal_id, g.titulo, g.inicio_at, g.fin_at, g.modalidad,
                p.estado, p.asistencia_origen, p.asistencia_at
           FROM participaciones p
           JOIN sesiones_grupales g ON g.id = p.sesion_grupal_id
          WHERE p.seguimiento_id = ANY($1::uuid[])
          ORDER BY g.inicio_at, p.created_at`,
        [ids],
      ),
    ]);
    return armarSnapshots(seguimientos, participaciones, new Date(ahora));
  }

  private async fallo(fila: FilaReservada, mensaje: string): Promise<void> {
    // Only if nothing changed meanwhile: a newer change already reset the row to go next pass.
    await this.db.query(
      `UPDATE sincronizaciones_mr2
          SET error = $3, proximo_intento_at = now() + make_interval(mins => $4)
        WHERE seguimiento_id = $1 AND solicitado_at = $2::timestamptz`,
      [fila.seguimiento_id, fila.solicitado_at, mensaje.slice(0, 1000), esperaTrasFallo(fila.intentos)],
    );
  }

  private async programado(): Promise<void> {
    try {
      await this.procesar();
    } catch (error) {
      this.logger.error(`MR2 sync pass failed: ${String(error)}`);
    }
  }
}
