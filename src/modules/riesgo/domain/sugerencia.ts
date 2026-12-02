import { MotivoRiesgo, NivelRiesgo } from './regla-riesgo';

/**
 * Lo que se le sugiere al PROFESIONAL sobre la cita (plan US-07.02 R6,
 * ADR-14 E7). Son códigos: el frontend pone el texto, que habla de la cita,
 * nunca de la persona. Solo se muestra: ninguna acción automática.
 *
 * - `llamar_o_sobrecupo`: "Considera llamar o hacer sobrecupo".
 * - `contactar_por_otro_medio`: "El correo no llegó: confirma por teléfono".
 * - `pedir_confirmacion`: "Pide confirmación".
 */
export const SUGERENCIAS_RIESGO = [
  'llamar_o_sobrecupo',
  'contactar_por_otro_medio',
  'pedir_confirmacion',
] as const;

export type SugerenciaRiesgo = (typeof SUGERENCIAS_RIESGO)[number];

/**
 * `alto` → `llamar_o_sobrecupo`; `medio` con `recordatorio_no_entregado` →
 * `contactar_por_otro_medio` (no se insiste por el canal que falló, ADR-14
 * §5.b punto 2); `medio` → `pedir_confirmacion`; `bajo` → `null`.
 */
export function sugerir(
  nivel: NivelRiesgo,
  motivos: readonly MotivoRiesgo[],
): SugerenciaRiesgo | null {
  switch (nivel) {
    case 'alto':
      return 'llamar_o_sobrecupo';
    case 'medio':
      return motivos.includes('recordatorio_no_entregado')
        ? 'contactar_por_otro_medio'
        : 'pedir_confirmacion';
    case 'bajo':
      return null;
  }
}
