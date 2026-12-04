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
import {
  CLAVE_CANDADO_RIESGO,
  RegistrarEvaluacionesService,
} from '../../application/registrar-evaluaciones.service';
import { riesgoCitaActivo } from '../config/riesgo-cita-activo';

/** Nombre de la tarea: el mismo que la clave del candado entre réplicas. */
export const CRON_RIESGO = CLAVE_CANDADO_RIESGO;
/**
 * Cada 15 minutos, en el segundo 30, en `APP_TZ` (US-07.02 R7, ADR-14 E5).
 * Un cron de reloj y no un intervalo (el intervalo vuelve a contar desde cero
 * en cada despliegue). Comparte segundo con la tasa de fallo de recordatorios
 * (:00/:15/:30/:45, segundo 30): son tareas cortas, de tablas distintas, y
 * cada una tiene su propio candado.
 */
export const HORARIO_RIESGO = '30 */15 * * * *';
/**
 * Citas como mucho por tick (constante, no variable de entorno). Si llega al
 * tope, el log lo dice (`truncado: true`) y el resto queda para el próximo.
 */
export const LOTE_RIESGO = 2000;

/**
 * Tarea `riesgo.evaluacion` (US-07.02, ADR-14 E5): la FOTO del riesgo de las
 * citas de los próximos 7 días, solo cuando cambia el nivel. Mismo patrón que
 * `PlanificadorCierreCitas` (ADR-12 §5):
 *
 * - Con `PLANIFICADOR_ACTIVO=false` no registra NADA (e2e, o un proceso web
 *   separado del worker). Nada de `@Cron`, que `ScheduleModule` registraría
 *   sin mirar la bandera.
 * - Con `RIESGO_CITA_ACTIVO=false` (prendido por defecto, se lee al arrancar)
 *   tampoco: el `warn` `riesgo.desactivado` ya lo deja `RiesgoModule`.
 * - Registro a mano en `SchedulerRegistry`; sin solapamiento dentro del
 *   proceso (`TrabajoSinSolapamiento`); entre réplicas, el candado de
 *   transacción del caso de uso. Apagado ordenado: deja de programar y espera
 *   el tick en curso antes de que se cierre la base.
 * - **Sin latido** de Better Stack: los errores van al log.
 * - Logs **solo con conteos** (nunca ids de citas ni de pacientes, ni
 *   niveles): "citas en riesgo", no personas (ADR-14 E7).
 * - `ejecutarEvaluacion()` es público para las pruebas y la prueba manual.
 */
@Injectable()
export class PlanificadorRiesgo
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(PlanificadorRiesgo.name);
  private readonly evaluacion = new TrabajoSinSolapamiento(CRON_RIESGO, () =>
    this.tickEvaluacion(),
  );

  constructor(
    private readonly config: ConfigService<Entorno, true>,
    private readonly scheduler: SchedulerRegistry,
    private readonly registrar: RegistrarEvaluacionesService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('PLANIFICADOR_ACTIVO', { infer: true })) {
      this.logger.log({
        evento: 'planificador.inactivo',
        msg: 'PLANIFICADOR_ACTIVO=false: no se programa la foto del riesgo de las citas',
      });
      return;
    }
    // El warn `riesgo.desactivado` lo deja RiesgoModule al arrancar. Mismo
    // interruptor que la ruta (`riesgoCitaActivo` recibe el ConfigService sin
    // tipar, como en RiesgoModule).
    if (!riesgoCitaActivo(this.config as unknown as ConfigService)) {
      return;
    }

    const zona = this.config.get('APP_TZ', { infer: true });
    const job = CronJob.from({
      cronTime: HORARIO_RIESGO,
      onTick: () => {
        void this.ejecutarEvaluacion();
      },
      start: false,
      timeZone: zona,
    });
    this.scheduler.addCronJob(CRON_RIESGO, job);
    job.start();

    this.logger.log({
      evento: 'planificador.activo',
      jobs: [CRON_RIESGO],
      msg: `Foto del riesgo de las citas: cada 15 minutos, segundo 30 (${zona}); hasta ${LOTE_RIESGO} citas por tick`,
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (this.scheduler.doesExist('cron', CRON_RIESGO)) {
      this.scheduler.deleteCronJob(CRON_RIESGO);
    }
    if (this.evaluacion.ocupado) {
      this.logger.log({
        evento: 'planificador.esperando',
        trabajos: [this.evaluacion.nombre],
        msg: 'Apagado: esperando a que termine la foto del riesgo en curso',
      });
    }
    await this.evaluacion.detener();
  }

  /** Un tick de la foto; `null` si el anterior sigue en curso o se está apagando. */
  ejecutarEvaluacion(): Promise<void> | null {
    return this.evaluacion.disparar();
  }

  private async tickEvaluacion(): Promise<void> {
    try {
      const resultado = await this.registrar.ejecutar({ limite: LOTE_RIESGO });

      if (!resultado.ejecutada) {
        this.logger.debug({
          evento: 'riesgo.evaluacion.omitida',
          msg: 'Otra réplica tiene el candado de la foto del riesgo',
        });
        return;
      }

      this.logger.log({
        evento: 'riesgo.evaluacion',
        evaluadas: resultado.evaluadas,
        fotos: resultado.fotos,
        truncado: resultado.truncado,
        msg: resultado.truncado
          ? `Foto del riesgo: ${resultado.evaluadas} citas evaluadas, ${resultado.fotos} cambios de nivel; se llegó al tope de ${LOTE_RIESGO}, el resto sigue en el próximo tick`
          : `Foto del riesgo: ${resultado.evaluadas} citas evaluadas, ${resultado.fotos} cambios de nivel`,
      });
    } catch (error: unknown) {
      // Solo el código: el mensaje de un error de la base puede traer valores.
      this.logger.error({
        evento: 'riesgo.evaluacion.fallida',
        codigo: codigoDeError(error),
        msg: 'La foto del riesgo de las citas falló; se reintenta en el próximo tick',
      });
    }
  }
}

/**
 * `name[:code]` del error, para el log. Nunca el mensaje (puede traer datos).
 * Mismo criterio que el de `recordatorio` y `cita`, que `riesgo` no importa.
 */
export function codigoDeError(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'Desconocido';
  const { name, code } = error as { name?: unknown; code?: unknown };
  const nombre =
    typeof name === 'string' && /^\w{1,64}$/.test(name) ? name : 'Error';
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(code)
    ? `${nombre}:${code}`
    : nombre;
}
