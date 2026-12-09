import { DataSource } from 'typeorm';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Mr2ApiClient, Mr2ApiError } from './mr2-api.client';
import { ParticipacionParaSnapshot, SincronizacionMr2Service, armarSnapshots } from './sincronizacion-mr2.service';

const VERSION = new Date('2026-12-08T12:00:00.000Z');

function cupo(cambios: Partial<ParticipacionParaSnapshot>): ParticipacionParaSnapshot {
  return {
    id: 'p',
    seguimiento_id: 's1',
    sesion_grupal_id: 'g',
    titulo: 'Sesión de seguimiento',
    inicio_at: new Date('2026-12-01T15:00:00Z'),
    fin_at: new Date('2026-12-01T17:00:00Z'),
    modalidad: 'VIRTUAL',
    estado: 'ASIGNADA',
    asistencia_origen: null,
    asistencia_at: null,
    ...cambios,
  };
}

const seguimiento = (estado: 'ACTIVO' | 'FINALIZADO' | 'CANCELADO' = 'ACTIVO') => ({
  id: 's1',
  sesion_id: 'acta-1',
  estado,
  iniciado_at: new Date('2026-11-30T10:00:00Z'),
});

describe('armarSnapshots', () => {
  it('cuenta los cupos por estado y fecha la finalización en la tercera asistencia', () => {
    const [snapshot] = armarSnapshots(
      [seguimiento('FINALIZADO')],
      [
        cupo({ id: 'a', estado: 'ASISTIO', asistencia_origen: 'MANUAL', asistencia_at: new Date('2026-12-15T15:00:00Z') }),
        cupo({ id: 'b', estado: 'ASISTIO', asistencia_origen: 'ENLACE', asistencia_at: new Date('2026-12-01T15:30:00Z') }),
        cupo({ id: 'c', estado: 'NO_ASISTIO' }),
        cupo({ id: 'd', estado: 'REPROGRAMADA' }),
        cupo({ id: 'e', estado: 'ASISTIO', asistencia_origen: 'CSV', asistencia_at: new Date('2026-12-08T15:10:00Z') }),
        cupo({ id: 'x', seguimiento_id: 'otro', estado: 'ASISTIO', asistencia_at: new Date() }),
      ],
      VERSION,
    );
    expect(snapshot).toMatchObject({
      id: 's1',
      sesionId: 'acta-1',
      estado: 'FINALIZADO',
      iniciadoAt: '2026-11-30T10:00:00.000Z',
      finalizadoAt: '2026-12-15T15:00:00.000Z',
      version: '2026-12-08T12:00:00.000Z',
      asistidas: 3,
      asignadas: 0,
      noAsistidas: 1,
      reprogramadas: 1,
    });
    expect(snapshot.participaciones.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(snapshot.participaciones[0]).toEqual({
      id: 'a',
      sesionGrupalId: 'g',
      titulo: 'Sesión de seguimiento',
      inicioAt: '2026-12-01T15:00:00.000Z',
      finAt: '2026-12-01T17:00:00.000Z',
      modalidad: 'VIRTUAL',
      estado: 'ASISTIO',
      asistenciaOrigen: 'MANUAL',
      asistenciaAt: '2026-12-15T15:00:00.000Z',
    });
  });

  it('sin finalizar no hay fecha de finalización, aunque tenga asistencias', () => {
    const [snapshot] = armarSnapshots(
      [seguimiento('ACTIVO')],
      [cupo({ estado: 'ASISTIO', asistencia_origen: 'ENLACE', asistencia_at: new Date() })],
      VERSION,
    );
    expect(snapshot.finalizadoAt).toBeNull();
    expect(snapshot.asistidas).toBe(1);
  });

  it('un seguimiento sin cupos sale con todo en cero', () => {
    const [snapshot] = armarSnapshots([seguimiento()], [], VERSION);
    expect(snapshot).toMatchObject({ asistidas: 0, asignadas: 0, noAsistidas: 0, reprogramadas: 0, participaciones: [] });
  });
});

describe('SincronizacionMr2Service.procesar', () => {
  /** A database that answers by the start of the SQL, and records every call. */
  function montar(reservadas: Array<{ seguimiento_id: string; solicitado_at: string; intentos: number }>) {
    const llamadas: Array<{ sql: string; params?: unknown[] }> = [];
    const db = {
      query: jest.fn(async (sql: string, params?: unknown[]) => {
        llamadas.push({ sql, params });
        if (sql.includes('UPDATE sincronizaciones_mr2 s')) return [reservadas, reservadas.length];
        if (sql.includes('clock_timestamp() AS ahora')) return [{ ahora: VERSION }];
        if (sql.includes('FROM seguimientos WHERE')) {
          return reservadas.map((r) => ({ ...seguimiento(), id: r.seguimiento_id }));
        }
        if (sql.includes('FROM participaciones p')) return [];
        return [];
      }),
    } as unknown as DataSource;
    const mr2 = { sincronizarSeguimientos: jest.fn() } as unknown as jest.Mocked<Mr2ApiClient>;
    const servicio = new SincronizacionMr2Service(db, mr2, {} as SchedulerRegistry);
    const borrados = () => llamadas.filter((l) => l.sql.startsWith('DELETE'));
    const fallos = () => llamadas.filter((l) => l.sql.includes('SET error'));
    return { servicio, mr2, llamadas, borrados, fallos };
  }

  const MARCA = '2026-12-08 11:59:59.123456+00';

  it('borra lo que MR2 tomó o ya tenía, solo si no cambió mientras se enviaba', async () => {
    const { servicio, mr2, borrados, fallos } = montar([
      { seguimiento_id: 'a', solicitado_at: MARCA, intentos: 1 },
      { seguimiento_id: 'b', solicitado_at: MARCA, intentos: 1 },
    ]);
    mr2.sincronizarSeguimientos.mockResolvedValue([
      { id: 'a', resultado: 'APLICADO' },
      { id: 'b', resultado: 'DESCARTADO_VIEJO' },
    ]);

    await expect(servicio.procesar()).resolves.toBe(2);

    expect(mr2.sincronizarSeguimientos.mock.calls[0][0].map((s) => s.id)).toEqual(['a', 'b']);
    expect(borrados().map((l) => l.params)).toEqual([
      ['a', MARCA],
      ['b', MARCA],
    ]);
    // The marker is compared exactly, microseconds included: text, not a Date.
    expect(borrados()[0].sql).toContain('solicitado_at = $2::timestamptz');
    expect(fallos()).toHaveLength(0);
  });

  it('un acta que MR2 no conoce se reintenta con espera, no se descarta', async () => {
    const { servicio, mr2, borrados, fallos } = montar([{ seguimiento_id: 'a', solicitado_at: MARCA, intentos: 2 }]);
    mr2.sincronizarSeguimientos.mockResolvedValue([{ id: 'a', resultado: 'SESION_DESCONOCIDA' }]);

    await expect(servicio.procesar()).resolves.toBe(0);

    expect(borrados()).toHaveLength(0);
    expect(fallos()).toHaveLength(1);
    expect(fallos()[0].params).toEqual(['a', MARCA, expect.stringContaining('SESION_DESCONOCIDA'), 5]);
  });

  it('con MR2 caído, todo el lote espera y nada se borra; nunca se rinde', async () => {
    const { servicio, mr2, borrados, fallos } = montar([
      { seguimiento_id: 'a', solicitado_at: MARCA, intentos: 1 },
      { seguimiento_id: 'b', solicitado_at: MARCA, intentos: 40 },
    ]);
    mr2.sincronizarSeguimientos.mockRejectedValue(new Mr2ApiError(0, 'MR2_INALCANZABLE', 'MasRentable2 no respondió'));

    await expect(servicio.procesar()).resolves.toBe(0);

    expect(borrados()).toHaveLength(0);
    // 1 minute after the first failure; the 40th still waits an hour and stays in the queue.
    expect(fallos().map((l) => l.params?.[3])).toEqual([1, 60]);
  });

  it('sin nada pendiente no llama a MR2', async () => {
    const { servicio, mr2 } = montar([]);
    await expect(servicio.procesar()).resolves.toBe(0);
    expect(mr2.sincronizarSeguimientos).not.toHaveBeenCalled();
  });
});
