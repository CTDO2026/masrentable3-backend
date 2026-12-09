import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, MoreThanOrEqual, Raw, Repository } from 'typeorm';
import { MR2 } from './mr2.constants';
import { SesionEstado, UserRole } from './enums/mr2.enums';
import { Mr2Direccionamiento, Mr2Empresa, Mr2Entidad, Mr2Sesion, Mr2SesionAccion, Mr2Usuario } from './entities/mr2.entities';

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
    @InjectRepository(Mr2Direccionamiento, MR2) private readonly direccionamientos: Repository<Mr2Direccionamiento>,
    config: ConfigService,
  ) {
    this.direccionamientoDelPlan = config.get<string | null>('mr2_direccionamiento_seguimiento_id') ?? null;
  }

  /**
   * The MR2 direccionamiento that means "follow-up plan" (MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID).
   * Null when unset, outside prod: then no acta qualifies.
   */
  readonly direccionamientoDelPlan: string | null;

  /** Whether this acta sends its company to MasRentable3: signed, and directed to the plan. */
  tienePlan(sesion: Mr2Sesion | undefined): boolean {
    return (
      !!sesion &&
      !!this.direccionamientoDelPlan &&
      sesion.estado === SesionEstado.FIRMADA &&
      (sesion.direccionamientos ?? []).includes(this.direccionamientoDelPlan)
    );
  }

  direccionamiento(id: string): Promise<Mr2Direccionamiento | null> {
    return this.direccionamientos.findOne({ where: { id } });
  }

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

  /**
   * Ids of the companies whose legal name, trade name or NIT contain `texto`, ignoring case.
   * For the NIT, only digits count on both sides, so "900.123" finds "900123456-7".
   *
   * Capped at `limite`: a search that matches more companies than that is too broad to page
   * through anyway, and the cap keeps the IN list MR3 builds from it bounded.
   */
  async empresasQueCoinciden(texto: string, limite = 2000): Promise<string[]> {
    // LIKE's own wildcards in what the user typed are literal text, not patterns.
    const patron = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const digitos = texto.replace(/\D/g, '');
    const filas = await this.empresas
      .createQueryBuilder('e')
      .select('e.id', 'id')
      .where(
        new Brackets((o) => {
          o.where('e.razonSocial ILIKE :patron', { patron })
            .orWhere('e.nombreComercial ILIKE :patron', { patron })
            .orWhere('e.nit ILIKE :patron', { patron });
          // Three digits at least: fewer would match nearly every NIT.
          if (digitos.length >= 3) o.orWhere(`regexp_replace(e.nit, '\\D', '', 'g') LIKE :digitos`, { digitos: `%${digitos}%` });
        }),
      )
      .limit(limite)
      .getRawMany<{ id: string }>();
    return filas.map((fila) => fila.id);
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
   * Signed actas directed to the follow-up plan's direccionamiento, signed at or after
   * `desde`, oldest first. Empty when no direccionamiento is configured.
   *
   * `direccionamientos @> '["<id>"]'` is jsonb containment. MR2 has no index on that column;
   * at MR2's size (thousands of actas) the scan costs milliseconds once a minute. If it grows
   * far beyond that, a GIN index on `sesiones.direccionamientos` in MR2 serves this as is.
   *
   * `id` breaks ties so that paging by `firmadoAt` stays deterministic when two actas share a
   * timestamp.
   */
  async firmadasConPlanDesde(desde: Date, limite: number): Promise<Mr2Sesion[]> {
    if (!this.direccionamientoDelPlan) return [];
    return this.sesiones.find({
      where: {
        estado: SesionEstado.FIRMADA,
        firmadoAt: MoreThanOrEqual(desde),
        direccionamientos: Raw((columna) => `${columna} @> :plan::jsonb`, {
          plan: JSON.stringify([this.direccionamientoDelPlan]),
        }),
      },
      order: { firmadoAt: 'ASC', id: 'ASC' },
      take: limite,
    });
  }
}
