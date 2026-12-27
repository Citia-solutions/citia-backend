import { TransactionRunner } from '../../../shared/application/transaction-runner';
import { Destinatario } from '../domain/alerta.repository';
import { CanalPush } from '../domain/canal-push';
import {
  Dispositivo,
  esDestinoPushPermitido,
  sonClavesPushValidas,
  SuscripcionPush,
} from '../domain/dispositivo';
import { DispositivoRepository } from '../domain/dispositivo.repository';
import { LectorAlertas } from '../domain/lector-alertas';
import { ClavesPushInvalidasError } from './claves-push-invalidas.error';
import { DestinoPushNoPermitidoError } from './destino-push-no-permitido.error';
import { PushApagadoError } from './push-apagado.error';

export interface ClavePush {
  /** `false` sin claves VAPID en el servidor. */
  activo: boolean;
  /** Con la que se suscribe el navegador. */
  clavePublica: string | null;
}

/** Los dispositivos que reciben push de UN usuario (US-05, ADR-19 §4). */
export class DispositivosService {
  constructor(
    private readonly transacciones: TransactionRunner,
    private readonly dispositivos: DispositivoRepository,
    private readonly lector: LectorAlertas,
    private readonly canal: CanalPush,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  clave(): ClavePush {
    const { clavePublica } = this.canal;
    return { activo: clavePublica !== null, clavePublica };
  }

  /** Solo los que siguen recibiendo: verificados desde el corte de sesiones (A3). */
  async listar(de: Destinatario): Promise<Dispositivo[]> {
    const corte = await this.lector.sesionesValidasDesde(
      de.tenantId,
      de.usuarioId,
    );
    return this.dispositivos.listar(de, corte);
  }

  /**
   * Alta, o verificación si ya estaba.
   *
   * @throws PushApagadoError (→ 409).
   * @throws DestinoPushNoPermitidoError (→ 400).
   * @throws ClavesPushInvalidasError (→ 400).
   */
  async verificar(
    de: Destinatario,
    datos: SuscripcionPush & { nombre: string },
  ): Promise<Dispositivo> {
    if (this.canal.clavePublica === null) throw new PushApagadoError();
    if (!esDestinoPushPermitido(datos.endpoint)) {
      throw new DestinoPushNoPermitidoError();
    }
    if (!sonClavesPushValidas(datos)) throw new ClavesPushInvalidasError();
    return this.transacciones.run((tx) =>
      this.dispositivos.verificar({ ...datos, ...de }, this.reloj(), tx),
    );
  }

  /** Un id ajeno o inexistente se ignora sin decirlo. */
  borrar(de: Destinatario, id: string): Promise<void> {
    return this.dispositivos.borrar(de, id);
  }
}
