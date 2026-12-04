import { Injectable } from '@nestjs/common';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { CandadoTarea } from '../../domain/candado-tarea';
import { exigirTransaccion, filasDe } from './soporte-sql';

/**
 * Candado consultivo de TRANSACCIÓN de Postgres (US-07.02, ADR-14 E5), como
 * la purga del outbox: `pg_try_advisory_xact_lock(hashtext(clave))`. La clave
 * se hashea en SQL para que sea legible y se pueda buscar. No espera: si otra
 * transacción lo tiene, `false`. Se suelta solo al terminar `tx`.
 */
@Injectable()
export class PgCandadoTarea extends CandadoTarea {
  async tomar(clave: string, tx: TransactionContext): Promise<boolean> {
    const manager = exigirTransaccion(tx, 'CandadoTarea', 'tomar');
    if (typeof clave !== 'string' || clave.trim() === '') {
      throw new RangeError('CandadoTarea.tomar: la clave no puede ir vacía');
    }
    const [fila] = filasDe<{ obtenido: boolean }>(
      await manager.query(
        'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS "obtenido"',
        [clave],
      ),
    );
    return fila?.obtenido === true;
  }
}
