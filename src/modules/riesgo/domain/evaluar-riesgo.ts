import { ESTADOS_VIGENTES } from '../../cita/domain/cita.entity';
import { PARAMETROS_RIESGO, ParametrosRiesgo } from './parametros-riesgo';
import {
  AporteRegla,
  EvaluacionRiesgo,
  NivelRiesgo,
  ReglaRiesgo,
} from './regla-riesgo';
import { Confirmada } from './reglas/confirmada';
import { EnlaceSinAbrir } from './reglas/enlace-sin-abrir';
import { ReagendadaPorPaciente } from './reglas/reagendada-por-paciente';
import { RecordatorioNoEntregado } from './reglas/recordatorio-no-entregado';
import { ReservaLejana } from './reglas/reserva-lejana';
import { SinConfirmar } from './reglas/sin-confirmar';
import { SenalesCita } from './senales-cita';

/**
 * Las reglas de hoy, en el orden de `MOTIVOS_RIESGO` (el de los motivos de la
 * respuesta y de la foto). La calificación del paciente (US-07.04) vale 0 para
 * todos y por eso no está: entrará como una regla más.
 */
export const REGLAS_RIESGO: readonly ReglaRiesgo[] = Object.freeze([
  new ReservaLejana(),
  new ReagendadaPorPaciente(),
  new RecordatorioNoEntregado(),
  new EnlaceSinAbrir(),
  new SinConfirmar(),
  new Confirmada(),
]);

const VIGENTES: readonly string[] = [...ESTADOS_VIGENTES];

/**
 * El riesgo de UNA cita en `ahora` (US-07.02, ADR-14 E4 y E5). Función pura:
 * la usan la ruta (al leer) y la foto (la tarea), con los mismos parámetros.
 *
 * `null` = **no aplica**: la cita no está `pendiente` ni `confirmada`, o ya
 * empezó (`ahora ≥ inicio`), o alguna fecha es inválida.
 *
 * Suma los aportes de las reglas que se cumplen, lista sus motivos en el orden
 * de `reglas` y aplica los umbrales de `parametros`.
 */
export function evaluarRiesgo(
  senales: SenalesCita,
  ahora: Date,
  parametros: ParametrosRiesgo = PARAMETROS_RIESGO,
  reglas: readonly ReglaRiesgo[] = REGLAS_RIESGO,
): EvaluacionRiesgo | null {
  if (!VIGENTES.includes(senales.estado)) return null;
  // Comparación negada: con un NaN (fecha inválida) también "no aplica".
  if (!(ahora.getTime() < senales.inicio.getTime())) return null;

  const aportes = reglas
    .map((regla) => regla.aporte(senales, ahora, parametros))
    .filter((aporte): aporte is AporteRegla => aporte !== null);
  const puntos = aportes.reduce((suma, a) => suma + a.puntos, 0);
  return {
    nivel: nivelDePuntos(puntos, parametros),
    puntos,
    motivos: aportes.map((a) => a.motivo),
  };
}

/** Umbrales de ADR-14 §5.b: `≤ bajoHasta` bajo · `≥ altoDesde` alto · medio. */
export function nivelDePuntos(
  puntos: number,
  parametros: ParametrosRiesgo = PARAMETROS_RIESGO,
): NivelRiesgo {
  if (puntos <= parametros.umbrales.bajoHasta) return 'bajo';
  if (puntos >= parametros.umbrales.altoDesde) return 'alto';
  return 'medio';
}
