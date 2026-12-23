import { escaparHtml as e } from '@common/utils/texto.util';

/**
 * The follow-up plan's emails, in Spanish, with MasRentable2's look.
 *
 * The layout helpers are MasRentable2's (src/common/services/email.plantillas.ts), kept the same
 * so a company receives one programme's emails, not two. Hand-written HTML with inline styles
 * and tables, because Gmail strips <style> and desktop Outlook renders with Word's engine.
 *
 * One difference from MR2: every value is escaped. MR2's templates only ever print values its
 * own staff typed into their own account. These print company names read from MR2 and links
 * staff paste in, and they go to people outside the programme.
 */

const NAVY = '#14275c';
const BLUE = '#1f3f87';
const INK = '#17181a';
const INK_700 = '#35363a';
const MUTED = '#6e7076';
const GROUND = '#f1f4fa';
const SURFACE = '#ffffff';
const SURFACE_SOFT = '#e4eaf6';
const LINE = '#d2dcee';

const FUENTE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

const envoltura = (preheader: string, contenido: string): string => `
<div style="margin:0;padding:0;background:${GROUND};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GROUND};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
          <tr>
            <td style="padding:0 4px 12px;">
              <span style="font-family:${FUENTE};font-size:15px;font-weight:700;color:${NAVY};">Más Rentable</span>
              <span style="font-family:${FUENTE};font-size:13px;color:${MUTED};"> · Plan de seguimiento</span>
            </td>
          </tr>
          <tr>
            <td style="background:${SURFACE};border:1px solid ${LINE};border-radius:10px;padding:28px 26px;">
              ${contenido}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 4px 0;">
              <p style="margin:0;font-family:${FUENTE};font-size:12px;line-height:1.5;color:${MUTED};">
                Ruta de atención a empresas afectadas, operada por Colombiatodo.<br />
                Este mensaje se envió de forma automática; no hace falta responderlo.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>`;

const titulo = (texto: string): string =>
  `<h1 style="margin:0 0 12px;font-family:${FUENTE};font-size:20px;line-height:1.3;font-weight:700;color:${NAVY};">${texto}</h1>`;

const parrafo = (texto: string): string =>
  `<p style="margin:0 0 14px;font-family:${FUENTE};font-size:15px;line-height:1.55;color:${INK_700};">${texto}</p>`;

const aviso = (texto: string): string =>
  `<p style="margin:16px 0 0;font-family:${FUENTE};font-size:13px;line-height:1.5;color:${MUTED};">${texto}</p>`;

