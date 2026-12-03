/**
 * Vocabulario del riesgo de la cita (US-07.02, ADR-14 E4 y E7). TS puro.
 *
 * Lo comparten el motor (`evaluar-riesgo.ts`), la foto
 * (`EvaluacionesRiesgoRepository`, columnas `nivel` y `motivos`) y la API.
 * La interfaz `ReglaRiesgo` es la Estrategia: cada señal, una clase en
 * `reglas/`, con la misma forma.
 */

import type { ParametrosRiesgo } from './parametros-riesgo';
import type { SenalesCita } from './senales-cita';

/** Los tres niveles, de menor a mayor. Es el CHECK de `evaluaciones_riesgo.nivel`. */
export const NIVELES_RIESGO = ['bajo', 'medio', 'alto'] as const;

export type NivelRiesgo = (typeof NIVELES_RIESGO)[number];

/**
 * Los códigos de motivo, **en el orden de las reglas** (el motor los lista
 * así). Se guardan tal cual en `evaluaciones_riesgo.motivos`; el frontend pone
 * el texto. Vocabulario de la cita, nunca de la persona.
 */
export const MOTIVOS_RIESGO = [
  'reserva_lejana',
  'reagendada_por_paciente',
  'recordatorio_no_entregado',
  'enlace_sin_abrir',
  'sin_confirmar',
  'confirmada',
] as const;

export type MotivoRiesgo = (typeof MOTIVOS_RIESGO)[number];

/** Lo que aporta una regla que se cumple. */
export interface AporteRegla {
  motivo: MotivoRiesgo;
  puntos: number;
}

/**
 * Una señal del riesgo de la cita (patrón Estrategia / Especificación,
 * ADR-14 E6): todas las reglas tienen la misma forma y el motor solo suma sus
 * aportes. Una regla es pura (sin reloj propio, sin E/S) y no conoce a las
 * demás. US-07.04 agregará la suya (`CalificacionPaciente`) sin tocar el motor.
 */
export interface ReglaRiesgo {
  /** El motivo que aporta cuando se cumple (uno por regla). */
  readonly motivo: MotivoRiesgo;
  /** `null` si la señal no se cumple para esta cita en este `ahora`. */
  aporte(
    senales: SenalesCita,
    ahora: Date,
    parametros: ParametrosRiesgo,
  ): AporteRegla | null;
}

/** Resultado de evaluar una cita vigente y futura. */
export interface EvaluacionRiesgo {
  nivel: NivelRiesgo;
  puntos: number;
  motivos: MotivoRiesgo[];
}

export function esNivelRiesgo(valor: unknown): valor is NivelRiesgo {
  return (
    typeof valor === 'string' &&
    (NIVELES_RIESGO as readonly string[]).includes(valor)
  );
}

export function esMotivoRiesgo(valor: unknown): valor is MotivoRiesgo {
  return (
    typeof valor === 'string' &&
    (MOTIVOS_RIESGO as readonly string[]).includes(valor)
  );
}
