import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';

import type { Entorno } from '../../../../shared/infrastructure/config/entorno';
import { TrabajoSinSolapamiento } from '../../../../shared/infrastructure/planificacion/trabajo-sin-solapamiento';
import { EnviarPushService } from '../../application/enviar-push.service';
import { CanalPush } from '../../domain/canal-push';

export const INTERVALO_ALERTAS_PUSH = 'alertas.push';
export const CADENCIA_ALERTAS_PUSH_MS = 5_000;
/** Envíos como mucho por tick. */
export const LOTE_ALERTAS_PUSH = 50;

/**
 * Job `alertas.push` (US-05, ADR-19 §4): envía los avisos `pendiente`. Mismo
 * patrón que `PlanificadorSoporte` (ADR-12 §5): con `PLANIFICADOR_ACTIVO=false`
 * no registra NADA; sin solapamiento en el proceso (entre réplicas, `SKIP
 * LOCKED`); el apagado corta el lote entre envíos y espera el que está en curso.
 *
 * Sin claves VAPID tampoco se registra, y deja `alertas.push_inactivo` (A7).
 *
 * Logs solo con ids, conteos y códigos; NUNCA el `endpoint` ni las claves.
 * `ejecutarEnvio()` es público para las pruebas y la prueba manual.
 */
@Injectable()
export class PlanificadorPush
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(PlanificadorPush.name);
  private readonly envio = new TrabajoSinSolapamiento(
    INTERVALO_ALERTAS_PUSH,
    () => this.tickEnvio(),
  );

  constructor(
    private readonly config: ConfigService<Entorno, true>,
    private readonly scheduler: SchedulerRegistry,
    private readonly envioPush: EnviarPushService,
    private readonly canal: CanalPush,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('PLANIFICADOR_ACTIVO', { infer: true })) {
      this.logger.log({
        evento: 'planificador.inactivo',
        msg: 'PLANIFICADOR_ACTIVO=false: no se programa el envío push',
      });
      return;
    }
    if (this.canal.clavePublica === null) {
      this.logger.warn({
        evento: 'alertas.push_inactivo',
        msg: 'Sin claves VAPID: las alertas quedan solo en la campana',
      });
      return;
    }

    this.scheduler.addInterval(
      INTERVALO_ALERTAS_PUSH,
      setInterval(() => {
        void this.ejecutarEnvio();
      }, CADENCIA_ALERTAS_PUSH_MS),
    );
    this.logger.log({
      evento: 'planificador.activo',
      jobs: [INTERVALO_ALERTAS_PUSH],
      msg: `Envío push de alertas: cada ${CADENCIA_ALERTAS_PUSH_MS / 1000} s`,
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (this.scheduler.doesExist('interval', INTERVALO_ALERTAS_PUSH)) {
      this.scheduler.deleteInterval(INTERVALO_ALERTAS_PUSH);
    }
    if (this.envio.ocupado) {
      this.logger.log({
        evento: 'planificador.esperando',
        trabajos: [this.envio.nombre],
        msg: 'Apagado: esperando a que termine el envío push en curso',
      });
    }
    await this.envio.detener();
  }

  /** Un tick; `null` si el anterior sigue en curso o se está apagando. */
  ejecutarEnvio(): Promise<void> | null {
    return this.envio.disparar();
  }

  private async tickEnvio(): Promise<void> {
    try {
      const { agotados, rechazados, erroresInternos, ...conteos } =
        await this.envioPush.ejecutar({
          lote: LOTE_ALERTAS_PUSH,
          continuar: () => !this.envio.detenido,
        });

      for (const fallo of erroresInternos) {
        this.logger.warn({
          evento: 'alertas.push_error_interno',
          ...fallo,
          msg: 'Un error propio frenó un aviso push; se registró como fallo',
        });
      }
      for (const fallo of agotados) {
        this.logger.warn({
          evento: 'alertas.push_agotado',
          ...fallo,
          msg: 'Un aviso push agotó sus intentos',
        });
      }
      for (const fallo of rechazados) {
        this.logger.error({
          evento: 'alertas.push_rechazado',
          alerta: 'alertas.push_rechazado',
          ...fallo,
          msg: 'El servicio push rechazó un aviso: revisar las claves VAPID o el contenido',
        });
      }
      if (conteos.procesados > 0) {
        this.logger.log({
          evento: 'alertas.push',
          ...conteos,
          agotados: agotados.length,
          rechazados: rechazados.length,
        });
      }
    } catch (error: unknown) {
      this.logger.error({
        evento: 'alertas.push.fallido',
        err: error,
        msg: 'El envío push falló (infraestructura)',
      });
    }
  }
}
