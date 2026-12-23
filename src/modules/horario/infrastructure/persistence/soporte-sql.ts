import { EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';

/**
 * El `EntityManager` de la transacción, o un error claro. `TransactionContext`
 * es `unknown` y admite `undefined`: sin este chequeo una escritura caería en
 * silencio fuera de la transacción de quien llama.
 */
export function exigirTransaccion(
  tx: TransactionContext,
  puerto: string,
  operacion: string,
): EntityManager {
  if (!tx) {
    throw new Error(`${puerto}.${operacion} requiere una transacción (ADR-18)`);
  }
  return tx as EntityManager;
}

/** Filas de un `EntityManager.query` de lectura (siempre un arreglo). */
export function filasDe<T>(resultado: unknown): T[] {
  return Array.isArray(resultado) ? (resultado as T[]) : [];
}