const boton = (texto: string, enlace: string): string => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 4px;">
    <tr>
      <td style="background:${BLUE};border-radius:8px;">
        <a href="${e(enlace)}" style="display:inline-block;padding:13px 26px;font-family:${FUENTE};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">${texto}</a>
      </td>
    </tr>
  </table>
  <p style="margin:6px 0 0;font-family:${FUENTE};font-size:12px;line-height:1.5;color:${MUTED};">
    Si el botón no funciona, copie esta dirección en su navegador:<br />
    <span style="color:${INK_700};">${e(enlace)}</span>
  </p>`;

/** What every session email says about where and when. */
export interface DatosSesion {
  /** The company's name, as MR2 has it now. */
  empresa: string;
  /** Already formatted in Bogotá time, e.g. "martes 15 de diciembre de 2026, 9:00 a. m.". */
  fecha: string;
  /** The meeting link for a virtual session. */
  enlaceSesion?: string | null;
  /** The address or room for an in-person one. */
  lugar?: string | null;
}

const ficha = ({ fecha, lugar }: DatosSesion): string => {
  const fila = (etiqueta: string, valor: string) =>
    `<div style="margin-top:10px;color:${MUTED};font-size:12px;letter-spacing:0.04em;">${etiqueta}</div>` +
    `<div style="margin-top:2px;font-weight:600;">${valor}</div>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 16px;background:${SURFACE_SOFT};border-radius:8px;">
    <tr>
      <td style="padding:4px 18px 14px;font-family:${FUENTE};font-size:14px;color:${INK};">
        ${fila('FECHA Y HORA (HORA DE COLOMBIA)', e(fecha))}
        ${lugar ? fila('LUGAR', e(lugar)) : fila('MODALIDAD', 'Virtual')}
      </td>
    </tr>
  </table>`;
};

const unirse = (datos: DatosSesion): string => (datos.enlaceSesion ? boton('Entrar a la sesión', datos.enlaceSesion) : '');

/**
 * Typed functions rather than Handlebars strings, as in MR2: a renamed field does not compile
 * instead of sending an email with a blank in it.
 */
export const PLANTILLAS = {
  'sesion-invitacion': (datos: DatosSesion) =>
    envoltura(
      `Sesión del plan de seguimiento: ${e(datos.fecha)}`,
      titulo('Tiene una sesión del plan de seguimiento') +
        parrafo(
          `<strong>${e(datos.empresa)}</strong> quedó inscrita en una sesión grupal de su plan de seguimiento. ` +
            'El plan son tres sesiones; esta es una de ellas.',
        ) +
        ficha(datos) +
        unirse(datos) +
        aviso('Al comienzo de la sesión le compartiremos un enlace para registrar su asistencia con este mismo correo.'),
    ),

  'sesion-reprogramada': (datos: DatosSesion & { fechaAnterior: string }) =>
    envoltura(
      `Su sesión cambió al ${e(datos.fecha)}`,
      titulo('Su sesión cambió de fecha') +
        parrafo(`Pasamos a <strong>${e(datos.empresa)}</strong> de la sesión del ${e(datos.fechaAnterior)} a esta otra:`) +
        ficha(datos) +
        unirse(datos) +
        aviso('La fecha anterior ya no aplica para su empresa.'),
    ),

  'sesion-actualizada': (datos: DatosSesion) =>
    envoltura(
      `Cambió un dato de su sesión del ${e(datos.fecha)}`,
      titulo('Actualizamos su sesión') +
        parrafo(`Cambió la fecha, la hora o el enlace de la sesión de <strong>${e(datos.empresa)}</strong>. Así queda:`) +
        ficha(datos) +
        unirse(datos) +
        aviso('Lo que le hayamos enviado antes sobre esta sesión ya no aplica.'),
    ),

  'sesion-cancelada': (datos: { empresa: string; fecha: string; motivo: string }) =>
    envoltura(
      `Se canceló la sesión del ${e(datos.fecha)}`,
      titulo('Se canceló una sesión') +
        parrafo(`La sesión del ${e(datos.fecha)}, en la que estaba inscrita <strong>${e(datos.empresa)}</strong>, se canceló.`) +
        parrafo(`Motivo: ${e(datos.motivo)}`) +
        parrafo('No pierde la sesión: le asignaremos otra fecha y le escribiremos con los detalles.'),
    ),

  /** To the consultant who runs the session, not to a company: `empresa` names every one assigned. */
  'sesion-empresas-asignadas': (datos: DatosSesion & { sesion: string }) =>
    envoltura(
      `Empresas asignadas en su sesión del ${e(datos.fecha)}`,
      titulo('Le asignaron empresas en una sesión') +
        parrafo(
          `Usted dirige la sesión <strong>${e(datos.sesion)}</strong>. Empresas inscritas ahora: <strong>${e(datos.empresa)}</strong>.`,
        ) +
        ficha(datos) +
        unirse(datos),
    ),

  'asistencia-confirmada': (datos: { empresa: string; fecha: string; asistidas: number }) =>
    envoltura(
      `Registramos su asistencia del ${e(datos.fecha)}`,
      titulo('Asistencia registrada') +
        parrafo(`Registramos la asistencia de <strong>${e(datos.empresa)}</strong> a la sesión del ${e(datos.fecha)}.`) +
        parrafo(
          datos.asistidas >= 3
            ? 'Con esta completó las tres sesiones de su plan de seguimiento. ¡Gracias por acompañarnos!'
            : `Lleva ${datos.asistidas} de 3 sesiones de su plan de seguimiento.`,
        ),
    ),
} as const;

export type NombrePlantilla = keyof typeof PLANTILLAS;

/** The subject line for each template, kept beside it so a new template cannot miss one. */
export const ASUNTOS: { [N in NombrePlantilla]: (datos: Parameters<(typeof PLANTILLAS)[N]>[0]) => string } = {
  'sesion-invitacion': (d) => `Su sesión del plan de seguimiento: ${d.fecha}`,
  'sesion-reprogramada': (d) => `Su sesión cambió al ${d.fecha}`,
  'sesion-actualizada': (d) => `Cambios en su sesión del ${d.fecha}`,
  'sesion-cancelada': (d) => `Se canceló la sesión del ${d.fecha}`,
  'sesion-empresas-asignadas': (d) => `Empresas asignadas en su sesión del ${d.fecha}`,
  'asistencia-confirmada': (d) => `Asistencia registrada: sesión del ${d.fecha}`,
};
