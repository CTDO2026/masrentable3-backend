/** The programme runs in Colombia; every date a person reads is in Bogotá time. */
export const ZONA = 'America/Bogota';

const FORMATO = new Intl.DateTimeFormat('es-CO', {
  timeZone: ZONA,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "martes, 15 de diciembre de 2026, 9:00 a. m.", for emails. */
export function formatearFecha(fecha: Date): string {
  return FORMATO.format(fecha);
}
