import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { Mr2Sesion } from 'src/mr2/entities/mr2.entities';
import { Seguimiento } from './entities/seguimiento.entity';
import { IntakeCursor } from './entities/intake-cursor.entity';

const CURSOR = 'sesiones-con-plan';
const LOTE = 500;

/**
 * How far back each pass re-reads behind the cursor.
 *
 * `firmado_at` is stamped inside MR2's signing transaction, but the row only becomes visible
 * when that transaction commits. A slow commit can therefore show up with a `firmado_at`
 * older than one this intake already passed. Re-reading a window behind the cursor catches
 * it. The UNIQUE on `sesion_id` turns every re-read row into a no-op, so the overlap costs
 * one cheap indexed query and never creates a duplicate.
 */
export const SOLAPE_MS = 10 * 60 * 1000;

/** The new follow-up rows for a page of MR2 sessions. */
export function aSeguimientos(sesiones: Mr2Sesion[]): Array<Partial<Seguimiento>> {
  return sesiones
    .filter((sesion) => sesion.firmadoAt)
    .map((sesion) => ({
      sesionId: sesion.id,
      empresaId: sesion.empresaId,
      entidadId: sesion.entidadId,
      profesionalId: sesion.profesionalId,
      iniciadoAt: sesion.firmadoAt as Date,
    }));
}

/**
 * Takes in companies from MasRentable2: every signed acta whose consultant ticked the
 * follow-up plan becomes one `seguimiento` here.
 *
 * It **pulls**. MasRentable2 never calls MasRentable3, so nothing announces a new plan. This
 * polls MR2's `sesiones` read-only on an interval, using MR2's partial index on exactly this
 * query.
 *
 * Safe to run anywhere, any number of times:
 * - The insert is `ON CONFLICT DO NOTHING` against UNIQUE(`sesion_id`), so re-reading a row
 *   (the overlap window, a retry, two replicas polling at once) never duplicates a plan.
 * - The cursor only moves forward (`GREATEST`), so a slower replica cannot pull it back.
 */
@Injectable()
export class SeguimientosIntakeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SeguimientosIntakeService.name);
  private corriendo = false;

  constructor(
    private readonly mr2: Mr2LecturaService,
    @InjectRepository(Seguimiento) private readonly seguimientos: Repository<Seguimiento>,
    @InjectRepository(IntakeCursor) private readonly cursores: Repository<IntakeCursor>,
    private readonly registro: SchedulerRegistry,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const intervalo = (this.config.get<number>('intake_intervalo_segundos') ?? 60) * 1000;
    this.registro.addInterval(
      CURSOR,
      setInterval(() => void this.programado(), intervalo),
    );
    void this.programado();
  }

  onModuleDestroy(): void {
    if (this.registro.doesExist('interval', CURSOR)) this.registro.deleteInterval(CURSOR);
  }

  /** One pass. Returns how many new follow-ups it created. Also behind POST /seguimientos/intake. */
  async ejecutar(): Promise<number> {
    if (this.corriendo) return 0;
    this.corriendo = true;
    try {
      const cursor = await this.cursores.findOne({ where: { nombre: CURSOR } });
      let desde = cursor ? new Date(cursor.valor.getTime() - SOLAPE_MS) : new Date(0);
      let tope: Date | null = null;
      let nuevos = 0;

      for (;;) {
        const lote = await this.mr2.firmadasConPlanDesde(desde, LOTE);
        if (!lote.length) break;

        const filas = aSeguimientos(lote);
        if (filas.length) {
          const resultado = await this.seguimientos
            .createQueryBuilder()
            .insert()
            .into(Seguimiento)
            .values(filas)
            .orIgnore()
            .returning(['id'])
            .execute();
          nuevos += (resultado.raw as unknown[]).length;
        }

        const ultimo = lote[lote.length - 1].firmadoAt as Date;
        tope = ultimo;
        if (lote.length < LOTE) break;

        // A full page that never moves forward would loop forever. It takes 500 actas
        // signed in the same microsecond, but a stuck intake is worse than a loud one.
        if (ultimo.getTime() === desde.getTime()) {
          this.logger.error(`Intake page did not advance past ${ultimo.toISOString()}; stopping this pass`);
          break;
        }
        desde = ultimo;
      }

      if (tope) {
        await this.cursores.query(
          `INSERT INTO intake_cursores (nombre, valor) VALUES ($1, $2)
           ON CONFLICT (nombre) DO UPDATE
             SET valor = GREATEST(intake_cursores.valor, EXCLUDED.valor), updated_at = now()`,
          [CURSOR, tope],
        );
      }

      if (nuevos) this.logger.log(`Intake: ${nuevos} new follow-up(s) from MasRentable2`);
      return nuevos;
    } finally {
      this.corriendo = false;
    }
  }

  /** The scheduled pass logs instead of throwing: an MR2 outage must not crash this process. */
  private async programado(): Promise<void> {
    try {
      await this.ejecutar();
    } catch (error) {
      this.logger.error(`Intake pass failed: ${String(error)}`);
    }
  }
}
