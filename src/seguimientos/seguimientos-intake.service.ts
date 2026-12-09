import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { Mr2Sesion } from 'src/mr2/entities/mr2.entities';
import { Seguimiento } from './entities/seguimiento.entity';
import { IntakeCursor } from './entities/intake-cursor.entity';

/** The scheduler's name for the polling interval. */
const INTERVALO = 'sesiones-con-plan';

/**
 * The cursor is kept per direccionamiento. Pointing MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID at
 * another one starts that one's intake from the beginning instead of skipping every acta
 * signed before the switch. Re-reading is harmless: the insert ignores known actas.
 */
export function nombreDelCursor(direccionamientoId: string): string {
  return `direccionamiento:${direccionamientoId}`;
}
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
 * Takes in companies from MasRentable2: every signed acta whose consultant directed the
 * company to the follow-up plan's direccionamiento (MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID)
 * becomes one `seguimiento` here.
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

  /**
   * Refuses to boot if the configured direccionamiento does not exist in MR2: a typo in the id
   * would otherwise look exactly like "nobody has chosen the plan yet".
   */
  async onApplicationBootstrap(): Promise<void> {
    const id = this.mr2.direccionamientoDelPlan;
    if (!id) {
      this.logger.warn('MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID is not set: the intake is off');
      return;
    }
    const direccionamiento = await this.mr2.direccionamiento(id);
    if (!direccionamiento) {
      throw new Error(`MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID ${id} is not a direccionamiento in MasRentable2`);
    }
    this.logger.log(`Intake: actas directed to «${direccionamiento.nombre}»${direccionamiento.isActive ? '' : ' (retired in MR2)'}`);

    const intervalo = (this.config.get<number>('intake_intervalo_segundos') ?? 60) * 1000;
    this.registro.addInterval(
      INTERVALO,
      setInterval(() => void this.programado(), intervalo),
    );
    void this.programado();
  }

  onModuleDestroy(): void {
    if (this.registro.doesExist('interval', INTERVALO)) this.registro.deleteInterval(INTERVALO);
  }

  /** One pass. Returns how many new follow-ups it created. Also behind POST /seguimientos/intake. */
  async ejecutar(): Promise<number> {
    const direccionamientoId = this.mr2.direccionamientoDelPlan;
    if (!direccionamientoId || this.corriendo) return 0;
    const cursorNombre = nombreDelCursor(direccionamientoId);
    this.corriendo = true;
    try {
      const cursor = await this.cursores.findOne({ where: { nombre: cursorNombre } });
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
          [cursorNombre, tope],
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
