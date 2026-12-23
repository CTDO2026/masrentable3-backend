import { ConflictException } from '@nestjs/common';
import { SeguimientoEstado } from 'src/seguimientos/entities/seguimiento.entity';
import { SesionesGrupalesService } from './sesiones-grupales.service';
import { SesionGrupalEstado } from './entities/sesion-grupal.entity';
import { Participacion, ParticipacionEstado } from './entities/participacion.entity';
import { PlanSeguimientoService } from './plan-seguimiento.service';
import { Seguimiento } from 'src/seguimientos/entities/seguimiento.entity';

const ACTOR = { sub: 'staff-1' } as never;
const FUTURO = new Date(Date.now() + 86_400_000);

function montar({ cupo = null as number | null, vivasEnSesion = [] as Array<Partial<Participacion>> } = {}) {
  const sesion = {
    id: 'ses-1',
    estado: SesionGrupalEstado.PROGRAMADA,
    cupo,
    inicioAt: FUTURO,
    finAt: new Date(FUTURO.getTime() + 7_200_000),
  };
  const seguimientos = new Map([
    ['activo', { id: 'activo', estado: SeguimientoEstado.ACTIVO, empresaId: 'e-a' }],
    ['activo-2', { id: 'activo-2', estado: SeguimientoEstado.ACTIVO, empresaId: 'e-a2' }],
    ['finalizado', { id: 'finalizado', estado: SeguimientoEstado.FINALIZADO, empresaId: 'e-f' }],
    ['ya-dentro', { id: 'ya-dentro', estado: SeguimientoEstado.ACTIVO, empresaId: 'e-y' }],
    ['lleno', { id: 'lleno', estado: SeguimientoEstado.ACTIVO, empresaId: 'e-l' }],
  ]);
  const guardadas: Array<Partial<Participacion>> = [];
  const orden: string[] = [];

  const manager = {
    find: jest.fn((entidad: unknown) => Promise.resolve(entidad === Seguimiento ? [...seguimientos.values()] : vivasEnSesion)),
    create: jest.fn((_e: unknown, datos: Partial<Participacion>) => ({ ...datos })),
    save: jest.fn((fila: Partial<Participacion>) => {
      orden.push(fila.estado ?? 'NUEVA');
      const guardada = { id: `p-${guardadas.length + 1}`, ...fila };
      guardadas.push(guardada);
      return Promise.resolve(guardada);
    }),
  };
  const db = {
    manager,
    transaction: jest.fn((fn: (m: typeof manager) => Promise<unknown>) => fn(manager)),
  };
  const plan = {
    bloquearSesiones: jest.fn().mockResolvedValue(new Map([['ses-1', sesion]])),
    bloquearSeguimientos: jest.fn().mockResolvedValue(seguimientos),
    progreso: jest.fn().mockResolvedValue(new Map([['lleno', { asistidas: 2, asignadas: 1 }]])),
    invitar: jest.fn(),
    avisarReprogramacion: jest.fn(),
    avisarResponsable: jest.fn(),
    avisarActualizacion: jest.fn(),
  };
  const servicio = new SesionesGrupalesService(db as never, {} as never, plan as never, {} as never);
  return { servicio, plan, guardadas, orden, manager, sesion };
}

describe('SesionesGrupalesService.asignar', () => {
  it('gives each company its own result, so one refusal does not block the rest', async () => {
    const { servicio, plan } = montar({ vivasEnSesion: [{ id: 'x', seguimientoId: 'ya-dentro', estado: ParticipacionEstado.ASIGNADA }] });

    const { asignadas, resultados } = await servicio.asignar('ses-1', ['activo', 'finalizado', 'ya-dentro', 'lleno', 'fantasma'], ACTOR);

    expect(asignadas).toBe(1);
    expect(Object.fromEntries(resultados.map((r) => [r.seguimientoId, r.resultado]))).toEqual({
      activo: 'ASIGNADA',
      finalizado: 'SEGUIMIENTO_NO_ACTIVO',
      'ya-dentro': 'YA_EN_SESION',
      lleno: 'PLAN_COMPLETO',
      fantasma: 'NO_EXISTE',
    });
    expect(plan.invitar).toHaveBeenCalledTimes(1);
    expect(plan.avisarResponsable).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'ses-1' }), [
      { participacionId: 'p-1', empresaId: 'e-a' },
    ]);
  });

  it('stops at the session cupo, counting who is already in', async () => {
    const { servicio } = montar({ cupo: 2, vivasEnSesion: [{ id: 'x', seguimientoId: 'otro', estado: ParticipacionEstado.ASISTIO }] });

    const { resultados } = await servicio.asignar('ses-1', ['activo', 'activo-2'], ACTOR);

    expect(resultados.map((r) => r.resultado)).toEqual(['ASIGNADA', 'SESION_LLENA']);
  });

  it('refuses a session that is no longer programmed', async () => {
    const { servicio, sesion } = montar();
    sesion.estado = SesionGrupalEstado.CERRADA;
    await expect(servicio.asignar('ses-1', ['activo'], ACTOR)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('SesionesGrupalesService.actualizar', () => {
  it('tells a new responsable about the companies already in, and nobody when it did not change', async () => {
    const { servicio, plan, sesion } = montar({
      vivasEnSesion: [{ id: 'x', seguimientoId: 'activo', estado: ParticipacionEstado.ASIGNADA }],
    });
    Object.assign(sesion, { modalidad: 'PRESENCIAL', lugar: 'Sala 1', enlaceVirtual: null, responsableId: 'u-1' });
    Object.assign(servicio, { mr2: { usuario: jest.fn().mockResolvedValue({ isActive: true, role: 'PROFESIONAL_ENTIDAD' }) } });

    await servicio.actualizar('ses-1', { responsableId: 'u-1' });
    expect(plan.avisarResponsable).not.toHaveBeenCalled();

    await servicio.actualizar('ses-1', { responsableId: 'u-2' });
    expect(plan.avisarResponsable).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ responsableId: 'u-2' }), [
      { participacionId: 'x', empresaId: 'e-a' },
    ]);
    expect(plan.avisarActualizacion).not.toHaveBeenCalled();
  });
});

