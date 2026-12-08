import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { SesionEstado, isGlobalRole } from 'src/mr2/enums/mr2.enums';
import { Seguimiento } from './entities/seguimiento.entity';

/**
 * Who sees which follow-ups follows MR2's rule: the three global roles see every entidad, and
 * an entidad-bound account sees only its own. The entidad comes from MR2's `users` row, which
 * JwtStrategy re-read on this very request.
 */
function alcance(actor: JwtPayload): FindOptionsWhere<Seguimiento> {
  if (isGlobalRole(actor.role)) return {};
  if (!actor.entidadId) throw new ForbiddenException({ code: 'SIN_ENTIDAD', message: 'Su cuenta no está asociada a ninguna entidad' });
  return { entidadId: actor.entidadId };
}

@Injectable()
export class SeguimientosService {
  constructor(
    @InjectRepository(Seguimiento) private readonly repo: Repository<Seguimiento>,
    private readonly mr2: Mr2LecturaService,
  ) {}

  async listar(actor: JwtPayload, offset = 0, limit = 50) {
    const [filas, total] = await this.repo.findAndCount({
      where: alcance(actor),
      order: { iniciadoAt: 'DESC' },
      skip: offset,
      take: Math.min(limit, 200),
    });
    return { data: await this.componer(filas), total, offset, limit };
  }

  async detalle(actor: JwtPayload, id: string) {
    const fila = await this.repo.findOne({ where: { ...alcance(actor), id } });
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
    };
  }

  /**
   * Adds what MR2 knows, read live: company, operator, consultant and the session's CURRENT
   * state. Read live rather than copied at intake, so a name corrected in MR2 shows corrected
   * here. Also, a SUPER_USER can still void a signed acta in MR2, and `sesionVigente` makes
   * that visible instead of silently following up on an acta that no longer stands.
   */
  private async componer(filas: Seguimiento[]) {
    const [empresas, entidades, sesiones, profesionales] = await Promise.all([
      this.mr2.empresasPorId(filas.map((fila) => fila.empresaId)),
      this.mr2.entidadesPorId(filas.map((fila) => fila.entidadId)),
      this.mr2.sesionesPorId(filas.map((fila) => fila.sesionId)),
      this.mr2.usuariosPorId(filas.map((fila) => fila.profesionalId)),
    ]);

    return filas.map((fila) => {
      const empresa = empresas.get(fila.empresaId);
      const sesion = sesiones.get(fila.sesionId);
      return {
        id: fila.id,
        estado: fila.estado,
        iniciadoAt: fila.iniciadoAt,
        sesionId: fila.sesionId,
        sesionVigente: sesion?.estado === SesionEstado.FIRMADA && sesion.planSeguimiento,
        empresa: empresa
          ? {
              id: empresa.id,
              razonSocial: empresa.razonSocial,
              nombreComercial: empresa.nombreComercial,
              nit: empresa.nit,
              municipio: empresa.municipio,
              sector: empresa.sector,
              retirada: empresa.retirada,
            }
          : null,
        entidad: entidades.get(fila.entidadId)?.nombre ?? null,
        profesional: profesionales.get(fila.profesionalId)?.name ?? null,
      };
    });
  }
}
