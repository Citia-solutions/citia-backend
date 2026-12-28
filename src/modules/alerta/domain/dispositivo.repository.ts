import { TransactionContext } from '../../../shared/application/transaction-runner';
import { Destinatario } from './alerta.repository';
import { Dispositivo, DispositivoAVerificar } from './dispositivo';

/** Puerto de la tabla `alertas_dispositivos` (ADR-19 §4). */
export abstract class DispositivoRepository {
  /**
   * Alta o verificación, por `endpoint` (único):
   *
   * - no existe → se crea;
   * - es de este usuario → actualiza claves, nombre y `verificadoEn` (mismo id);
   * - es de OTRO usuario → se borra y se crea de nuevo, con otro id. Así los
   *   envíos pendientes del anterior quedan sin dispositivo y nunca llegan a
   *   quien usa ahora el navegador.
   *
   * Después deja como mucho `MAXIMO_DISPOSITIVOS_POR_USUARIO`: borra los de
   * `verificadoEn` más antiguo, nunca el recién verificado. `tx` obligatorio.
   * Dos altas simultáneas del mismo `endpoint` no fallan.
   */
  abstract verificar(
    dispositivo: DispositivoAVerificar,
    en: Date,
    tx: TransactionContext,
  ): Promise<Dispositivo>;

  /**
   * Los del usuario, el verificado más recientemente primero. Con `desde`, solo
   * los verificados en ese instante o después (corte de sesiones, A3).
   */
  abstract listar(de: Destinatario, desde: Date | null): Promise<Dispositivo[]>;

  /** Baja. Un id ajeno o que no existe se ignora. */
  abstract borrar(de: Destinatario, id: string): Promise<void>;

  /** El servicio push dijo que ya no existe (404 o 410). `tx` obligatorio. */
  abstract borrarVencido(id: string, tx: TransactionContext): Promise<void>;
}