describe('PlanSeguimientoService.vivas', () => {
  it('counts assigned and attended seats', () => {
    expect(PlanSeguimientoService.vivas({ asistidas: 2, asignadas: 1 })).toBe(3);
    expect(PlanSeguimientoService.vivas(undefined)).toBe(0);
  });
});

describe('SesionesGrupalesService.reprogramar', () => {
  it('retires the old seat before creating the new one, and links them', async () => {
    const { servicio, plan, guardadas, orden, manager } = montar();
    const destino = { id: 'ses-2', estado: SesionGrupalEstado.PROGRAMADA, cupo: null as number | null, inicioAt: FUTURO };
    plan.bloquearSesiones.mockResolvedValue(
      new Map<string, unknown>([
        ['ses-1', { id: 'ses-1', inicioAt: FUTURO }],
        ['ses-2', destino],
      ]),
    );
    const previa = { id: 'p-viejo', sesionGrupalId: 'ses-1', seguimientoId: 'activo', estado: ParticipacionEstado.ASIGNADA };
    (servicio as unknown as { db: { manager: { findOne: jest.Mock } } }).db.manager.findOne = jest.fn().mockResolvedValue(previa);
    (manager as unknown as { createQueryBuilder: jest.Mock }).createQueryBuilder = jest.fn(() => ({
      setLock: () => ({ where: () => ({ getOne: () => Promise.resolve({ ...previa }) }) }),
    }));

    await servicio.reprogramar('p-viejo', { sesionGrupalId: 'ses-2', motivo: 'La empresa pidió otra fecha' }, ACTOR);

    expect(orden).toEqual([ParticipacionEstado.REPROGRAMADA, 'NUEVA']);
    expect(guardadas[1]).toEqual(expect.objectContaining({ sesionGrupalId: 'ses-2', reprogramadaDe: 'p-viejo' }));
    expect(plan.avisarReprogramacion).toHaveBeenCalled();
    expect(plan.avisarResponsable).toHaveBeenCalledWith(expect.anything(), destino, [{ participacionId: 'p-2', empresaId: 'e-a' }]);
  });

  it('will not move a seat that already has attendance', async () => {
    const { servicio, plan, manager } = montar();
    plan.bloquearSesiones.mockResolvedValue(
      new Map([
        ['ses-1', { id: 'ses-1' }],
        ['ses-2', { id: 'ses-2' }],
      ]),
    );
    const previa = { id: 'p-viejo', sesionGrupalId: 'ses-1', seguimientoId: 'activo', estado: ParticipacionEstado.ASISTIO };
    (servicio as unknown as { db: { manager: { findOne: jest.Mock } } }).db.manager.findOne = jest.fn().mockResolvedValue(previa);
    (manager as unknown as { createQueryBuilder: jest.Mock }).createQueryBuilder = jest.fn(() => ({
      setLock: () => ({ where: () => ({ getOne: () => Promise.resolve({ ...previa }) }) }),
    }));

    await expect(
      servicio.reprogramar('p-viejo', { sesionGrupalId: 'ses-2', motivo: 'Cambio de fecha pedido' }, ACTOR),
    ).rejects.toMatchObject({
      response: { code: 'PARTICIPACION_NO_REPROGRAMABLE' },
    });
  });
});
