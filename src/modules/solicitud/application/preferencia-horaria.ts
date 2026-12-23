import { formatearFechaLargaEnZona } from '../../../shared/domain/timezone';

/**
 * `('2026-09-18', '10:00')` → `'viernes, 18 de septiembre a las 10:00'`.
 *
 * Es el texto EXACTO que arma el frontend (`toSolicitudRequest.ts`): la
 * bandeja lo lee con una expresión regular para precargar la hora al aceptar.
 * `fecha` es un día de calendario: se formatea en UTC para que no se corra.
 */
export function aPreferenciaHoraria(fecha: string, hora: string): string {
  const dia = formatearFechaLargaEnZona(new Date(`${fecha}T12:00:00Z`), 'UTC', {
    conHora: false,
  });
  // El formateador común no pone la coma tras el día de la semana.
  return `${dia.replace(' ', ', ')} a las ${hora}`;
}
