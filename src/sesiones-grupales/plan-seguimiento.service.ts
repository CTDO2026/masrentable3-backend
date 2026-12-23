import { Injectable, Logger } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { Mr2Empresa } from 'src/mr2/entities/mr2.entities';
import { UserRole } from 'src/mr2/enums/mr2.enums';
import { CorreosService } from 'src/correos/correos.service';
import { DatosSesion } from '@common/services/email.plantillas';
import { normalizarEmail } from '@common/utils/texto.util';
import { Seguimiento } from 'src/seguimientos/entities/seguimiento.entity';
import { ModalidadSesion, SesionGrupal } from './entities/sesion-grupal.entity';
import { SESIONES_DEL_PLAN } from './entities/participacion.entity';
import { formatearFecha } from './fechas';

export interface Progreso {
  /** Sessions attended. Three finalize the plan. */
  asistidas: number;
  /** Seats assigned and not yet marked. */
  asignadas: number;
}

/** A seat to tell a company about: the participation and the MR2 company behind it. */
export interface Aviso {
  participacionId: string;
  empresaId: string;
}

/** What an email needs to know about the company: its name and its address, if it has one. */
export function destinatario(empresa: Mr2Empresa | undefined): { nombre: string; email: string | null } {
  return {
    nombre: empresa?.razonSocial || empresa?.nombreComercial || 'Su empresa',
    email: normalizarEmail(empresa?.email),
  };
}

export function datosSesion(sesion: SesionGrupal, empresa: string): DatosSesion {
  return {
    empresa,
    fecha: formatearFecha(sesion.inicioAt),
    enlaceSesion: sesion.modalidad === ModalidadSesion.VIRTUAL ? sesion.enlaceVirtual : null,
    lugar: sesion.modalidad === ModalidadSesion.PRESENCIAL ? sesion.lugar : null,
  };
}

/**
 * The rules of the plan that more than one flow needs: locking, finalizing, progress, and
 * telling the company.
 *
 * **Lock order.** Every write that touches seats locks sessions first, then follow-ups, each set
 * sorted by id. Two transactions taking the same rows in the same order wait for each other
 * instead of deadlocking.
 */
@Injectable()
export class PlanSeguimientoService {
  private readonly logger = new Logger(PlanSeguimientoService.name);

  constructor(
    private readonly mr2: Mr2LecturaService,
    private readonly correos: CorreosService,
  ) {}

