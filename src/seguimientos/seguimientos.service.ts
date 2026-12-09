import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository, SelectQueryBuilder } from 'typeorm';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { normalizarEmail } from '@common/utils/texto.util';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { isGlobalRole } from 'src/mr2/enums/mr2.enums';
import { PlanSeguimientoService } from 'src/sesiones-grupales/plan-seguimiento.service';
import { Participacion, SESIONES_DEL_PLAN } from 'src/sesiones-grupales/entities/participacion.entity';
import { SesionGrupal } from 'src/sesiones-grupales/entities/sesion-grupal.entity';
import { Seguimiento, SeguimientoEstado } from './entities/seguimiento.entity';

/**
 * Who sees which follow-ups follows MR2's rule: the three global roles see every entidad, and
 * an entidad-bound account sees only its own. The entidad comes from MR2's `users` row, which
 * JwtStrategy re-read on this very request.
 */
function conAlcance(consulta: SelectQueryBuilder<Seguimiento>, actor: JwtPayload): SelectQueryBuilder<Seguimiento> {
  if (isGlobalRole(actor.role)) return consulta;
  if (!actor.entidadId) throw new ForbiddenException({ code: 'SIN_ENTIDAD', message: 'Su cuenta no está asociada a ninguna entidad' });
  return consulta.andWhere('s.entidad_id = :entidad', { entidad: actor.entidadId });
}

@Injectable()
export class SeguimientosService {
  constructor(
    @InjectRepository(Seguimiento) private readonly repo: Repository<Seguimiento>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly mr2: Mr2LecturaService,
    private readonly plan: PlanSeguimientoService,
  ) {}

  async listar(
    actor: JwtPayload,
    {
      offset = 0,
      limit = 50,
      pendientes = false,
      q,
      estado,
      entidadId,
    }: { offset?: number; limit?: number; pendientes?: boolean; q?: string; estado?: SeguimientoEstado; entidadId?: string },
  ) {
    let consulta = conAlcance(this.repo.createQueryBuilder('s'), actor);
    if (estado) consulta = consulta.andWhere('s.estado = :estado', { estado });
    // On top of the scope, never instead of it: an entidad-bound account asking for another
    // entidad gets an empty page, not that entidad's companies.
    if (entidadId) consulta = consulta.andWhere('s.entidad_id = :entidadFiltro', { entidadFiltro: entidadId });
    /**
     * The company's names and NIT are MR2's, read live, so the search runs there and comes back
     * as company ids. No match means an empty page without asking MR3's database at all.
     */
    if (q) {
      const empresas = await this.mr2.empresasQueCoinciden(q);
      if (!empresas.length) return { data: [], total: 0, offset, limit };
      consulta = consulta.andWhere('s.empresa_id IN (:...empresas)', { empresas });
    }
    if (pendientes) {
      consulta = consulta
        .andWhere('s.estado = :activo', { activo: SeguimientoEstado.ACTIVO })
        .andWhere(
          `(SELECT count(*) FROM participaciones p WHERE p.seguimiento_id = s.id AND p.estado IN ('ASIGNADA', 'ASISTIO')) < :plan`,
          { plan: SESIONES_DEL_PLAN },
        );
    }
    const [filas, total] = await consulta.orderBy('s.iniciadoAt', 'DESC').offset(offset).limit(Math.min(limit, 200)).getManyAndCount();
    return { data: await this.componer(filas), total, offset, limit };
  }

