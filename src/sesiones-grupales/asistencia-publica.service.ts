import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { normalizarEmail } from '@common/utils/texto.util';
import { EnlaceAsistencia } from './entities/enlace-asistencia.entity';
import { SesionGrupal, SesionGrupalEstado } from './entities/sesion-grupal.entity';
import { AsistenciaOrigen, Participacion, PARTICIPACION_VIVA, ParticipacionEstado } from './entities/participacion.entity';
import { RegistroAsistencia } from './entities/registro-asistencia.entity';
import { destinatario, PlanSeguimientoService } from './plan-seguimiento.service';
import { EnlacesAsistenciaService, estadoEnlace } from './enlaces-asistencia.service';

/**
 * What the form always answers once the link is open, whatever the address. Like a password
 * reset, it must not reveal which addresses belong to a company.
 */
export const RESPUESTA_REGISTRO = 'Si su correo está registrado, le confirmaremos la asistencia por correo.';

/**
 * The public side of an attendance link: a company person opens it and types their email.
 *
 * **Nothing here tells an address that exists from one that does not.** The answer is the same
 * text and status either way, and the only extra work a match causes is a few row updates and
 * one insert into the email outbox: the email itself goes out later, from the worker.
 *
 * **Matching is against this session's own companies** (their emails read live from MR2), not
 * all of MR2. A company assigned to another session cannot be marked here by mistake, and MR2's
 * unindexed `empresas.email` is never scanned.
 *
 * **Every submission is stored**, matched or not, with IP and user agent. Staff see the
 * unmatched ones and cross everything with the Zoom export.
 */
@Injectable()
export class AsistenciaPublicaService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly enlaces: EnlacesAsistenciaService,
    private readonly plan: PlanSeguimientoService,
  ) {}

  /** What the page shows before the form: the session's title and time, never its companies. */
  async consultar(token: string) {
    const { enlace, sesion } = await this.resolver(token);
    return {
      titulo: sesion.titulo,
      inicioAt: sesion.inicioAt,
      finAt: sesion.finAt,
      abreAt: enlace.abreAt,
      cierraAt: enlace.cierraAt,
      estado: sesion.estado === SesionGrupalEstado.PROGRAMADA ? estadoEnlace(enlace) : 'CERRADO',
    };
  }

  async registrar(token: string, emailEscrito: string, ip: string | undefined, userAgent: string | undefined): Promise<string> {
    const { enlace, sesion } = await this.resolver(token);
    const estado = sesion.estado === SesionGrupalEstado.PROGRAMADA ? estadoEnlace(enlace) : 'CERRADO';
    if (estado === 'AUN_NO_ABRE') {
      throw new ConflictException({ code: 'ENLACE_AUN_NO_ABRE', message: 'El registro de asistencia todavía no está abierto.' });
    }
    if (estado === 'CERRADO') {
      throw new GoneException({ code: 'ENLACE_CERRADO', message: 'El registro de asistencia de esta sesión ya cerró.' });
    }

    // The DTO already checked it is an email; this only trims and lowercases, as MR2 stores them.
    const email = normalizarEmail(emailEscrito) ?? emailEscrito.trim().toLowerCase();

    // Read the companies before the transaction: it is a query to another database.
    const vivas = await this.db.manager.find(Participacion, {
      where: { sesionGrupalId: sesion.id, estado: In([...PARTICIPACION_VIVA]) },
    });
    const empresas = await this.plan.empresasDeSeguimientos(
      this.db.manager,
      vivas.map((p) => p.seguimientoId),
    );
    const coinciden = vivas.filter((p) => destinatario(empresas.get(p.seguimientoId)).email === email);

    await this.db.transaction(async (manager) => {
      await manager.insert(RegistroAsistencia, {
        sesionGrupalId: sesion.id,
        enlaceId: enlace.id,
        email: email.slice(0, 160),
        empresaIds: [...new Set(coinciden.map((p) => empresas.get(p.seguimientoId)?.id).filter((id): id is string => !!id))],
        ip: ip?.slice(0, 64) ?? null,
        userAgent: userAgent?.slice(0, 400) ?? null,
      });
      if (!coinciden.length) return;

      const seguimientoIds = coinciden.map((p) => p.seguimientoId);
      await this.plan.bloquearSeguimientos(manager, seguimientoIds);
      // Only seats still unmarked. A seat already marked present (by an earlier submission, or by
      // staff) stays as it is; one marked absent is a staff decision, not overridden from here.
      await manager.update(
        Participacion,
        { id: In(coinciden.map((p) => p.id)), estado: ParticipacionEstado.ASIGNADA },
        { estado: ParticipacionEstado.ASISTIO, asistenciaOrigen: AsistenciaOrigen.ENLACE, asistenciaAt: new Date(), actuadoPor: null },
      );
      await this.plan.recalcular(manager, seguimientoIds);

      const progreso = await this.plan.progreso(manager, seguimientoIds);
      const presentes = await manager.find(Participacion, {
        where: { id: In(coinciden.map((p) => p.id)), estado: ParticipacionEstado.ASISTIO },
      });
      await this.plan.confirmarAsistencia(
        manager,
        sesion,
        presentes.map((p) => ({
          participacionId: p.id,
          empresaId: empresas.get(p.seguimientoId)?.id as string,
          asistidas: progreso.get(p.seguimientoId)?.asistidas ?? 0,
        })),
      );
    });

    return RESPUESTA_REGISTRO;
  }

  private async resolver(token: string): Promise<{ enlace: EnlaceAsistencia; sesion: SesionGrupal }> {
    const enlace = token.length <= 100 ? await this.enlaces.buscar(token) : null;
    const sesion = enlace ? await this.db.manager.findOne(SesionGrupal, { where: { id: enlace.sesionGrupalId } }) : null;
    if (!enlace || !sesion) {
      throw new NotFoundException({ code: 'ENLACE_INVALIDO', message: 'Este enlace de asistencia no existe o ya no es válido.' });
    }
    return { enlace, sesion };
  }
}
