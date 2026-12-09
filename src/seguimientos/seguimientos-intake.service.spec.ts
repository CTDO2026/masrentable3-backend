import { ConfigService } from '@nestjs/config';
// A stub in Jest (test/stubs/nestjs-schedule.ts): the real package is ESM only.
import { SchedulerRegistry } from '@nestjs/schedule';
import { Repository } from 'typeorm';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { Mr2Sesion } from 'src/mr2/entities/mr2.entities';
import { SesionEstado } from 'src/mr2/enums/mr2.enums';
import { Seguimiento } from './entities/seguimiento.entity';
import { IntakeCursor } from './entities/intake-cursor.entity';
import { SOLAPE_MS, SeguimientosIntakeService, aSeguimientos, nombreDelCursor } from './seguimientos-intake.service';

const PLAN = '11111111-1111-4111-8111-111111111111';

function sesion(id: string, firmadoAt: string | null): Mr2Sesion {
  return {
    id,
    empresaId: `emp-${id}`,
    entidadId: 'ent',
    profesionalId: 'pro',
    estado: SesionEstado.FIRMADA,
    direccionamientos: [PLAN],
    firmadoAt: firmadoAt ? new Date(firmadoAt) : null,
    actaResumen: null,
    actaRecomendacion: null,
    montoApoyoRequerido: '0',
  };
}

describe('aSeguimientos', () => {
  it('copia los ids de MR2 y usa la firma como inicio', () => {
    expect(aSeguimientos([sesion('s1', '2026-12-01T10:00:00Z')])).toEqual([
      { sesionId: 's1', empresaId: 'emp-s1', entidadId: 'ent', profesionalId: 'pro', iniciadoAt: new Date('2026-12-01T10:00:00Z') },
    ]);
  });

  it('ignora una sesión sin fecha de firma', () => {
    expect(aSeguimientos([sesion('s1', null)])).toEqual([]);
  });
});

describe('SeguimientosIntakeService.ejecutar', () => {
  function montar(cursor: Date | null, paginas: Mr2Sesion[][], insertadas: number, direccionamiento: string | null = PLAN) {
    const mr2 = { firmadasConPlanDesde: jest.fn(), direccionamientoDelPlan: direccionamiento } as unknown as Mr2LecturaService & {
      firmadasConPlanDesde: jest.Mock;
    };
    paginas.forEach((pagina) => mr2.firmadasConPlanDesde.mockResolvedValueOnce(pagina));
    mr2.firmadasConPlanDesde.mockResolvedValue([]);

    const qb = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      returning: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: Array.from({ length: insertadas }, (_, i) => ({ id: i })) }),
    };
    const seguimientos = { createQueryBuilder: jest.fn().mockReturnValue(qb) } as unknown as Repository<Seguimiento>;
    const cursores = {
      findOne: jest.fn().mockResolvedValue(cursor ? { nombre: nombreDelCursor(PLAN), valor: cursor } : null),
      query: jest.fn().mockResolvedValue(undefined),
    } as unknown as Repository<IntakeCursor> & { query: jest.Mock };

    const servicio = new SeguimientosIntakeService(
      mr2,
      seguimientos,
      cursores,
      {} as SchedulerRegistry,
      { get: jest.fn() } as unknown as ConfigService,
    );
    return { servicio, mr2, qb, cursores };
  }

  it('la primera vez lee desde el principio', async () => {
    const { servicio, mr2 } = montar(null, [], 0);
    await servicio.ejecutar();
    expect(mr2.firmadasConPlanDesde).toHaveBeenCalledWith(new Date(0), 500);
  });

  it('relee una ventana detrás del cursor, para las firmas que confirmaron tarde', async () => {
    const cursor = new Date('2026-12-08T12:00:00Z');
    const { servicio, mr2 } = montar(cursor, [], 0);
    await servicio.ejecutar();
    expect(mr2.firmadasConPlanDesde).toHaveBeenCalledWith(new Date(cursor.getTime() - SOLAPE_MS), 500);
  });

  it('inserta ignorando duplicados y cuenta solo las filas nuevas', async () => {
    const { servicio, qb } = montar(null, [[sesion('s1', '2026-12-01T10:00:00Z'), sesion('s2', '2026-12-01T11:00:00Z')]], 1);
    await expect(servicio.ejecutar()).resolves.toBe(1);
    expect(qb.orIgnore).toHaveBeenCalled();
  });

  it('avanza el cursor solo hacia delante (GREATEST) hasta la última firma vista', async () => {
    const { servicio, cursores } = montar(null, [[sesion('s1', '2026-12-01T10:00:00Z'), sesion('s2', '2026-12-01T11:00:00Z')]], 2);
    await servicio.ejecutar();
    const [sql, params] = cursores.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('GREATEST');
    expect(params).toEqual([`direccionamiento:${PLAN}`, new Date('2026-12-01T11:00:00Z')]);
  });

  it('sin direccionamiento configurado no lee MR2', async () => {
    const { servicio, mr2 } = montar(null, [], 0, null);
    await expect(servicio.ejecutar()).resolves.toBe(0);
    expect(mr2.firmadasConPlanDesde).not.toHaveBeenCalled();
  });

  it('sin nada nuevo no toca el cursor', async () => {
    const { servicio, cursores } = montar(new Date(), [], 0);
    await expect(servicio.ejecutar()).resolves.toBe(0);
    expect(cursores.query).not.toHaveBeenCalled();
  });
});
