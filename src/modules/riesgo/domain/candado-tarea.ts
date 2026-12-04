import { TransactionContext } from '../../../shared/application/transaction-runner';

/**
 * Exclusión entre réplicas para una tarea del planificador (US-07.02,
 * ADR-14 E5). El candado es **de transacción**: se suelta solo al terminar
 * `tx` (también si revienta). No se espera: si otra réplica lo tiene,
 * `tomar` devuelve `false` y el tick no hace nada.
 */
export abstract class CandadoTarea {
  /**
   * `true` si esta transacción tomó (o ya tenía) el candado de `clave`.
   * `tx` obligatorio: sin transacción el candado no protegería nada (lanza).
   */
  abstract tomar(clave: string, tx: TransactionContext): Promise<boolean>;
}
