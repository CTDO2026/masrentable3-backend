import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '@auth/guards/roles.guard';
import { UserRole } from 'src/mr2/enums/mr2.enums';
import { Seguimiento } from 'src/seguimientos/entities/seguimiento.entity';
import { SesionesGrupalesController } from './sesiones-grupales.controller';
import { SesionesGrupalesService } from './sesiones-grupales.service';

const PROFESIONAL = { sub: 'u-1', role: UserRole.PROFESIONAL_ENTIDAD, entidadId: 'ent-1' } as never;
const COORDINACION = { sub: 'u-2', role: UserRole.ADMIN_CTDO, entidadId: null } as never;

function puede(metodo: keyof SesionesGrupalesController, role: UserRole): boolean {
  const contexto = {
    getHandler: () => SesionesGrupalesController.prototype[metodo],
    getClass: () => SesionesGrupalesController,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  };
  try {
    return new RolesGuard(new Reflector()).canActivate(contexto as never);
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

describe('who may use the group sessions', () => {
  const rutas = Object.getOwnPropertyNames(SesionesGrupalesController.prototype).filter((m) => m !== 'constructor') as Array<
    keyof SesionesGrupalesController
  >;

  it('lets the consultant into the calendar and the detail, and nothing else', () => {
    expect(rutas.filter((ruta) => puede(ruta, UserRole.PROFESIONAL_ENTIDAD))).toEqual(['listar', 'detalle']);
  });

  it('keeps what the global roles had, and ADMIN_ENTIDAD out', () => {
    expect(rutas.filter((ruta) => puede(ruta, UserRole.ADMIN_CCC))).toEqual(['listar', 'responsables', 'detalle', 'candidatas']);
    expect(rutas.every((ruta) => puede(ruta, UserRole.ADMIN_CTDO))).toBe(true);
    expect(rutas.some((ruta) => puede(ruta, UserRole.ADMIN_ENTIDAD))).toBe(false);
  });
});

function montar(sesion: unknown = { id: 'ses-1', responsableId: 'u-9', cupo: 10 }) {
  const seguimientos = [
    { id: 's-propio', empresaId: 'e-1', entidadId: 'ent-1' },
    { id: 's-ajeno', empresaId: 'e-2', entidadId: 'ent-2' },
  ];
  const consulta = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(sesion),
    getMany: jest.fn().mockResolvedValue([sesion]),
  };
  const manager = {
    createQueryBuilder: jest.fn(() => consulta),
    find: jest.fn((entidad: { name: string }, { where }: { where: { entidadId?: string } }) => {
      if (entidad === Seguimiento) return Promise.resolve(seguimientos.filter((s) => !where.entidadId || s.entidadId === where.entidadId));
      if (entidad.name === 'Participacion')
        return Promise.resolve([
          { id: 'p-1', seguimientoId: 's-propio' },
          { id: 'p-2', seguimientoId: 's-ajeno' },
        ]);
      return Promise.resolve([{ email: 'otro@b.co', empresaIds: [] }]);
    }),
  };
  const db = { manager, query: jest.fn().mockResolvedValue([]) };
  const mr2 = Object.fromEntries(
    ['empresasPorId', 'entidadesPorId', 'usuariosPorId'].map((m) => [m, jest.fn().mockResolvedValue(new Map())]),
  );
  const plan = { progreso: jest.fn().mockResolvedValue(new Map()) };
  const enlaces = { vigente: jest.fn().mockResolvedValue({ url: 'https://x' }) };
  return { servicio: new SesionesGrupalesService(db as never, mr2 as never, plan as never, enlaces as never), consulta, db };
}

describe('what each role sees of a session', () => {
  it("gives the consultant only their entidad's companies, without cupo, link or stray addresses", async () => {
    const detalle = await montar().servicio.detalle('ses-1', PROFESIONAL);
    expect(detalle.participantes.map((p) => p.id)).toEqual(['p-1']);
    expect(detalle).toMatchObject({ cupo: null, enlace: null, registros: 0, registrosSinCoincidencia: [] });
  });

  it('gives the consultant every company in a session they run, still without cupo or link', async () => {
    const detalle = await montar({ id: 'ses-1', responsableId: 'u-1', cupo: 10 }).servicio.detalle('ses-1', PROFESIONAL);
    expect(detalle.participantes.map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(detalle).toMatchObject({ cupo: null, enlace: null, registros: 0, registrosSinCoincidencia: [] });
  });

  it('gives the global roles all of it', async () => {
    const { servicio, consulta } = montar();
    const detalle = await servicio.detalle('ses-1', COORDINACION);
    expect(detalle.participantes.map((p) => p.id)).toEqual(['p-1', 'p-2']);
    expect(detalle).toMatchObject({ cupo: 10, enlace: { url: 'https://x' }, registros: 1 });
    expect(consulta.where).not.toHaveBeenCalled();
  });

  it('limits the calendar, and its counts, to the entidad', async () => {
    const { servicio, consulta, db } = montar();
    const [sesion] = await servicio.listar('2026-12-01T00:00:00-05:00', '2026-12-31T00:00:00-05:00', PROFESIONAL);
    expect(consulta.where).toHaveBeenCalledWith(expect.any(String), { yo: 'u-1', entidad: 'ent-1' });
    expect(db.query).toHaveBeenCalledWith(expect.any(String), [['ses-1'], 'ent-1', 'u-1']);
    expect(sesion.cupo).toBeNull();
  });

  it('answers 404 for a session out of scope, and 403 for an account with no entidad', async () => {
    await expect(montar(null).servicio.detalle('ses-1', PROFESIONAL)).rejects.toBeInstanceOf(NotFoundException);
    const sinEntidad = { sub: 'u-1', role: UserRole.PROFESIONAL_ENTIDAD, entidadId: null } as never;
    await expect(montar().servicio.detalle('ses-1', sinEntidad)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