  /**
   * The entidades that have follow-ups this account can see, by name. What the list's entidad
   * filter offers: an entidad with no follow-ups would only ever give an empty page.
   */
  async entidades(actor: JwtPayload): Promise<Array<{ id: string; nombre: string }>> {
    const filas = await conAlcance(this.repo.createQueryBuilder('s'), actor)
      .select('s.entidad_id', 'id')
      .distinct(true)
      .getRawMany<{ id: string }>();
    const porId = await this.mr2.entidadesPorId(filas.map((fila) => fila.id));
    return [...porId.values()]
      .map((entidad) => ({ id: entidad.id, nombre: entidad.nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async detalle(actor: JwtPayload, id: string) {
    const fila = await conAlcance(this.repo.createQueryBuilder('s'), actor).andWhere('s.id = :id', { id }).getOne();
    if (!fila) throw new NotFoundException({ code: 'SEGUIMIENTO_NOT_FOUND', message: 'No existe ese seguimiento' });

    const [compuesto] = await this.componer([fila]);
    const acuerdos = await this.mr2.acuerdosDeSesion(fila.sesionId);
    const sesion = (await this.mr2.sesionesPorId([fila.sesionId])).get(fila.sesionId);

    return {
      ...compuesto,
      acta: sesion
        ? {
            resumen: sesion.actaResumen,
            recomendacion: sesion.actaRecomendacion,
            montoApoyoRequerido: sesion.montoApoyoRequerido,
          }
        : null,
      acuerdos: acuerdos.map((accion) => ({
        orden: accion.orden,
        descripcion: accion.descripcion,
        responsable: accion.responsable,
        plazoDias: accion.plazoDias,
      })),
      sesiones: await this.historial(fila.id),
    };
  }

  /**
   * Every seat the company has held, oldest first, with the session it was in. Rescheduled and
   * withdrawn seats stay in, so the chain of moves (`reprogramadaDe`) reads as it happened.
   */
  private async historial(seguimientoId: string) {
    const participaciones = await this.db.manager.find(Participacion, { where: { seguimientoId }, order: { createdAt: 'ASC' } });
    const sesiones = participaciones.length
      ? await this.db.manager.find(SesionGrupal, { where: { id: In([...new Set(participaciones.map((p) => p.sesionGrupalId))]) } })
      : [];
    const porId = new Map(sesiones.map((s) => [s.id, s]));
    return participaciones.map((p) => {
      const sesion = porId.get(p.sesionGrupalId);
      return {
        participacionId: p.id,
        estado: p.estado,
        asistenciaOrigen: p.asistenciaOrigen,
        asistenciaAt: p.asistenciaAt,
        motivo: p.motivo,
        reprogramadaDe: p.reprogramadaDe,
        createdAt: p.createdAt,
        sesion: sesion
          ? {
              id: sesion.id,
              titulo: sesion.titulo,
              inicioAt: sesion.inicioAt,
              finAt: sesion.finAt,
              modalidad: sesion.modalidad,
              estado: sesion.estado,
            }
          : null,
      };
    });
  }

  /**
   * Adds what MR2 knows, read live: company, operator, consultant and the session's CURRENT
   * state. Read live rather than copied at intake, so a name corrected in MR2 shows corrected
   * here. Also, a SUPER_USER can still void a signed acta in MR2, and `sesionVigente` makes
   * that visible instead of silently following up on an acta that no longer stands.
   */
  private async componer(filas: Seguimiento[]) {
    const [empresas, entidades, sesiones, profesionales, progreso] = await Promise.all([
      this.mr2.empresasPorId(filas.map((fila) => fila.empresaId)),
      this.mr2.entidadesPorId(filas.map((fila) => fila.entidadId)),
      this.mr2.sesionesPorId(filas.map((fila) => fila.sesionId)),
      this.mr2.usuariosPorId(filas.map((fila) => fila.profesionalId)),
      this.plan.progreso(
        this.db.manager,
        filas.map((fila) => fila.id),
      ),
    ]);

    return filas.map((fila) => {
      const empresa = empresas.get(fila.empresaId);
      const sesion = sesiones.get(fila.sesionId);
      const avance = progreso.get(fila.id) ?? { asistidas: 0, asignadas: 0 };
      return {
        id: fila.id,
        estado: fila.estado,
        iniciadoAt: fila.iniciadoAt,
        sesionId: fila.sesionId,
        sesionVigente: this.mr2.tienePlan(sesion),
        progreso: { ...avance, porAsignar: Math.max(0, SESIONES_DEL_PLAN - avance.asistidas - avance.asignadas), total: SESIONES_DEL_PLAN },
        empresa: empresa
          ? {
              id: empresa.id,
              razonSocial: empresa.razonSocial,
              nombreComercial: empresa.nombreComercial,
              nit: empresa.nit,
              municipio: empresa.municipio,
              sector: empresa.sector,
              retirada: empresa.retirada,
              // Without an email the company gets no invitations and can neither confirm
              // through the attendance link nor be matched in a Zoom CSV: staff marks it by
              // hand. The UI flags it from this.
              email: normalizarEmail(empresa.email),
              telefono: empresa.telefono,
            }
          : null,
        entidad: entidades.get(fila.entidadId)?.nombre ?? null,
        profesional: profesionales.get(fila.profesionalId)?.name ?? null,
      };
    });
  }
}
