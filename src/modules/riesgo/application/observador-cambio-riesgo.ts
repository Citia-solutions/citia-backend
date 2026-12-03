import { TransactionContext } from '../../../shared/application/transaction-runner';
import { FotoRiesgo } from '../domain/evaluaciones-riesgo.repository';
import { NivelRiesgo } from '../domain/regla-riesgo';

/** Una cita cuyo nivel cambió en este tick (o que no tenía foto). */
export interface CambioNivelRiesgo {
  /** La foto recién insertada. */
  foto: FotoRiesgo;
  /** El nivel de la foto anterior, o `null` si es la primera. */
  nivelAnterior: NivelRiesgo | null;
}

/**
 * Punto de extensión de las ACCIONES (patrón Observador, ADR-14 E6): se
 * llama en la MISMA transacción que inserta las fotos, solo con las citas
 * cuyo nivel cambió, y solo si hubo alguna.
 *
 * **Hoy no hay ningún observador** (US-07.03 está fuera de alcance) y el
 * hecho "cambió el riesgo" no se publica en el outbox (plan US-07.02 R4).
 * Cuando llegue US-07.03, un observador publicará `RiesgoCitaCambiado` con
 * **solo ids** (`citaId`, `evaluacionId`, `usuarioId`; nunca el nivel ni los
 * motivos) por `PublicadorEventos.publicar(…, tx)`, sin migración.
 */
export interface ObservadorCambioRiesgo {
  alCambiarNivel(
    cambios: readonly CambioNivelRiesgo[],
    tx: TransactionContext,
  ): Promise<void>;
}
