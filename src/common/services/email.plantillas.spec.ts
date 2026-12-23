import { ASUNTOS, PLANTILLAS } from './email.plantillas';
import { normalizarEmail } from '@common/utils/texto.util';

describe('email templates', () => {
  it('escapes company names and links, which come from MR2 and from staff', () => {
    const html = PLANTILLAS['sesion-invitacion']({
      empresa: '<script>alert(1)</script> & Cía',
      fecha: 'lunes',
      enlaceSesion: 'https://zoom.us/j/1?a=1&b="x"',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Cía');
    expect(html).toContain('href="https://zoom.us/j/1?a=1&amp;b=&quot;x&quot;"');
  });

  it('names the companies to the consultant, escaped', () => {
    const html = PLANTILLAS['sesion-empresas-asignadas']({ sesion: 'S', fecha: 'hoy', empresa: 'A & B, C' });
    expect(html).toContain('A &amp; B, C');
  });

  it('says when the third attended session completes the plan', () => {
    expect(PLANTILLAS['asistencia-confirmada']({ empresa: 'X', fecha: 'hoy', asistidas: 3 })).toContain('completó las tres sesiones');
    expect(PLANTILLAS['asistencia-confirmada']({ empresa: 'X', fecha: 'hoy', asistidas: 1 })).toContain('Lleva 1 de 3');
  });

  it('has a subject for every template', () => {
    expect(Object.keys(ASUNTOS).sort()).toEqual(Object.keys(PLANTILLAS).sort());
  });
});

describe('normalizarEmail', () => {
  it.each([
    ['  Ventas@Empresa.CO ', 'ventas@empresa.co'],
    ['uno@a.co; dos@b.co', 'uno@a.co'],
    ['no es correo', null],
    [null, null],
  ])('%s → %s', (entrada, esperado) => {
    expect(normalizarEmail(entrada)).toBe(esperado);
  });
});
