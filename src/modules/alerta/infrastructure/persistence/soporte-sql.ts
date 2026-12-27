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
    throw new Error(`${puerto}.${operacion} requiere una transacción (ADR-19)`);
  }
  return tx as EntityManager;
}

/**
 * Filas de un SELECT o un INSERT … RETURNING hecho con `EntityManager.query`.
 * No sirve para UPDATE ni DELETE: ahí TypeORM devuelve `[filas, cantidad]`.
 */
export function filasDe<T>(resultado: unknown): T[] {
  return Array.isArray(resultado) ? (resultado as T[]) : [];
}

/** Filas afectadas de un UPDATE o DELETE: la cantidad de `[filas, cantidad]`. */
export function afectadasDe(resultado: unknown): number {
  const cantidad: unknown = Array.isArray(resultado) ? resultado[1] : undefined;
  return typeof cantidad === 'number' ? cantidad : 0;
}
