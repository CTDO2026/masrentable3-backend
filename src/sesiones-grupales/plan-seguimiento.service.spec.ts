import { UserRole } from 'src/mr2/enums/mr2.enums';
import { ModalidadSesion } from './entities/sesion-grupal.entity';
import { PlanSeguimientoService } from './plan-seguimiento.service';

const AVISOS = [
  { participacionId: 'p-1', empresaId: 'e-1' },
  { participacionId: 'p-2', empresaId: 'e-2' },
];

function montar(cuenta: Record<string, unknown> = {}) {
  const usuario = { email: 'Consultor@x.co', isActive: true, role: UserRole.PROFESIONAL_ENTIDAD, ...cuenta };
  const mr2 = {
    usuario: jest.fn().mockResolvedValue(usuario),
    empresasPorId: jest.fn().mockResolvedValue(
      new Map([
        ['e-1', { razonSocial: 'Uno SAS' }],
        ['e-2', { nombreComercial: 'Dos' }],
      ]),
    ),
  };
  const correos = { encolar: jest.fn().mockResolvedValue(true) };
  const punto = {};
  const manager = { transaction: jest.fn((fn: (m: unknown) => unknown) => fn(punto)) };
  const sesion = {
    id: 'ses-1',
    titulo: 'Sesión 1',
    responsableId: 'u-1',
    inicioAt: new Date(Date.now() + 86_400_000),
    finAt: new Date(Date.now() + 90_000_000),
    modalidad: ModalidadSesion.VIRTUAL,
    enlaceVirtual: 'https://zoom.us/j/1',
  };
  const servicio = new PlanSeguimientoService(mr2 as never, correos as never);
  const avisar = () => servicio.avisarResponsable(manager as never, sesion as never, AVISOS);
  return { avisar, correos, mr2, punto, sesion };
}

describe('PlanSeguimientoService.avisarResponsable', () => {
  it('sends the consultant one email with every company, queued in a savepoint', async () => {
    const { avisar, correos, punto } = montar();
    await avisar();
    expect(correos.encolar).toHaveBeenCalledTimes(1);
    expect(correos.encolar).toHaveBeenCalledWith(punto, {
      destinatario: 'consultor@x.co',
      plantilla: 'sesion-empresas-asignadas',
      datos: expect.objectContaining({ sesion: 'Sesión 1', empresa: 'Uno SAS, Dos', enlaceSesion: 'https://zoom.us/j/1' }),
    });
  });

  it.each([
    ['another role', { role: UserRole.ADMIN_CTDO }],
    ['a deactivated account', { isActive: false }],
    ['an account with no usable email', { email: 'nada' }],
  ])('does not write to %s', async (_caso, cuenta) => {
    const { avisar, correos } = montar(cuenta);
    await avisar();
    expect(correos.encolar).not.toHaveBeenCalled();
  });

  it('does not announce a session that is over', async () => {
    const { avisar, correos, sesion } = montar();
    sesion.finAt = new Date(Date.now() - 1000);
    await avisar();
    expect(correos.encolar).not.toHaveBeenCalled();
  });

  it('never lets an email failure undo the assignment', async () => {
    const cola = montar();
    cola.correos.encolar.mockRejectedValue(new Error('cola caída'));
    await expect(cola.avisar()).resolves.toBeUndefined();

    const lectura = montar();
    lectura.mr2.usuario.mockRejectedValue(new Error('MR2 caído'));
    await expect(lectura.avisar()).resolves.toBeUndefined();
  });
});
