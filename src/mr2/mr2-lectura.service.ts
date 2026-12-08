import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { MR2 } from './mr2.constants';
import { SesionEstado, UserRole } from './enums/mr2.enums';
import { Mr2Empresa, Mr2Entidad, Mr2Sesion, Mr2SesionAccion, Mr2Usuario } from './entities/mr2.entities';

/**
 * Every read MasRentable3 makes from MasRentable2's database goes through here.
 *
 * One place to look when MR2's schema changes, and the reason no other module injects an
 * `mr2` repository directly.
 */
@Injectable()
export class Mr2LecturaService {
  constructor(
    @InjectRepository(Mr2Usuario, MR2) private readonly usuarios: Repository<Mr2Usuario>,
    @InjectRepository(Mr2Entidad, MR2) private readonly entidades: Repository<Mr2Entidad>,
    @InjectRepository(Mr2Empresa, MR2) private readonly empresas: Repository<Mr2Empresa>,
    @InjectRepository(Mr2Sesion, MR2) private readonly sesiones: Repository<Mr2Sesion>,
    @InjectRepository(Mr2SesionAccion, MR2) private readonly acciones: Repository<Mr2SesionAccion>,
  ) {}

  usuario(id: string): Promise<Mr2Usuario | null> {
    return this.usuarios.findOne({ where: { id } });
  }

  async usuariosPorId(ids: string[]): Promise<Map<string, Mr2Usuario>> {
    if (!ids.length) return new Map();
    const filas = await this.usuarios.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  /** Active accounts with one of these roles, by name. For choosing who runs a group session. */
  usuariosActivos(roles: readonly UserRole[]): Promise<Mr2Usuario[]> {
    return this.usuarios.find({ where: { isActive: true, role: In([...roles]) }, order: { name: 'ASC' } });
  }

  async entidadesPorId(ids: string[]): Promise<Map<string, Mr2Entidad>> {
    if (!ids.length) return new Map();
    const filas = await this.entidades.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  async empresasPorId(ids: string[]): Promise<Map<string, Mr2Empresa>> {
    if (!ids.length) return new Map();
    const filas = await this.empresas.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  async sesionesPorId(ids: string[]): Promise<Map<string, Mr2Sesion>> {
    if (!ids.length) return new Map();
    const filas = await this.sesiones.find({ where: { id: In([...new Set(ids)]) } });
    return new Map(filas.map((fila) => [fila.id, fila]));
  }

  acuerdosDeSesion(sesionId: string): Promise<Mr2SesionAccion[]> {
    return this.acciones.find({ where: { sesionId }, order: { orden: 'ASC' } });
  }

  /**
   * Signed actas whose company chose the follow-up plan, signed at or after `desde`, oldest
   * first. Served by MR2's partial index `idx_sesiones_plan_seguimiento_firmadas`.
   *
   * `id` breaks ties so that paging by `firmadoAt` stays deterministic when two actas share a
   * timestamp.
   */
  firmadasConPlanDesde(desde: Date, limite: number): Promise<Mr2Sesion[]> {
    return this.sesiones.find({
      where: { planSeguimiento: true, estado: SesionEstado.FIRMADA, firmadoAt: MoreThanOrEqual(desde) },
      order: { firmadoAt: 'ASC', id: 'ASC' },
      take: limite,
    });
  }
}
