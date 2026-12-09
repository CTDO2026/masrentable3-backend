import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { Mr2Sesion } from './entities/mr2.entities';
import { SesionEstado } from './enums/mr2.enums';
import { Mr2LecturaService } from './mr2-lectura.service';

const PLAN = '11111111-1111-4111-8111-111111111111';
const OTRO = '22222222-2222-4222-8222-222222222222';

function servicio(direccionamiento: string | null, sesiones?: { find: jest.Mock }) {
  const repo = (sesiones ?? {}) as unknown as Repository<any>;
  const config = { get: jest.fn().mockReturnValue(direccionamiento) } as unknown as ConfigService;
  return new Mr2LecturaService(repo, repo, repo, repo, repo, repo, config);
}

function acta(estado: SesionEstado, direccionamientos: string[]): Mr2Sesion {
  return { estado, direccionamientos } as Mr2Sesion;
}

describe('Mr2LecturaService.tienePlan', () => {
  it('sí: acta firmada que incluye el direccionamiento del plan, entre otros', () => {
    expect(servicio(PLAN).tienePlan(acta(SesionEstado.FIRMADA, [OTRO, PLAN]))).toBe(true);
  });

  it('no: firmada con otros direccionamientos', () => {
    expect(servicio(PLAN).tienePlan(acta(SesionEstado.FIRMADA, [OTRO]))).toBe(false);
  });

  it('no: el acta ya no está firmada (anulada)', () => {
    expect(servicio(PLAN).tienePlan(acta(SesionEstado.ANULADA, [PLAN]))).toBe(false);
  });

  it('no: sin direccionamiento configurado, o sin acta', () => {
    expect(servicio(null).tienePlan(acta(SesionEstado.FIRMADA, [PLAN]))).toBe(false);
    expect(servicio(PLAN).tienePlan(undefined)).toBe(false);
  });
});

describe('Mr2LecturaService.firmadasConPlanDesde', () => {
  it('sin direccionamiento configurado no consulta MR2', async () => {
    const find = jest.fn();
    await expect(servicio(null, { find }).firmadasConPlanDesde(new Date(0), 10)).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it('filtra por contención jsonb del direccionamiento configurado', async () => {
    const find = jest.fn().mockResolvedValue([]);
    await servicio(PLAN, { find }).firmadasConPlanDesde(new Date(0), 10);
    const where = (
      find.mock.calls[0] as [{ where: { direccionamientos: { getSql: (c: string) => string; objectLiteralParameters: object } } }]
    )[0].where;
    expect(where.direccionamientos.getSql('s.direccionamientos')).toBe('s.direccionamientos @> :plan::jsonb');
    expect(where.direccionamientos.objectLiteralParameters).toEqual({ plan: JSON.stringify([PLAN]) });
  });
});
