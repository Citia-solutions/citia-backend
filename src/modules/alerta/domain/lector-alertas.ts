import { TransactionContext } from '../../../shared/application/transaction-runner';

/**
 * Lo que `alerta` necesita de tablas de otros módulos, solo lectura (ADR-17).
 * Todo va acotado por organización.
 */
export abstract class LectorAlertas {
  /** Ids de los usuarios de la organización (una solicitud no tiene dueño). */
  abstract usuariosDe(
    tenantId: string,
    tx: TransactionContext,
  ): Promise<string[]>;

  /** `true` si la solicitud existe y sigue por responder (`recibida`). */
  abstract solicitudPorResponder(
    tenantId: string,
    solicitudId: string,
    tx: TransactionContext,
  ): Promise<boolean>;

  /**
   * Desde cuándo valen las sesiones del usuario (ADR-15 §5); `null` sin corte.
   * Con `tx`, dentro de esa transacción.
   */
  abstract sesionesValidasDesde(
    tenantId: string,
    usuarioId: string,
    tx?: TransactionContext,
  ): Promise<Date | null>;

  /** Nombre del paciente de cada cita. Las que no existen no aparecen. */
  abstract nombresPorCita(
    tenantId: string,
    citaIds: readonly string[],
  ): Promise<Map<string, string>>;

  /** Nombre que trae cada solicitud. Las que no existen no aparecen. */
  abstract nombresPorSolicitud(
    tenantId: string,
    solicitudIds: readonly string[],
  ): Promise<Map<string, string>>;
}
