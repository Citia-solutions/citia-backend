import { TransactionContext } from '../../../shared/application/transaction-runner';
import { SenalesCita } from './senales-cita';

/**
 * Puerto de SOLO LECTURA sobre `citas`, `cambios_cita`, `recordatorios` y
 * `enlaces_cita` (US-07.02, ADR-14 E8, ADR-17). El adaptador es SQL propio,
 * una consulta por método; nunca escribe ni bloquea esas tablas, y nunca lee
 * datos de la persona atendida.
 *
 * Solo citas **vigentes** (`pendiente` o `confirmada`) y **futuras**
 * (`inicio > ahora`), ordenadas por `inicio` e `id`.
 *
 * `tx` opcional: sin él, lee con la conexión de siempre (lectura sin bloqueo).
 */
export abstract class LectorSenales {
  /**
   * Citas del profesional `usuarioId` en el tenant `tenantId`, con
   * `desde ≤ inicio < hasta` e `inicio > ahora`. Para la ruta
   * `GET /api/riesgo/citas`.
   *
   * Un `tenantId` o `usuarioId` que no sea UUID devuelve `[]` sin consultar.
   * Lanza `RangeError` si alguna fecha es inválida o `desde ≥ hasta`.
   */
  abstract delProfesional(
    tenantId: string,
    usuarioId: string,
    desde: Date,
    hasta: Date,
    ahora: Date,
    tx?: TransactionContext,
  ): Promise<SenalesCita[]>;

  // BARRIDO GLOBAL (ADR-12 §6)
  /**
   * Citas de TODOS los tenants con `ahora < inicio ≤ hasta`, por `inicio` e
   * `id`, hasta `limite` filas. Para la foto de la tarea `riesgo.evaluacion`.
   * Cada señal trae su `tenantId`.
   *
   * Lanza `RangeError` si alguna fecha es inválida, `ahora ≥ hasta` o
   * `limite` no es un entero > 0.
   */
  abstract proximas(
    ahora: Date,
    hasta: Date,
    limite: number,
    tx?: TransactionContext,
  ): Promise<SenalesCita[]>;
}
