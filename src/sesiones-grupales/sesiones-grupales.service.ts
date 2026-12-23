import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, SelectQueryBuilder } from 'typeorm';
import { entidadDelAlcance } from '@auth/alcance';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { normalizarEmail } from '@common/utils/texto.util';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { ROLES_MR3 } from 'src/mr2/enums/mr2.enums';
import { Seguimiento, SeguimientoEstado } from 'src/seguimientos/entities/seguimiento.entity';
import { DURACION_SESION_MINUTOS, ModalidadSesion, SesionGrupal, SesionGrupalEstado } from './entities/sesion-grupal.entity';
import {
  AsistenciaOrigen,
  Participacion,
  PARTICIPACION_VIVA,
  ParticipacionEstado,
  SESIONES_DEL_PLAN,
} from './entities/participacion.entity';
import { RegistroAsistencia } from './entities/registro-asistencia.entity';
import {
  ActualizarSesionGrupalDto,
  AsistenciaManualDto,
  CrearSesionGrupalDto,
  CruceZoomDto,
  ReprogramarParticipacionDto,
} from './dto/sesion-grupal.dto';
import { Aviso, destinatario, PlanSeguimientoService } from './plan-seguimiento.service';
import { EnlacesAsistenciaService } from './enlaces-asistencia.service';
import { conConflictos } from './conflictos';

/** Widest range the calendar may ask for at once: a month view plus its spill-over weeks. */
const RANGO_MAXIMO_DIAS = 62;

/** Why a company could not be assigned. One per company, so one refusal does not block the rest. */
export type ResultadoAsignacion = 'ASIGNADA' | 'NO_EXISTE' | 'SEGUIMIENTO_NO_ACTIVO' | 'YA_EN_SESION' | 'PLAN_COMPLETO' | 'SESION_LLENA';

function noEncontrada(): NotFoundException {
  return new NotFoundException({ code: 'SESION_NOT_FOUND', message: 'No existe esa sesión' });
}

function exigirProgramada(sesion: SesionGrupal, accion: string): void {
  if (sesion.estado !== SesionGrupalEstado.PROGRAMADA) {
    throw new ConflictException({
      code: 'SESION_NO_PROGRAMADA',
      message: `No se puede ${accion}: la sesión está ${sesion.estado === SesionGrupalEstado.CANCELADA ? 'cancelada' : 'cerrada'}.`,
    });
  }
}

function exigirIniciada(sesion: SesionGrupal): void {
  if (sesion.inicioAt > new Date()) {
    throw new ConflictException({ code: 'SESION_NO_INICIADA', message: 'La sesión todavía no ha empezado.' });
  }
}

function fecha(iso: string): Date {
  const valor = new Date(iso);
  if (Number.isNaN(valor.getTime())) throw new BadRequestException({ code: 'FECHA_INVALIDA', message: 'Fecha no válida' });
  return valor;
}

/**
 * Group sessions and the seats companies hold in them.
 *
 * Reads are for the three global roles; writes for SUPER_USER and ADMIN_CTDO (the controller
 * enforces it). The program runs these sessions for every entidad at once, so a consultant, who
 * also reads the calendar, gets only the part of each session that is their entidad's, except
 * in the sessions they run: there they see every company.
 */
