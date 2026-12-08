import { CorreosService, esperaTrasFallo, MAX_INTENTOS } from './correos.service';
import { CorreoEstado } from './entities/correo-saliente.entity';

function montar(lote: Array<Record<string, unknown>>, falla = false) {
  const db = {
    query: jest.fn<Promise<unknown>, [string, unknown[]?]>((sql) =>
      sql.trim().startsWith('UPDATE correos_salientes c') ? Promise.resolve([lote, lote.length]) : Promise.resolve([]),
    ),
  };
  const email = { sendEmail: jest.fn(() => (falla ? Promise.reject(new Error('Resend caído')) : Promise.resolve())) };
  const servicio = new CorreosService(db as never, email as never, {} as never);
  return { servicio, db, email };
}

const fila = (intentos: number) => ({
  id: 'c-1',
  destinatario: 'a@b.co',
  asunto: 'Asunto',
  plantilla: 'sesion-invitacion',
  datos: { empresa: 'X', fecha: 'hoy' },
  intentos,
});

describe('CorreosService', () => {
  it('queues with ON CONFLICT on the reference, and reports a duplicate as false', async () => {
    const manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([{ id: 'c-1' }])
        .mockResolvedValueOnce([]),
    };
    const { servicio } = montar([]);
    const correo = {
      destinatario: 'a@b.co',
      plantilla: 'asistencia-confirmada' as const,
      datos: { empresa: 'X', fecha: 'hoy', asistidas: 1 },
      referencia: 'asistencia:p-1',
    };

    await expect(servicio.encolar(manager as never, correo)).resolves.toBe(true);
    await expect(servicio.encolar(manager as never, correo)).resolves.toBe(false);
    expect(manager.query.mock.calls[0][0]).toContain('ON CONFLICT (referencia) DO NOTHING');
    expect(manager.query.mock.calls[0][1][1]).toBe('Asistencia registrada: sesión del hoy');
  });

  it('marks a sent email ENVIADO', async () => {
    const { servicio, db, email } = montar([fila(1)]);
    await expect(servicio.procesar()).resolves.toBe(1);
    expect(email.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@b.co', templateName: 'sesion-invitacion' }));
    expect(db.query.mock.calls[1][1]).toEqual(['c-1', CorreoEstado.ENVIADO]);
  });

  it('retries a failure later, and gives up after the last attempt', async () => {
    const reintento = montar([fila(1)], true);
    await reintento.servicio.procesar();
    expect((reintento.db.query.mock.calls[1][1] as unknown[]).slice(0, 2)).toEqual(['c-1', CorreoEstado.PENDIENTE]);

    const agotado = montar([fila(MAX_INTENTOS)], true);
    await agotado.servicio.procesar();
    expect((agotado.db.query.mock.calls[1][1] as unknown[]).slice(0, 2)).toEqual(['c-1', CorreoEstado.FALLIDO]);
  });

  it('backs off 1, 5, 15, then 60 minutes', () => {
    expect([1, 2, 3, 4, 5].map(esperaTrasFallo)).toEqual([1, 5, 15, 60, 60]);
  });
});