  async bloquearSesiones(manager: EntityManager, ids: string[]): Promise<Map<string, SesionGrupal>> {
    const unicos = [...new Set(ids)].sort();
    if (!unicos.length) return new Map();
    const filas = await manager
      .createQueryBuilder(SesionGrupal, 's')
      .setLock('pessimistic_write')
      .where('s.id IN (:...ids)', { ids: unicos })
      .orderBy('s.id')
      .getMany();
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  async bloquearSeguimientos(manager: EntityManager, ids: string[]): Promise<Map<string, Seguimiento>> {
    const unicos = [...new Set(ids)].sort();
    if (!unicos.length) return new Map();
    const filas = await manager
      .createQueryBuilder(Seguimiento, 's')
      .setLock('pessimistic_write')
      .where('s.id IN (:...ids)', { ids: unicos })
      .orderBy('s.id')
      .getMany();
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  /** Attended and assigned seats per follow-up. Pass the transaction's manager to see its own writes. */
  async progreso(manager: EntityManager, seguimientoIds: string[]): Promise<Map<string, Progreso>> {
    const resultado = new Map<string, Progreso>(seguimientoIds.map((id) => [id, { asistidas: 0, asignadas: 0 }]));
    if (!seguimientoIds.length) return resultado;
    const filas: Array<{ seguimiento_id: string; asistidas: string; asignadas: string }> = await manager.query(
      `SELECT seguimiento_id,
              count(*) FILTER (WHERE estado = 'ASISTIO')  AS asistidas,
              count(*) FILTER (WHERE estado = 'ASIGNADA') AS asignadas
         FROM participaciones
        WHERE seguimiento_id = ANY($1::uuid[])
        GROUP BY seguimiento_id`,
      [[...new Set(seguimientoIds)]],
    );
    for (const fila of filas) {
      resultado.set(fila.seguimiento_id, { asistidas: Number(fila.asistidas), asignadas: Number(fila.asignadas) });
    }
    return resultado;
  }

  /** Seats a follow-up still holds (assigned or attended). At most SESIONES_DEL_PLAN. */
  static vivas(progreso: Progreso | undefined): number {
    return (progreso?.asistidas ?? 0) + (progreso?.asignadas ?? 0);
  }

  /**
   * Finalizes a follow-up at its third attended session, and reopens it if a correction takes
   * one away. CANCELADO is left alone: that is a decision, not a count.
   */
  async recalcular(manager: EntityManager, seguimientoIds: string[]): Promise<void> {
    if (!seguimientoIds.length) return;
    await manager.query(
      `UPDATE seguimientos s
          SET estado = c.nuevo::seguimiento_estado, updated_at = now()
         FROM (
           SELECT sg.id,
                  CASE WHEN count(p.id) FILTER (WHERE p.estado = 'ASISTIO') >= $2 THEN 'FINALIZADO' ELSE 'ACTIVO' END AS nuevo
             FROM seguimientos sg
             LEFT JOIN participaciones p ON p.seguimiento_id = sg.id
            WHERE sg.id = ANY($1::uuid[])
            GROUP BY sg.id
         ) c
        WHERE s.id = c.id AND s.estado <> 'CANCELADO' AND s.estado::text <> c.nuevo`,
      [[...new Set(seguimientoIds)], SESIONES_DEL_PLAN],
    );
  }

  /** The MR2 companies behind some follow-ups, keyed by follow-up id. */
  async empresasDeSeguimientos(manager: EntityManager, seguimientoIds: string[]): Promise<Map<string, Mr2Empresa | undefined>> {
    const seguimientos = seguimientoIds.length ? await manager.find(Seguimiento, { where: { id: In([...new Set(seguimientoIds)]) } }) : [];
    const empresas = await this.mr2.empresasPorId(seguimientos.map((s) => s.empresaId));
    return new Map(seguimientos.map((s) => [s.id, empresas.get(s.empresaId)]));
  }

  // ── Telling the company ──────────────────────────────────────────────────────────────
  // Each of these queues inside the caller's transaction, and skips a company with no usable
  // email: staff see those flagged "sin correo" with a phone number instead.

  async invitar(manager: EntityManager, sesion: SesionGrupal, avisos: Aviso[]): Promise<void> {
    if (sesion.finAt <= new Date()) return;
    await this.porEmpresa(avisos, async (aviso, nombre, email) =>
      this.correos.encolar(manager, {
        destinatario: email,
        plantilla: 'sesion-invitacion',
        datos: datosSesion(sesion, nombre),
        referencia: `invitacion:${aviso.participacionId}`,
      }),
    );
  }

  async avisarReprogramacion(manager: EntityManager, anterior: SesionGrupal, nueva: SesionGrupal, aviso: Aviso): Promise<void> {
    await this.porEmpresa([aviso], async (_aviso, nombre, email) =>
      this.correos.encolar(manager, {
        destinatario: email,
        plantilla: 'sesion-reprogramada',
        datos: { ...datosSesion(nueva, nombre), fechaAnterior: formatearFecha(anterior.inicioAt) },
        referencia: `reprogramada:${aviso.participacionId}`,
      }),
    );
  }

  /** Date, place or link changed. No dedup key: every change is worth an email. */
  async avisarActualizacion(manager: EntityManager, sesion: SesionGrupal, avisos: Aviso[]): Promise<void> {
    if (sesion.finAt <= new Date()) return;
    await this.porEmpresa(avisos, async (_aviso, nombre, email) =>
      this.correos.encolar(manager, { destinatario: email, plantilla: 'sesion-actualizada', datos: datosSesion(sesion, nombre) }),
    );
  }

  async avisarCancelacion(manager: EntityManager, sesion: SesionGrupal, avisos: Aviso[], motivo: string): Promise<void> {
    if (sesion.finAt <= new Date()) return;
    await this.porEmpresa(avisos, async (aviso, nombre, email) =>
      this.correos.encolar(manager, {
        destinatario: email,
        plantilla: 'sesion-cancelada',
        datos: { empresa: nombre, fecha: formatearFecha(sesion.inicioAt), motivo },
        referencia: `cancelada:${aviso.participacionId}`,
      }),
    );
  }

  /**
   * One confirmation per seat, however many times the form is sent or the attendance is
   * re-marked: the dedup key is the participation.
   */
  async confirmarAsistencia(manager: EntityManager, sesion: SesionGrupal, avisos: Array<Aviso & { asistidas: number }>): Promise<void> {
    await this.porEmpresa(avisos, async (aviso, nombre, email) =>
      this.correos.encolar(manager, {
        destinatario: email,
        plantilla: 'asistencia-confirmada',
        datos: { empresa: nombre, fecha: formatearFecha(sesion.inicioAt), asistidas: aviso.asistidas },
        referencia: `asistencia:${aviso.participacionId}`,
      }),
    );
  }

  /**
   * Tells the consultant who runs the session which companies they were just given: one email
   * per action, however many companies. Other roles that run a session schedule it themselves.
   *
   * In a savepoint, and never throws: a failure here must not undo the seats.
   */
  async avisarResponsable(manager: EntityManager, sesion: SesionGrupal, avisos: Aviso[]): Promise<void> {
    if (!avisos.length || sesion.finAt <= new Date()) return;
    try {
      const responsable = await this.mr2.usuario(sesion.responsableId);
      const email = normalizarEmail(responsable?.email);
      if (!email || !responsable?.isActive || responsable.role !== UserRole.PROFESIONAL_ENTIDAD) return;

      const empresas = await this.mr2.empresasPorId(avisos.map((aviso) => aviso.empresaId));
      const nombres = avisos.map(({ empresaId }) => {
        const empresa = empresas.get(empresaId);
        return empresa?.razonSocial || empresa?.nombreComercial || 'Empresa sin nombre';
      });
      await manager.transaction((punto) =>
        this.correos.encolar(punto, {
          destinatario: email,
          plantilla: 'sesion-empresas-asignadas',
          datos: { ...datosSesion(sesion, nombres.join(', ')), sesion: sesion.titulo },
        }),
      );
    } catch (error) {
      this.logger.error(`Could not queue the email to the consultant running session ${sesion.id}: ${String(error)}`);
    }
  }

  private async porEmpresa<A extends Aviso>(avisos: A[], enviar: (aviso: A, nombre: string, email: string) => Promise<unknown>) {
    if (!avisos.length) return;
    const empresas = await this.mr2.empresasPorId(avisos.map((aviso) => aviso.empresaId));
    for (const aviso of avisos) {
      const { nombre, email } = destinatario(empresas.get(aviso.empresaId));
      if (email) await enviar(aviso, nombre, email);
    }
  }
}
