import { TransactionContext } from '../../../shared/application/transaction-runner';
import { CambioEnvio, EnvioPush } from './envio-alerta';

/** Puerto de la tabla `alertas_envios` (ADR-19 §4). */
export abstract class EnvioAlertaRepository {
  /**
   * Un envío push `pendiente`, para ya, por cada dispositivo del destinatario
   * de cada alerta. Repetirlo no duplica (único por alerta y dispositivo).
   * Devuelve cuántos creó. `tx` obligatorio: la transacción de la alerta.
   */
  abstract crearPush(
    alertaIds: readonly string[],
    en: Date,
    tx: TransactionContext,
  ): Promise<number>;

  // BARRIDO GLOBAL (ADR-12 §6): solo lo invoca el job `alertas.push`.
  /**
   * El push `pendiente` más antiguo con el próximo intento cumplido, bloqueado
   * con `FOR UPDATE SKIP LOCKED` (solo la fila del envío). `null` si no hay.
   */
  abstract reclamarPush(
    ahora: Date,
    tx: TransactionContext,
  ): Promise<EnvioPush | null>;

  /**
   * Bloquea ese envío si sigue `pendiente`; devuelve sus intentos, o `null`.
   * Para registrar un error propio en otra transacción.
   */
  abstract bloquearPendiente(
    id: string,
    tx: TransactionContext,
  ): Promise<number | null>;

  abstract guardar(
    id: string,
    cambio: CambioEnvio,
    tx: TransactionContext,
  ): Promise<void>;

  /**
   * El dispositivo avisó que lo recibió. Conserva el primer acuse. Un id que no
   * existe no hace nada. No mira el estado: el acuse puede adelantarse al
   * `commit` que lo deja `enviado`.
   */
  abstract acusar(envioId: string, en: Date): Promise<void>;
}
