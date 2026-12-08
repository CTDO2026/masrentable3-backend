import { ConflictException, GoneException, NotFoundException } from '@nestjs/common';
import { AsistenciaPublicaService, RESPUESTA_REGISTRO } from './asistencia-publica.service';
import { SesionGrupalEstado } from './entities/sesion-grupal.entity';
import { ParticipacionEstado } from './entities/participacion.entity';

const HORA = 3_600_000;

function montar({
  abierto = 'ABIERTO' as 'ABIERTO' | 'AUN_NO_ABRE' | 'CERRADO',
  estadoSesion = SesionGrupalEstado.PROGRAMADA,
  empresas = new Map<string, { id: string; email: string | null; razonSocial: string }>([
    ['seg-1', { id: 'emp-1', email: 'Ventas@Empresa.co', razonSocial: 'Empresa Uno' }],
    ['seg-2', { id: 'emp-2', email: 'otra@empresa.co', razonSocial: 'Empresa Dos' }],
  ]),
} = {}) {
  const ahora = Date.now();
  const enlace = {
    id: 'enlace-1',
    sesionGrupalId: 'sesion-1',
    abreAt: new Date(abierto === 'AUN_NO_ABRE' ? ahora + HORA : ahora - HORA),
    cierraAt: new Date(abierto === 'CERRADO' ? ahora - 1000 : ahora + HORA),
  };
  const sesion = {
    id: 'sesion-1',
    titulo: 'Sesión',
    inicioAt: new Date(ahora - HORA),
    finAt: new Date(ahora + HORA),
    estado: estadoSesion,
  };
  const vivas = [
    { id: 'p-1', seguimientoId: 'seg-1', estado: ParticipacionEstado.ASIGNADA },
    { id: 'p-2', seguimientoId: 'seg-2', estado: ParticipacionEstado.ASIGNADA },
  ];

  const manager = {
    insert: jest.fn(),
    update: jest.fn(),
    find: jest.fn().mockResolvedValue([{ id: 'p-1', seguimientoId: 'seg-1', estado: ParticipacionEstado.ASISTIO }]),
  };
  const db = {
    manager: {
      findOne: jest.fn().mockResolvedValue(sesion),
      find: jest.fn().mockResolvedValue(vivas),
    },
    transaction: jest.fn((fn: (m: typeof manager) => Promise<unknown>) => fn(manager)),
  };
  const enlaces = { buscar: jest.fn().mockResolvedValue(enlace) };
  const plan = {
    empresasDeSeguimientos: jest.fn().mockResolvedValue(empresas),
    bloquearSeguimientos: jest.fn(),
    recalcular: jest.fn(),
    progreso: jest.fn().mockResolvedValue(new Map([['seg-1', { asistidas: 2, asignadas: 0 }]])),
    confirmarAsistencia: jest.fn(),
  };
  const servicio = new AsistenciaPublicaService(db as never, enlaces as never, plan as never);
  return { servicio, manager, plan, enlaces };
}

describe('AsistenciaPublicaService.registrar', () => {
  it('answers a known and an unknown address identically', async () => {
    const conocido = montar();
    const desconocido = montar();

    await expect(conocido.servicio.registrar('tok', ' VENTAS@empresa.co ', '1.2.3.4', 'ua')).resolves.toBe(RESPUESTA_REGISTRO);
    await expect(desconocido.servicio.registrar('tok', 'nadie@ninguna.co', '1.2.3.4', 'ua')).resolves.toBe(RESPUESTA_REGISTRO);
  });

  it('marks only the matching company present and queues its confirmation', async () => {
    const { servicio, manager, plan } = montar();
    await servicio.registrar('tok', 'ventas@empresa.co', '1.2.3.4', 'ua');

    expect(manager.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ email: 'ventas@empresa.co', empresaIds: ['emp-1'] }),
    );
    const [, donde, cambios] = manager.update.mock.calls[0];
    expect(donde.estado).toBe(ParticipacionEstado.ASIGNADA);
    expect(cambios).toEqual(expect.objectContaining({ estado: ParticipacionEstado.ASISTIO, asistenciaOrigen: 'ENLACE' }));
    expect(plan.recalcular).toHaveBeenCalledWith(manager, ['seg-1']);
    expect(plan.confirmarAsistencia).toHaveBeenCalledWith(manager, expect.anything(), [
      { participacionId: 'p-1', empresaId: 'emp-1', asistidas: 2 },
    ]);
  });

  it('stores an unmatched submission and changes nothing else', async () => {
    const { servicio, manager, plan } = montar();
    await servicio.registrar('tok', 'nadie@ninguna.co', undefined, undefined);

    expect(manager.insert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ email: 'nadie@ninguna.co', empresaIds: [] }));
    expect(manager.update).not.toHaveBeenCalled();
    expect(plan.confirmarAsistencia).not.toHaveBeenCalled();
  });

  it('marks every company in the session that shares the address', async () => {
    const compartido = new Map([
      ['seg-1', { id: 'emp-1', email: 'familia@empresa.co', razonSocial: 'Uno' }],
      ['seg-2', { id: 'emp-2', email: 'familia@empresa.co', razonSocial: 'Dos' }],
    ]);
    const { servicio, manager } = montar({ empresas: compartido });
    await servicio.registrar('tok', 'familia@empresa.co', undefined, undefined);

    expect(manager.insert).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ empresaIds: ['emp-1', 'emp-2'] }));
    expect(manager.update.mock.calls[0][1].id.value).toEqual(['p-1', 'p-2']);
  });

  it('refuses before the window opens, after it closes, and on a closed session', async () => {
    await expect(montar({ abierto: 'AUN_NO_ABRE' }).servicio.registrar('tok', 'a@b.co', undefined, undefined)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(montar({ abierto: 'CERRADO' }).servicio.registrar('tok', 'a@b.co', undefined, undefined)).rejects.toBeInstanceOf(
      GoneException,
    );
    await expect(
      montar({ estadoSesion: SesionGrupalEstado.CANCELADA }).servicio.registrar('tok', 'a@b.co', undefined, undefined),
    ).rejects.toBeInstanceOf(GoneException);
  });

  it('treats an unknown or revoked token as not found', async () => {
    const { servicio, enlaces } = montar();
    enlaces.buscar.mockResolvedValue(null);
    await expect(servicio.registrar('tok', 'a@b.co', undefined, undefined)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.consultar('x'.repeat(500))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('never returns company data when describing the link', async () => {
    const datos = await montar().servicio.consultar('tok');
    expect(Object.keys(datos).sort()).toEqual(['abreAt', 'cierraAt', 'estado', 'finAt', 'inicioAt', 'titulo']);
  });
});