@Injectable()
export class SesionesGrupalesService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly mr2: Mr2LecturaService,
    private readonly plan: PlanSeguimientoService,
    private readonly enlaces: EnlacesAsistenciaService,
  ) {}

  // ── Reads ─────────────────────────────────────────────────────────────────────────────

  async listar(desdeIso: string, hastaIso: string, actor: JwtPayload) {
    const entidad = entidadDelAlcance(actor);
    const desde = fecha(desdeIso);
    const hasta = fecha(hastaIso);
    if (hasta <= desde || hasta.getTime() - desde.getTime() > RANGO_MAXIMO_DIAS * 86_400_000) {
      throw new BadRequestException({ code: 'RANGO_INVALIDO', message: `El rango debe ser de hasta ${RANGO_MAXIMO_DIAS} días.` });
    }

    const sesiones = await this.visibles(actor)
      .andWhere('s.inicioAt BETWEEN :desde AND :hasta', { desde, hasta })
      .orderBy('s.inicioAt', 'ASC')
      .getMany();
    const conteos = await this.conteos(
      sesiones.map((s) => s.id),
      entidad,
      actor.sub,
    );
    const responsables = await this.mr2.usuariosPorId(sesiones.map((s) => s.responsableId));

    return sesiones.map((sesion) => ({
      ...this.resumen(sesion),
      cupo: entidad ? null : sesion.cupo,
      responsable: { id: sesion.responsableId, nombre: responsables.get(sesion.responsableId)?.name ?? null },
      ...(conteos.get(sesion.id) ?? { asignadas: 0, asistieron: 0, noAsistieron: 0 }),
    }));
  }

  /**
   * An entidad-bound account gets its own companies only, or every one if it runs the session.
   * Either way the cupo, the attendance link and the addresses typed into it are left out.
   */
  async detalle(id: string, actor: JwtPayload) {
    const entidad = entidadDelAlcance(actor);
    const sesion = await this.visibles(actor).andWhere('s.id = :id', { id }).getOne();
    if (!sesion) throw noEncontrada();

    const soloEntidad = sesion.responsableId === actor.sub ? null : entidad;

    const todas = await this.db.manager.find(Participacion, {
      where: { sesionGrupalId: id },
      order: { createdAt: 'ASC' },
    });
    const seguimientos = await this.db.manager.find(Seguimiento, {
      where: { id: In([...new Set(todas.map((p) => p.seguimientoId))]), ...(soloEntidad && { entidadId: soloEntidad }) },
    });
    const porId = new Map(seguimientos.map((s) => [s.id, s]));
    const participaciones = soloEntidad ? todas.filter((p) => porId.has(p.seguimientoId)) : todas;
    const [empresas, entidades, responsables, progreso, enlace, registros] = await Promise.all([
      this.mr2.empresasPorId(seguimientos.map((s) => s.empresaId)),
      this.mr2.entidadesPorId(seguimientos.map((s) => s.entidadId)),
      this.mr2.usuariosPorId([sesion.responsableId]),
      this.plan.progreso(
        this.db.manager,
        seguimientos.map((s) => s.id),
      ),
      entidad ? null : this.enlaces.vigente(id),
      entidad ? [] : this.db.manager.find(RegistroAsistencia, { where: { sesionGrupalId: id }, order: { createdAt: 'ASC' } }),
    ]);

    return {
      ...this.resumen(sesion),
      cupo: entidad ? null : sesion.cupo,
      motivoCancelacion: sesion.motivoCancelacion,
      cerradaAt: sesion.cerradaAt,
      responsable: { id: sesion.responsableId, nombre: responsables.get(sesion.responsableId)?.name ?? null },
      enlace,
      participantes: participaciones.map((p) => {
        const seguimiento = porId.get(p.seguimientoId);
        const empresa = seguimiento ? empresas.get(seguimiento.empresaId) : undefined;
        return {
          id: p.id,
          estado: p.estado,
          asistenciaOrigen: p.asistenciaOrigen,
          asistenciaAt: p.asistenciaAt,
          motivo: p.motivo,
          reprogramadaDe: p.reprogramadaDe,
          createdAt: p.createdAt,
          seguimiento: {
            id: p.seguimientoId,
            estado: seguimiento?.estado ?? null,
            ...(progreso.get(p.seguimientoId) ?? { asistidas: 0, asignadas: 0 }),
          },
          empresa: empresa
            ? {
                id: empresa.id,
                razonSocial: empresa.razonSocial,
                nombreComercial: empresa.nombreComercial,
                nit: empresa.nit,
                telefono: empresa.telefono,
                email: normalizarEmail(empresa.email),
              }
            : null,
          entidad: seguimiento ? (entidades.get(seguimiento.entidadId)?.nombre ?? null) : null,
        };
      }),
      // Submissions that matched no company in this session. Staff-only: the public page
      // never says which addresses exist.
      registrosSinCoincidencia: registros.filter((r) => r.empresaIds.length === 0).map((r) => ({ email: r.email, createdAt: r.createdAt })),
      registros: registros.length,
    };
  }

  /**
   * Follow-ups that could take a seat in this session: active, under three seats, not already
   * in it. Composed with the company so the picker can search by name or NIT.
   */
  async candidatas(id: string) {
    const sesion = await this.db.manager.findOne(SesionGrupal, { where: { id } });
    if (!sesion) throw noEncontrada();

    const seguimientos: Seguimiento[] = await this.db.manager
      .createQueryBuilder(Seguimiento, 's')
      .where('s.estado = :activo', { activo: SeguimientoEstado.ACTIVO })
      .andWhere(`(SELECT count(*) FROM participaciones p WHERE p.seguimiento_id = s.id AND p.estado IN ('ASIGNADA', 'ASISTIO')) < :plan`, {
        plan: SESIONES_DEL_PLAN,
      })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM participaciones p WHERE p.seguimiento_id = s.id AND p.sesion_grupal_id = :sesion
                      AND p.estado IN ('ASIGNADA', 'ASISTIO'))`,
        { sesion: id },
      )
      .orderBy('s.iniciadoAt', 'ASC')
      .limit(500)
      .getMany();

    const [empresas, entidades, progreso] = await Promise.all([
      this.mr2.empresasPorId(seguimientos.map((s) => s.empresaId)),
      this.mr2.entidadesPorId(seguimientos.map((s) => s.entidadId)),
      this.plan.progreso(
        this.db.manager,
        seguimientos.map((s) => s.id),
      ),
    ]);

    return seguimientos.map((s) => {
      const empresa = empresas.get(s.empresaId);
      return {
        seguimientoId: s.id,
        iniciadoAt: s.iniciadoAt,
        empresa: empresa
          ? { id: empresa.id, razonSocial: empresa.razonSocial, nit: empresa.nit, tieneEmail: !!normalizarEmail(empresa.email) }
          : null,
        entidad: entidades.get(s.entidadId)?.nombre ?? null,
        ...(progreso.get(s.id) ?? { asistidas: 0, asignadas: 0 }),
      };
    });
  }

  /** MR2 accounts that can run a session: every active account allowed into MasRentable3. */
  async responsables() {
    const usuarios = await this.mr2.usuariosActivos(ROLES_MR3);
    return usuarios.map((u) => ({ id: u.id, nombre: u.name, rol: u.role }));
  }

  // ── Sessions ──────────────────────────────────────────────────────────────────────────

  async crear(dto: CrearSesionGrupalDto, actor: JwtPayload) {
    const inicioAt = fecha(dto.inicioAt);
    if (inicioAt <= new Date()) {
      throw new BadRequestException({ code: 'FECHA_EN_PASADO', message: 'La sesión debe empezar en el futuro.' });
    }
    await this.validarResponsable(dto.responsableId);

    const sesion = await this.db.manager.save(
      this.db.manager.create(SesionGrupal, {
        titulo: dto.titulo ?? 'Sesión de seguimiento',
        inicioAt,
        finAt: new Date(inicioAt.getTime() + (dto.duracionMinutos ?? DURACION_SESION_MINUTOS) * 60_000),
        modalidad: dto.modalidad,
        enlaceVirtual: dto.modalidad === ModalidadSesion.VIRTUAL ? dto.enlaceVirtual : null,
        lugar: dto.modalidad === ModalidadSesion.PRESENCIAL ? dto.lugar : null,
        cupo: dto.cupo ?? null,
        responsableId: dto.responsableId,
        creadoPor: actor.sub,
      }),
    );
    return this.resumen(sesion);
  }

  /**
   * Edits a programmed session. A change of date, place or link is emailed to the companies
   * that still hold a seat, and a change of time revokes the attendance link (its window was
   * computed from the old time).
   */
  async actualizar(id: string, dto: ActualizarSesionGrupalDto) {
    if (dto.responsableId) await this.validarResponsable(dto.responsableId);

    return this.db.transaction(async (manager) => {
      const sesion = (await this.plan.bloquearSesiones(manager, [id])).get(id);
      if (!sesion) throw noEncontrada();
      exigirProgramada(sesion, 'editar la sesión');

      const antes = { ...sesion };
      const duracion = dto.duracionMinutos ?? (sesion.finAt.getTime() - sesion.inicioAt.getTime()) / 60_000;
      if (dto.inicioAt !== undefined) {
        const inicioAt = fecha(dto.inicioAt);
        if (inicioAt.getTime() !== sesion.inicioAt.getTime() && inicioAt <= new Date()) {
          throw new BadRequestException({ code: 'FECHA_EN_PASADO', message: 'La sesión debe empezar en el futuro.' });
        }
        sesion.inicioAt = inicioAt;
      }
      sesion.finAt = new Date(sesion.inicioAt.getTime() + duracion * 60_000);

      if (dto.titulo !== undefined) sesion.titulo = dto.titulo;
      if (dto.modalidad !== undefined) sesion.modalidad = dto.modalidad;
      if (dto.enlaceVirtual !== undefined) sesion.enlaceVirtual = dto.enlaceVirtual;
      if (dto.lugar !== undefined) sesion.lugar = dto.lugar;
      if (dto.responsableId !== undefined) sesion.responsableId = dto.responsableId;
      // Only the field the modality uses survives, so switching VIRTUAL ↔ PRESENCIAL is one edit.
      if (sesion.modalidad === ModalidadSesion.VIRTUAL) sesion.lugar = null;
      else sesion.enlaceVirtual = null;
      if (sesion.modalidad === ModalidadSesion.VIRTUAL ? !sesion.enlaceVirtual : !sesion.lugar) {
        throw new BadRequestException({
          code: 'MODALIDAD_INCOMPLETA',
          message:
            sesion.modalidad === ModalidadSesion.VIRTUAL
              ? 'Falta el enlace de la sesión virtual.'
              : 'Falta el lugar de la sesión presencial.',
        });
      }

      const vivas = await this.vivasEnSesion(manager, id);
      if (dto.cupo !== undefined) {
        if (dto.cupo !== null && dto.cupo < vivas.length) {
          throw new ConflictException({
            code: 'CUPO_MENOR_A_INSCRITAS',
            message: `La sesión ya tiene ${vivas.length} empresa(s) inscrita(s); el cupo no puede ser menor.`,
          });
        }
        sesion.cupo = dto.cupo;
      }

      await manager.save(sesion);

      const cambioHora = antes.inicioAt.getTime() !== sesion.inicioAt.getTime() || antes.finAt.getTime() !== sesion.finAt.getTime();
      const cambioLugar =
        antes.modalidad !== sesion.modalidad || antes.enlaceVirtual !== sesion.enlaceVirtual || antes.lugar !== sesion.lugar;
      if (cambioHora) await this.enlaces.revocar(manager, id);
      const cambioResponsable = antes.responsableId !== sesion.responsableId;
      if (cambioHora || cambioLugar || cambioResponsable) {
        const pendientes = vivas.filter((p) => p.estado === ParticipacionEstado.ASIGNADA);
        const avisos = await this.avisos(manager, pendientes);
        if (cambioHora || cambioLugar) await this.plan.avisarActualizacion(manager, sesion, avisos);
        if (cambioResponsable) await this.plan.avisarResponsable(manager, sesion, avisos);
      }
      return this.resumen(sesion);
    });
  }

  /** Cancels a session nobody has attended. Its companies lose the seat and are told. */
  async cancelar(id: string, motivo: string, actor: JwtPayload) {
    return this.db.transaction(async (manager) => {
      const sesion = (await this.plan.bloquearSesiones(manager, [id])).get(id);
      if (!sesion) throw noEncontrada();
      exigirProgramada(sesion, 'cancelar la sesión');

      const vivas = await this.vivasEnSesion(manager, id);
      if (vivas.some((p) => p.estado === ParticipacionEstado.ASISTIO)) {
        throw new ConflictException({
          code: 'SESION_CON_ASISTENCIA',
          message: 'Ya hay asistencia registrada en esta sesión. Ciérrela en lugar de cancelarla.',
        });
      }

      if (vivas.length) {
        await manager.update(
          Participacion,
          { id: In(vivas.map((p) => p.id)) },
          { estado: ParticipacionEstado.CANCELADA, motivo: `Sesión cancelada: ${motivo}`, actuadoPor: actor.sub },
        );
      }
      sesion.estado = SesionGrupalEstado.CANCELADA;
      sesion.motivoCancelacion = motivo;
      await manager.save(sesion);
      await this.enlaces.terminar(manager, id);
      await this.plan.avisarCancelacion(manager, sesion, await this.avisos(manager, vivas), motivo);
      return this.resumen(sesion);
    });
  }

  /**
   * Closes a session that has taken place: the link stops working and every company still
   * unmarked is marked absent, which frees that seat for another session. Attendance can still
   * be corrected afterwards, by hand or with the Zoom export.
   */
  async cerrar(id: string, actor: JwtPayload) {
    return this.db.transaction(async (manager) => {
      const sesion = (await this.plan.bloquearSesiones(manager, [id])).get(id);
      if (!sesion) throw noEncontrada();
      exigirProgramada(sesion, 'cerrar la sesión');
      exigirIniciada(sesion);

      const resultado = await manager.update(
        Participacion,
        { sesionGrupalId: id, estado: ParticipacionEstado.ASIGNADA },
        { estado: ParticipacionEstado.NO_ASISTIO, asistenciaOrigen: AsistenciaOrigen.CIERRE, actuadoPor: actor.sub },
      );
      sesion.estado = SesionGrupalEstado.CERRADA;
      sesion.cerradaAt = new Date();
      await manager.save(sesion);
      await this.enlaces.terminar(manager, id);
      return { ...this.resumen(sesion), marcadasAusentes: resultado.affected ?? 0 };
    });
  }

  // ── Seats ─────────────────────────────────────────────────────────────────────────────

  async asignar(id: string, seguimientoIds: string[], actor: JwtPayload) {
    const pedidos = [...new Set(seguimientoIds)];

    return conConflictos(() =>
      this.db.transaction(async (manager) => {
        const sesion = (await this.plan.bloquearSesiones(manager, [id])).get(id);
        if (!sesion) throw noEncontrada();
        exigirProgramada(sesion, 'inscribir empresas');

        const seguimientos = await this.plan.bloquearSeguimientos(manager, pedidos);
        const progreso = await this.plan.progreso(manager, pedidos);
        const vivas = await this.vivasEnSesion(manager, id);
        const yaEnSesion = new Set(vivas.map((p) => p.seguimientoId));
        let libres = sesion.cupo === null ? Infinity : sesion.cupo - vivas.length;

        const resultados: Array<{ seguimientoId: string; resultado: ResultadoAsignacion; participacionId?: string }> = [];
        const nuevas: Participacion[] = [];
        for (const seguimientoId of pedidos) {
          const seguimiento = seguimientos.get(seguimientoId);
          let resultado: ResultadoAsignacion = 'ASIGNADA';
          if (!seguimiento) resultado = 'NO_EXISTE';
          else if (seguimiento.estado !== SeguimientoEstado.ACTIVO) resultado = 'SEGUIMIENTO_NO_ACTIVO';
          else if (yaEnSesion.has(seguimientoId)) resultado = 'YA_EN_SESION';
          else if (PlanSeguimientoService.vivas(progreso.get(seguimientoId)) >= SESIONES_DEL_PLAN) resultado = 'PLAN_COMPLETO';
          else if (libres <= 0) resultado = 'SESION_LLENA';

          if (resultado !== 'ASIGNADA') {
            resultados.push({ seguimientoId, resultado });
            continue;
          }
          const participacion = await manager.save(
            manager.create(Participacion, { sesionGrupalId: id, seguimientoId, asignadaPor: actor.sub, actuadoPor: actor.sub }),
          );
          nuevas.push(participacion);
          libres--;
          resultados.push({ seguimientoId, resultado, participacionId: participacion.id });
        }

        const avisos = await this.avisos(manager, nuevas);
        await this.plan.invitar(manager, sesion, avisos);
        await this.plan.avisarResponsable(manager, sesion, avisos);
        return { asignadas: nuevas.length, resultados };
      }),
    );
  }

  /**
   * Moves a company to another session, as MR2 moves a cita: the old seat becomes REPROGRAMADA
   * and a new one points back at it. Old row first: while it is live it still holds the
   * company's seat count.
   */
  async reprogramar(participacionId: string, dto: ReprogramarParticipacionDto, actor: JwtPayload) {
    const previa = await this.db.manager.findOne(Participacion, { where: { id: participacionId } });
    if (!previa) throw new NotFoundException({ code: 'PARTICIPACION_NOT_FOUND', message: 'No existe esa inscripción' });

    return conConflictos(() =>
      this.db.transaction(async (manager) => {
        const sesiones = await this.plan.bloquearSesiones(manager, [previa.sesionGrupalId, dto.sesionGrupalId]);
        await this.plan.bloquearSeguimientos(manager, [previa.seguimientoId]);
        const actual = await this.bloquearParticipacion(manager, participacionId);

        const origen = sesiones.get(actual.sesionGrupalId) as SesionGrupal;
        const destino = sesiones.get(dto.sesionGrupalId);
        if (actual.estado !== ParticipacionEstado.ASIGNADA) {
          throw new ConflictException({
            code: 'PARTICIPACION_NO_REPROGRAMABLE',
            message: 'Solo se puede mover una inscripción que aún no tiene asistencia marcada.',
          });
        }
        if (!destino) throw noEncontrada();
        if (destino.id === origen.id) {
          throw new ConflictException({ code: 'MISMA_SESION', message: 'La empresa ya está en esa sesión.' });
        }
        if (destino.estado !== SesionGrupalEstado.PROGRAMADA || destino.inicioAt <= new Date()) {
          throw new ConflictException({
            code: 'SESION_DESTINO_NO_DISPONIBLE',
            message: 'Solo se puede mover a una sesión programada que no haya empezado.',
          });
        }
        if (destino.cupo !== null && (await this.vivasEnSesion(manager, destino.id)).length >= destino.cupo) {
          throw new ConflictException({ code: 'SESION_LLENA', message: 'La sesión de destino no tiene cupo.' });
        }

        actual.estado = ParticipacionEstado.REPROGRAMADA;
        actual.motivo = dto.motivo;
        actual.actuadoPor = actor.sub;
        await manager.save(actual);
        const nueva = await manager.save(
          manager.create(Participacion, {
            sesionGrupalId: destino.id,
            seguimientoId: actual.seguimientoId,
            reprogramadaDe: actual.id,
            motivo: dto.motivo,
            asignadaPor: actor.sub,
            actuadoPor: actor.sub,
          }),
        );

        const [aviso] = await this.avisos(manager, [nueva]);
        if (aviso) {
          await this.plan.avisarReprogramacion(manager, origen, destino, aviso);
          await this.plan.avisarResponsable(manager, destino, [aviso]);
        }
        return { participacionId: nueva.id, sesionGrupalId: destino.id };
      }),
    );
  }

  /** Takes a company out of a session it has not attended yet, freeing the seat. */
  async retirar(participacionId: string, motivo: string, actor: JwtPayload) {
    return this.db.transaction(async (manager) => {
      const previa = await this.bloquearParticipacion(manager, participacionId);
      if (previa.estado !== ParticipacionEstado.ASIGNADA) {
        throw new ConflictException({
          code: 'PARTICIPACION_NO_RETIRABLE',
          message: 'Solo se puede retirar una inscripción que aún no tiene asistencia marcada.',
        });
      }
      previa.estado = ParticipacionEstado.CANCELADA;
      previa.motivo = motivo;
      previa.actuadoPor = actor.sub;
      await manager.save(previa);
      return { participacionId, estado: previa.estado };
    });
  }

  /**
   * Marks attendance by hand, or corrects a previous mark. A correction needs a reason. Going
   * from absent to present takes a seat back, so it must still fit in the company's three.
   */
  async marcarAsistencia(participacionId: string, dto: AsistenciaManualDto, actor: JwtPayload) {
    const previa = await this.db.manager.findOne(Participacion, { where: { id: participacionId } });
    if (!previa) throw new NotFoundException({ code: 'PARTICIPACION_NOT_FOUND', message: 'No existe esa inscripción' });

    return conConflictos(() =>
      this.db.transaction(async (manager) => {
        const sesion = (await this.plan.bloquearSesiones(manager, [previa.sesionGrupalId])).get(previa.sesionGrupalId) as SesionGrupal;
        await this.plan.bloquearSeguimientos(manager, [previa.seguimientoId]);
        const actual = await this.bloquearParticipacion(manager, participacionId);

        const marcables = [ParticipacionEstado.ASIGNADA, ParticipacionEstado.ASISTIO, ParticipacionEstado.NO_ASISTIO];
        if (!marcables.includes(actual.estado)) {
          throw new ConflictException({
            code: 'PARTICIPACION_NO_MARCABLE',
            message: 'Esta inscripción se movió o se retiró; marque la asistencia en la inscripción vigente.',
          });
        }
        exigirIniciada(sesion);
        if (actual.estado === dto.estado) return { participacionId, estado: actual.estado };
        if (actual.estado !== ParticipacionEstado.ASIGNADA && !dto.motivo) {
          throw new BadRequestException({ code: 'MOTIVO_REQUERIDO', message: 'Explique por qué corrige la asistencia.' });
        }
        if (actual.estado === ParticipacionEstado.NO_ASISTIO && dto.estado === ParticipacionEstado.ASISTIO) {
          const progreso = (await this.plan.progreso(manager, [actual.seguimientoId])).get(actual.seguimientoId);
          if (PlanSeguimientoService.vivas(progreso) >= SESIONES_DEL_PLAN) {
            throw new ConflictException({
              code: 'PLAN_COMPLETO',
              message: 'La empresa ya tiene sus tres sesiones ocupadas. Retírela de una que no haya asistido antes de corregir esta.',
            });
          }
        }

        actual.estado = dto.estado;
        actual.asistenciaOrigen = AsistenciaOrigen.MANUAL;
        actual.asistenciaAt = dto.estado === ParticipacionEstado.ASISTIO ? new Date() : null;
        actual.motivo = dto.motivo ?? actual.motivo;
        actual.actuadoPor = actor.sub;
        await manager.save(actual);
        await this.plan.recalcular(manager, [actual.seguimientoId]);
        return { participacionId, estado: actual.estado };
      }),
    );
  }

  /**
   * Crosses the Zoom attendance export with the companies in this session.
   *
   * Preview by default. With `confirmar`, marks present everyone the export shows and the
   * session still has as unmarked or absent (origen CSV). Nothing from the file is stored: only
   * the marks that result.
   */
  async cruceZoom(id: string, dto: CruceZoomDto, actor: JwtPayload) {
    const enZoom = new Set(dto.emails.map((e) => normalizarEmail(e)).filter((e): e is string => !!e));

    return this.db.transaction(async (manager) => {
      const sesion = (await this.plan.bloquearSesiones(manager, [id])).get(id);
      if (!sesion) throw noEncontrada();
      if (dto.confirmar) {
        if (sesion.estado === SesionGrupalEstado.CANCELADA) exigirProgramada(sesion, 'marcar asistencia');
        exigirIniciada(sesion);
      }

      const participaciones = await manager.find(Participacion, {
        where: {
          sesionGrupalId: id,
          estado: In([ParticipacionEstado.ASIGNADA, ParticipacionEstado.ASISTIO, ParticipacionEstado.NO_ASISTIO]),
        },
      });
      const empresas = await this.plan.empresasDeSeguimientos(
        manager,
        participaciones.map((p) => p.seguimientoId),
      );
      if (dto.confirmar)
        await this.plan.bloquearSeguimientos(
          manager,
          participaciones.map((p) => p.seguimientoId),
        );
      const progreso = await this.plan.progreso(
        manager,
        participaciones.map((p) => p.seguimientoId),
      );

      const fila = (p: Participacion) => {
        const { nombre, email } = destinatario(empresas.get(p.seguimientoId));
        return { participacionId: p.id, empresa: nombre, email, estado: p.estado, asistenciaOrigen: p.asistenciaOrigen };
      };
      const marcar: Participacion[] = [];
      const planCompleto: Participacion[] = [];
      const yaMarcadas: Participacion[] = [];
      const soloEnlace: Participacion[] = [];
      const sinEmail: Participacion[] = [];
      const coinciden = new Set<string>();

      for (const p of participaciones) {
        const email = destinatario(empresas.get(p.seguimientoId)).email;
        if (!email) {
          // Already present (by hand): nothing left to do with it here.
          (p.estado === ParticipacionEstado.ASISTIO ? yaMarcadas : sinEmail).push(p);
          continue;
        }
        const esta = enZoom.has(email);
        if (esta) coinciden.add(email);
        if (esta && p.estado === ParticipacionEstado.ASISTIO) yaMarcadas.push(p);
        else if (
          esta &&
          p.estado === ParticipacionEstado.NO_ASISTIO &&
          PlanSeguimientoService.vivas(progreso.get(p.seguimientoId)) >= SESIONES_DEL_PLAN
        ) {
          planCompleto.push(p);
        } else if (esta) marcar.push(p);
        else if (p.estado === ParticipacionEstado.ASISTIO && p.asistenciaOrigen === AsistenciaOrigen.ENLACE) soloEnlace.push(p);
      }

      if (dto.confirmar && marcar.length) {
        const ahora = new Date();
        for (const p of marcar) {
          p.estado = ParticipacionEstado.ASISTIO;
          p.asistenciaOrigen = AsistenciaOrigen.CSV;
          p.asistenciaAt = ahora;
          p.actuadoPor = actor.sub;
        }
        await manager.save(marcar);
        const ids = marcar.map((p) => p.seguimientoId);
        await this.plan.recalcular(manager, ids);
        const despues = await this.plan.progreso(manager, ids);
        const seguimientoDe = new Map(marcar.map((p) => [p.id, p.seguimientoId]));
        const avisos = await this.avisos(manager, marcar);
        await this.plan.confirmarAsistencia(
          manager,
          sesion,
          avisos.map((a) => ({ ...a, asistidas: despues.get(seguimientoDe.get(a.participacionId) as string)?.asistidas ?? 0 })),
        );
      }

      return {
        confirmado: dto.confirmar,
        enArchivo: enZoom.size,
        marcar: marcar.map(fila),
        yaMarcadas: yaMarcadas.map(fila),
        planCompleto: planCompleto.map(fila),
        soloEnlace: soloEnlace.map(fila),
        sinEmail: sinEmail.map(fila),
        sinCoincidencia: [...enZoom].filter((e) => !coinciden.has(e)),
      };
    });
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────────────

  /**
   * The sessions this account may see: all of them for the global roles; for an entidad-bound
   * one, those a company of its entidad has held a seat in (what its follow-ups already list)
   * and those it runs itself.
   */
  private visibles(actor: JwtPayload): SelectQueryBuilder<SesionGrupal> {
    const entidad = entidadDelAlcance(actor);
    const consulta = this.db.manager.createQueryBuilder(SesionGrupal, 's');
    if (!entidad) return consulta;
    return consulta.where(
      `(s.responsable_id = :yo OR EXISTS (
         SELECT 1 FROM participaciones p JOIN seguimientos sg ON sg.id = p.seguimiento_id
          WHERE p.sesion_grupal_id = s.id AND sg.entidad_id = :entidad))`,
      { yo: actor.sub, entidad },
    );
  }

  private resumen(sesion: SesionGrupal) {
    return {
      id: sesion.id,
      titulo: sesion.titulo,
      inicioAt: sesion.inicioAt,
      finAt: sesion.finAt,
      modalidad: sesion.modalidad,
      enlaceVirtual: sesion.enlaceVirtual,
      lugar: sesion.lugar,
      cupo: sesion.cupo,
      estado: sesion.estado,
    };
  }

  private async validarResponsable(id: string): Promise<void> {
    const usuario = await this.mr2.usuario(id);
    if (!usuario?.isActive || !ROLES_MR3.includes(usuario.role)) {
      throw new BadRequestException({ code: 'RESPONSABLE_NO_VALIDO', message: 'El responsable debe ser una cuenta activa del programa.' });
    }
  }

  private vivasEnSesion(manager: EntityManager, sesionId: string): Promise<Participacion[]> {
    return manager.find(Participacion, { where: { sesionGrupalId: sesionId, estado: In([...PARTICIPACION_VIVA]) } });
  }

  private async bloquearParticipacion(manager: EntityManager, id: string): Promise<Participacion> {
    const fila = await manager.createQueryBuilder(Participacion, 'p').setLock('pessimistic_write').where('p.id = :id', { id }).getOne();
    if (!fila) throw new NotFoundException({ code: 'PARTICIPACION_NOT_FOUND', message: 'No existe esa inscripción' });
    return fila;
  }

  /** Participations as email notices: each with the MR2 company behind its follow-up. */
  private async avisos(manager: EntityManager, participaciones: Participacion[]): Promise<Aviso[]> {
    if (!participaciones.length) return [];
    const seguimientos = await manager.find(Seguimiento, {
      where: { id: In([...new Set(participaciones.map((p) => p.seguimientoId))]) },
    });
    const empresaDe = new Map(seguimientos.map((s) => [s.id, s.empresaId]));
    return participaciones
      .filter((p) => empresaDe.has(p.seguimientoId))
      .map((p) => ({ participacionId: p.id, empresaId: empresaDe.get(p.seguimientoId) as string }));
  }

  /** Seats per session. Given an `entidad`, only its companies', except in sessions `yo` runs. */
  private async conteos(ids: string[], entidad: string | null, yo: string) {
    const resultado = new Map<string, { asignadas: number; asistieron: number; noAsistieron: number }>();
    if (!ids.length) return resultado;
    const filas: Array<{ sesion_grupal_id: string; asignadas: string; asistieron: string; no_asistieron: string }> = await this.db.query(
      `SELECT sesion_grupal_id,
              count(*) FILTER (WHERE estado IN ('ASIGNADA', 'ASISTIO')) AS asignadas,
              count(*) FILTER (WHERE estado = 'ASISTIO')                AS asistieron,
              count(*) FILTER (WHERE estado = 'NO_ASISTIO')             AS no_asistieron
         FROM participaciones
        WHERE sesion_grupal_id = ANY($1::uuid[])
          AND ($2::uuid IS NULL
               OR seguimiento_id IN (SELECT id FROM seguimientos WHERE entidad_id = $2::uuid)
               OR sesion_grupal_id IN (SELECT id FROM sesiones_grupales WHERE responsable_id = $3::uuid))
        GROUP BY sesion_grupal_id`,
      [ids, entidad, yo],
    );
    for (const f of filas) {
      resultado.set(f.sesion_grupal_id, {
        asignadas: Number(f.asignadas),
        asistieron: Number(f.asistieron),
        noAsistieron: Number(f.no_asistieron),
      });
    }
    return resultado;
  }
}
