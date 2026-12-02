import type { PrimerCierre } from './primer-cierre';

/**
 * Corrección de un cierre (US-08, DT-48; ADR-14 E9). Reglas puras: sin reloj
 * propio (el `ahora` lo da quien llama) y sin dependencias de valor, para que
 * la entidad `Cita` las use sin ciclos de import.
 */

/**
 * Plazo para corregir un cierre: 7 × 24 h desde el PRIMER cierre (E9.1). Una
 * corrección posterior no lo alarga: siempre se mide desde el primero.
 */
export const PLAZO_CORRECCION_CIERRE_MS = 7 * 24 * 3_600_000;

/**
 * Lo que el profesional elige al corregir: *Asistió* o *No asistió*. El
 * estado real de "No asistió" lo decide el dominio (`no_asistio` o
 * `ghosting`, según el `estadoAnterior` del primer cierre).
 */
export const DESENLACES = ['asistio', 'no_asistio'] as const;
export type Desenlace = (typeof DESENLACES)[number];

/**
 * Instante desde el que el cierre YA NO se puede corregir:
 * `primerCierre.ocurridoEn + 7 días`. Se corrige mientras
 * `ahora < corregibleHasta`; a los 7 días exactos ya no.
 */
export function corregibleHasta(cierre: PrimerCierre): Date {
  return new Date(cierre.ocurridoEn.getTime() + PLAZO_CORRECCION_CIERRE_MS);
}

/**
 * ¿Sigue abierto el plazo en `ahora`? Una fecha inválida (`NaN`) responde
 * `false`: ante la duda, no se corrige.
 */
export function dentroDelPlazoDeCorreccion(
  cierre: PrimerCierre,
  ahora: Date,
): boolean {
  return ahora.getTime() < corregibleHasta(cierre).getTime();
}
