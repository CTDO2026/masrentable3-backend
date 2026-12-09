import { columnasFaltantes } from './mr2-schema.check';

describe('columnasFaltantes', () => {
  const esperadas = new Map([
    ['sesiones', ['id', 'direccionamientos', 'firmado_at']],
    ['users', ['id', 'name']],
  ]);

  it('no reporta nada cuando están todas', () => {
    const presentes = [
      { table_name: 'sesiones', column_name: 'id' },
      { table_name: 'sesiones', column_name: 'direccionamientos' },
      { table_name: 'sesiones', column_name: 'firmado_at' },
      { table_name: 'users', column_name: 'id' },
      { table_name: 'users', column_name: 'name' },
      { table_name: 'users', column_name: 'otra' },
    ];
    expect(columnasFaltantes(esperadas, presentes)).toEqual([]);
  });

  it('nombra la columna renombrada o sin permiso, con su tabla', () => {
    const presentes = [
      { table_name: 'sesiones', column_name: 'id' },
      { table_name: 'sesiones', column_name: 'firmado_at' },
      { table_name: 'users', column_name: 'id' },
      { table_name: 'users', column_name: 'name' },
    ];
    expect(columnasFaltantes(esperadas, presentes)).toEqual(['sesiones.direccionamientos']);
  });

  it('una columna con el mismo nombre en otra tabla no cuenta', () => {
    const presentes = [{ table_name: 'users', column_name: 'firmado_at' }];
    expect(columnasFaltantes(new Map([['sesiones', ['firmado_at']]]), presentes)).toEqual(['sesiones.firmado_at']);
  });
});
