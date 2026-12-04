import { EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';

const FORMATO_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `true` si el valor es un UUID con forma válida. Un id con otra forma no
 * llega a una columna `uuid`: Postgres rechazaría la consulta entera (y
 * abortaría la transacción del tick).
 */
export function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && FORMATO_UUID.test(valor);
}

/** `true` si es un `Date` con un instante válido. */
export function esFechaValida(valor: unknown): valor is Date {
  return valor instanceof Date && !Number.isNaN(valor.getTime());
}

/**
 * El `EntityManager` de la transacción, o un error claro. `TransactionContext`
 * es `unknown` y admite `undefined`: sin este chequeo una escritura caería en
 * silencio fuera de la transacción del tick, o el candado se soltaría al
 * terminar la sentencia.
 */
export function exigirTransaccion(
  tx: TransactionContext,
  puerto: string,
  operacion: string,
): EntityManager {
  if (!tx) {
    throw new Error(
      `${puerto}.${operacion} requiere una transacción (US-07.02, ADR-14 E5)`,
    );
  }
  return tx as EntityManager;
}

/** Filas de un `EntityManager.query` de lectura (siempre un arreglo). */
export function filasDe<T>(resultado: unknown): T[] {
  return Array.isArray(resultado) ? (resultado as T[]) : [];
}
