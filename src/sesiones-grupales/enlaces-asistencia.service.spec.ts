import { EnlacesAsistenciaService, estadoEnlace, ventanaDelEnlace } from './enlaces-asistencia.service';

const MIN = 60_000;

describe('ventanaDelEnlace', () => {
  const inicioAt = new Date('2026-12-15T14:00:00Z');
  const finAt = new Date('2026-12-15T16:00:00Z');

  it('opens a quarter of the grace before the start and closes the grace after the end', () => {
    const { abreAt, cierraAt } = ventanaDelEnlace({ inicioAt, finAt }, 60, new Date('2026-12-14T00:00:00Z'));
    expect(abreAt).toEqual(new Date(inicioAt.getTime() - 15 * MIN));
    expect(cierraAt).toEqual(new Date(finAt.getTime() + 60 * MIN));
  });

  it('issued late, for a session already over, still gives a full grace from now', () => {
    const ahora = new Date('2026-12-16T10:00:00Z');
    const { abreAt, cierraAt } = ventanaDelEnlace({ inicioAt, finAt }, 60, ahora);
    expect(abreAt <= ahora).toBe(true);
    expect(cierraAt).toEqual(new Date(ahora.getTime() + 60 * MIN));
  });
});

describe('estadoEnlace', () => {
  const enlace = { abreAt: new Date('2026-12-15T13:45:00Z'), cierraAt: new Date('2026-12-15T17:00:00Z') };
  it.each([
    ['2026-12-15T13:00:00Z', 'AUN_NO_ABRE'],
    ['2026-12-15T14:30:00Z', 'ABIERTO'],
    ['2026-12-15T17:01:00Z', 'CERRADO'],
  ])('at %s is %s', (ahora, esperado) => {
    expect(estadoEnlace(enlace, new Date(ahora))).toBe(esperado);
  });
});

describe('EnlacesAsistenciaService tokens', () => {
  const config = (secreto: string) => ({
    get: (clave: string) =>
      ({ asistencia_enlace_secreto: secreto, frontend_url: 'https://mr3.example/', asistencia_gracia_minutos: 60 })[clave],
  });
  const servicio = new EnlacesAsistenciaService({} as never, {} as never, config('s'.repeat(32)) as never);

  it('derives the same token for the same link, so staff can show it again', () => {
    expect(servicio.token('enlace-1')).toBe(servicio.token('enlace-1'));
    expect(servicio.url('enlace-1')).toBe(`https://mr3.example/asistencia/${servicio.token('enlace-1')}`);
  });

  it('gives every link, and every secret, a different token', () => {
    const otro = new EnlacesAsistenciaService({} as never, {} as never, config('t'.repeat(32)) as never);
    expect(servicio.token('enlace-1')).not.toBe(servicio.token('enlace-2'));
    expect(servicio.token('enlace-1')).not.toBe(otro.token('enlace-1'));
  });

  it('stores a hash that is not the token', () => {
    const token = servicio.token('enlace-1');
    expect(EnlacesAsistenciaService.hash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(EnlacesAsistenciaService.hash(token)).not.toContain(token);
  });
});
