import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

import type { Entorno } from '../../../../shared/infrastructure/config/entorno';
import { TrabajoSinSolapamiento } from '../../../../shared/infrastructure/planificacion/trabajo-sin-solapamiento';
import { PurgaAlertasService } from '../../application/purga-alertas.service';
import { RETENCION_ALERTAS_DIAS } from '../../domain/alerta';

export const CRON_PURGA_ALERTAS = 'alertas.purga';
/** Todos los días a las 04:20 en `APP_TZ`, 20 min después de la del outbox. */
export const HORARIO_PURGA_ALERTAS = '0 20 4 * * *';

/**
 * Job `alertas.purga` (US-05, ADR-19 §6): borra las alertas de más de 90 días.
 * Mismo patrón que `PlanificadorSoporte` (ADR-12 §5): con
 * `PLANIFICADOR_ACTIVO=false` no registra NADA; sin solapamiento en el proceso
 * y, entre réplicas, el candado del repositorio; el apagado espera el tick en
 * curso. Sin latido: los errores van al log. Logs solo con conteos.
 *
 * `ejecutarPurga()` es público para las pruebas y la prueba manual.
 */
@Injectable()
export class PlanificadorAlertas
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(PlanificadorAlertas.name);
  private readonly purga = new TrabajoSinSolapamiento(CRON_PURGA_ALERTAS, () =>
    this.tickPurga(),
  );

  constructor(
    private readonly config: ConfigService<Entorno, true>,
    private readonly scheduler: SchedulerRegistry,
    private readonly purgaAlertas: PurgaAlertasService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('PLANIFICADOR_ACTIVO', { infer: true })) {
      this.logger.log({
        evento: 'planificador.inactivo',
        msg: 'PLANIFICADOR_ACTIVO=false: no se programa la purga de alertas',
      });
      return;
    }

    const zona = this.config.get('APP_TZ', { infer: true });
    const job = CronJob.from({
      cronTime: HORARIO_PURGA_ALERTAS,
      onTick: () => {
        void this.ejecutarPurga();
      },
      start: false,
      timeZone: zona,
    });
    this.scheduler.addCronJob(CRON_PURGA_ALERTAS, job);
    job.start();

    this.logger.log({
      evento: 'planificador.activo',
      jobs: [CRON_PURGA_ALERTAS],
      msg: `Purga de alertas: 04:20 (${zona})`,
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (this.scheduler.doesExist('cron', CRON_PURGA_ALERTAS)) {
      this.scheduler.deleteCronJob(CRON_PURGA_ALERTAS);
    }
    if (this.purga.ocupado) {
      this.logger.log({
        evento: 'planificador.esperando',
        trabajos: [this.purga.nombre],
        msg: 'Apagado: esperando a que termine la purga de alertas en curso',
      });
    }
    await this.purga.detener();
  }

  /** Un tick; `null` si el anterior sigue en curso o se está apagando. */
  ejecutarPurga(): Promise<void> | null {
    return this.purga.disparar();
  }

  private async tickPurga(): Promise<void> {
    try {
      const { ejecutada, borradas } = await this.purgaAlertas.ejecutar();
      if (ejecutada) {
        this.logger.log({
          evento: 'alertas.purga',
          borradas,
          retencionDias: RETENCION_ALERTAS_DIAS,
        });
      } else {
        this.logger.debug({
          evento: 'alertas.purga_omitida',
          msg: 'Otro proceso tiene el candado de la purga de alertas',
        });
      }
    } catch (error: unknown) {
      this.logger.error({
        evento: 'alertas.purga.fallida',
        err: error,
        msg: 'La purga de alertas falló (infraestructura)',
      });
    }
  }
}
