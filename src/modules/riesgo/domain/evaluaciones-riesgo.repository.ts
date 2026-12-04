import { TransactionContext } from '../../../shared/application/transaction-runner';
import { MotivoRiesgo, NivelRiesgo } from './regla-riesgo';

/**
 * Una foto del riesgo de una cita (fila de `evaluaciones_riesgo`, US-07.02,
 * ADR-14 E5). Solo códigos: ningún texto libre ni dato de la persona.
 */
export interface FotoRiesgo {
  tenantId: string;
  citaId: string;
  nivel: NivelRiesgo;
  /** Entero en [−20, 20] (CHECK de la tabla). Nunca sale por la API. */
  puntos: number;
  /** En el orden de las reglas. Puede ir vacío. */
  motivos: readonly MotivoRiesgo[];
  /** La `version` de `PARAMETROS_RIESGO` con que se calculó (para calibrar). */
  versionParametros: string;
  /** El "ahora" del tick, del reloj de la aplicación (no de la base). */
  evaluadaEn: Date;
}

/**
 * Puerto de `evaluaciones_riesgo`. **Solo inserción**: no hay `UPDATE` ni
 * `DELETE`, a propósito (como `cambios_cita` y `aceptaciones_terminos`).
 *
 * `tx` obligatorio: los dos métodos corren en la transacción del tick, la que
 * tiene el candado `riesgo.evaluacion` (sin ella, lanzan).
 */
export abstract class EvaluacionesRiesgoRepository {
  // BARRIDO GLOBAL (ADR-12 §6): los ids vienen del barrido de todos los tenants.
  /**
   * El nivel de la ÚLTIMA foto (`evaluada_en` más reciente) de cada cita, en
   * una consulta. Las citas sin foto no aparecen en el mapa. Con la lista
   * vacía, mapa vacío sin consultar; los ids que no son UUID se ignoran.
   */
  abstract ultimosNiveles(
    citaIds: readonly string[],
    tx: TransactionContext,
  ): Promise<Map<string, NivelRiesgo>>;

  /**
   * Inserta las fotos en un solo `INSERT` (por lote). Con la lista vacía, no
   * escribe nada. Lanza `RangeError` (sin escribir) si una foto trae un nivel
   * o un motivo desconocido, puntos no enteros o fuera de [−20, 20], una
   * versión vacía o una fecha inválida.
   */
  abstract insertar(
    fotos: readonly FotoRiesgo[],
    tx: TransactionContext,
  ): Promise<void>;
}
