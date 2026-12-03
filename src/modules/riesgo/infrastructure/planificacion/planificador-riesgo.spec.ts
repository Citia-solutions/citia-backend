import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';

import type { Entorno } from '../../../../shared/infrastructure/config/entorno';
import {
  OpcionesRegistrarEvaluaciones,
  RegistrarEvaluacionesService,
  ResultadoRegistrarEvaluaciones,
} from '../../application/registrar-evaluaciones.service';
import {
  codigoDeError,
  CRON_RIESGO,
  HORARIO_RIESGO,
  LOTE_RIESGO,
  PlanificadorRiesgo,
} from './planificador-riesgo';

const EJECUTADA: ResultadoRegistrarEvaluaciones = {
  ejecutada: true,
  evaluadas: 12,
  fotos: 3,
  truncado: false,
};

type ConfigPrueba = Pick<
  Entorno,
  'PLANIFICADOR_ACTIVO' | 'APP_TZ' | 'RIESGO_CITA_ACTIVO'
>;

function configFalsa(
  valores: Partial<Record<keyof ConfigPrueba, unknown>> = {},
): ConfigService<Entorno, true> {
  const todo: Record<keyof ConfigPrueba, unknown> = {
    PLANIFICADOR_ACTIVO: true,
    APP_TZ: 'America/Santiago',
    RIESGO_CITA_ACTIVO: true,
    ...valores,
  };
  return {
    get: (clave: keyof ConfigPrueba) => todo[clave],
  } as unknown as ConfigService<Entorno, true>;
}

describe('PlanificadorRiesgo (tarea riesgo.evaluacion, US-07.02)', () => {
  let scheduler: SchedulerRegistry;
  let ejecutar: jest.Mock<
    Promise<ResultadoRegistrarEvaluaciones>,
    [OpcionesRegistrarEvaluaciones]
  >;
  let log: jest.SpyInstance;
  let debug: jest.SpyInstance;
  let error: jest.SpyInstance;
  let planificador: PlanificadorRiesgo;

  const crear = (config = configFalsa()): PlanificadorRiesgo =>
    new PlanificadorRiesgo(config, scheduler, {
      ejecutar,
    } as unknown as RegistrarEvaluacionesService);

  beforeEach(() => {
    scheduler = new SchedulerRegistry();
    ejecutar = jest
      .fn<
        Promise<ResultadoRegistrarEvaluaciones>,
        [OpcionesRegistrarEvaluaciones]
      >()
      .mockResolvedValue(EJECUTADA);
    log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    debug = jest
      .spyOn(Logger.prototype, 'debug')
      .mockImplementation(() => undefined);
    error = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    planificador = crear();
  });

  afterEach(async () => {
    await planificador.beforeApplicationShutdown();
    jest.restoreAllMocks();
  });

  describe('registro', () => {
    it('las constantes son las del plan (R7)', () => {
      expect(CRON_RIESGO).toBe('riesgo.evaluacion');
      expect(HORARIO_RIESGO).toBe('30 */15 * * * *');
      expect(LOTE_RIESGO).toBe(2000);
    });

    it('con PLANIFICADOR_ACTIVO=false no registra nada ni ejecuta', () => {
      // Arrange
      const addCronJob = jest.spyOn(scheduler, 'addCronJob');
      planificador = crear(configFalsa({ PLANIFICADOR_ACTIVO: false }));

      // Act
      planificador.onApplicationBootstrap();

      // Assert
      expect(addCronJob).not.toHaveBeenCalled();
      expect(scheduler.getCronJobs().size).toBe(0);
      expect(ejecutar).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ evento: 'planificador.inactivo' }),
      );
    });

    it.each<[unknown]>([[false], ['false'], ['0']])(
      'con RIESGO_CITA_ACTIVO=%p no registra nada ni ejecuta',
      (valor) => {
        // Arrange
        const addCronJob = jest.spyOn(scheduler, 'addCronJob');
        planificador = crear(configFalsa({ RIESGO_CITA_ACTIVO: valor }));

        // Act
        planificador.onApplicationBootstrap();

        // Assert
        expect(addCronJob).not.toHaveBeenCalled();
        expect(scheduler.getCronJobs().size).toBe(0);
        expect(ejecutar).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalledWith(
          expect.objectContaining({ evento: 'planificador.activo' }),
        );
      },
    );

    it.each<[unknown]>([[true], [undefined]])(
      'con RIESGO_CITA_ACTIVO=%p (prendido por defecto) registra riesgo.evaluacion cada 15 min, segundo 30, en APP_TZ',
      (valor) => {
        // Arrange
        planificador = crear(configFalsa({ RIESGO_CITA_ACTIVO: valor }));

        // Act
        planificador.onApplicationBootstrap();

        // Assert
        expect([...scheduler.getCronJobs().keys()]).toEqual([CRON_RIESGO]);
        const cron = scheduler.getCronJob(CRON_RIESGO);
        expect(cron.isActive).toBe(true);
        const [primera, segunda] = cron.nextDates(2);
        const enZona = primera.setZone('America/Santiago');
        expect(enZona.second).toBe(30);
        expect(enZona.minute % 15).toBe(0);
        expect(segunda.diff(primera, 'minutes').minutes).toBe(15);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            evento: 'planificador.activo',
            jobs: [CRON_RIESGO],
            msg: expect.any(String) as unknown,
          }),
        );
      },
    );

    it('usa la zona de APP_TZ', () => {
      // Arrange
      planificador = crear(configFalsa({ APP_TZ: 'Asia/Kolkata' }));

      // Act
      planificador.onApplicationBootstrap();

      // Assert — en Kolkata (UTC+5:30) el minuto local es múltiplo de 15
      const [primera] = scheduler.getCronJob(CRON_RIESGO).nextDates(1);
      expect(primera.setZone('Asia/Kolkata').minute % 15).toBe(0);
    });

    it('al apagar quita el cron', async () => {
      // Arrange
      planificador.onApplicationBootstrap();

      // Act
      await planificador.beforeApplicationShutdown();

      // Assert
      expect(scheduler.getCronJobs().size).toBe(0);
    });
  });

  describe('tick', () => {
    it('llama a ejecutar({ limite: 2000 }) y deja riesgo.evaluacion con solo conteos y msg', async () => {
      // Act
      await planificador.ejecutarEvaluacion();

      // Assert
      expect(ejecutar).toHaveBeenCalledTimes(1);
      expect(ejecutar).toHaveBeenCalledWith({ limite: LOTE_RIESGO });
      expect(log).toHaveBeenCalledTimes(1);
      const [registro] = log.mock.calls[0] as [Record<string, unknown>];
      expect(registro).toEqual({
        evento: 'riesgo.evaluacion',
        evaluadas: 12,
        fotos: 3,
        truncado: false,
        msg: expect.any(String) as unknown,
      });
    });

    it('con el tope alcanzado deja truncado: true', async () => {
      // Arrange
      ejecutar.mockResolvedValueOnce({
        ejecutada: true,
        evaluadas: 2000,
        fotos: 0,
        truncado: true,
      });

      // Act
      await planificador.ejecutarEvaluacion();

      // Assert
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          evento: 'riesgo.evaluacion',
          evaluadas: 2000,
          fotos: 0,
          truncado: true,
        }),
      );
    });

    it('si otra réplica tiene el candado, solo un debug riesgo.evaluacion.omitida', async () => {
      // Arrange
      ejecutar.mockResolvedValueOnce({ ejecutada: false });

      // Act
      await planificador.ejecutarEvaluacion();

      // Assert
      expect(debug).toHaveBeenCalledWith(
        expect.objectContaining({ evento: 'riesgo.evaluacion.omitida' }),
      );
      expect(log).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });

    it('un fallo queda como riesgo.evaluacion.fallida con solo el código (nunca el mensaje) y no rompe el planificador', async () => {
      // Arrange — un mensaje con datos que NO debe llegar al log
      const fallo = Object.assign(
        new Error('duplicate key value (cita 123, Juana Pérez)'),
        { code: '23505' },
      );
      ejecutar.mockRejectedValueOnce(fallo);

      // Act
      await planificador.ejecutarEvaluacion();

      // Assert
      expect(error).toHaveBeenCalledTimes(1);
      const [registro] = error.mock.calls[0] as [Record<string, unknown>];
      expect(registro).toEqual({
        evento: 'riesgo.evaluacion.fallida',
        codigo: 'Error:23505',
        msg: expect.any(String) as unknown,
      });
      expect(JSON.stringify(registro)).not.toContain('Juana');

      // y el siguiente tick corre
      await planificador.ejecutarEvaluacion();
      expect(ejecutar).toHaveBeenCalledTimes(2);
    });

    it('no se solapa: con un tick en curso, el siguiente se salta', async () => {
      // Arrange
      let terminar: (r: ResultadoRegistrarEvaluaciones) => void = () =>
        undefined;
      ejecutar.mockImplementationOnce(() => new Promise((r) => (terminar = r)));
      const primero = planificador.ejecutarEvaluacion();
      await Promise.resolve();

      // Act
      const segundo = planificador.ejecutarEvaluacion();

      // Assert
      expect(segundo).toBeNull();
      terminar(EJECUTADA);
      await primero;
      expect(ejecutar).toHaveBeenCalledTimes(1);
    });

    it('al apagar: espera el tick en curso y no acepta otro', async () => {
      // Arrange
      planificador.onApplicationBootstrap();
      let terminar: (r: ResultadoRegistrarEvaluaciones) => void = () =>
        undefined;
      ejecutar.mockImplementationOnce(() => new Promise((r) => (terminar = r)));
      const tick = planificador.ejecutarEvaluacion();
      await Promise.resolve();

      // Act
      let apagado = false;
      const apagando = planificador.beforeApplicationShutdown().then(() => {
        apagado = true;
      });
      await Promise.resolve();

      // Assert
      expect(apagado).toBe(false);
      expect(scheduler.getCronJobs().size).toBe(0);
      terminar(EJECUTADA);
      await tick;
      await apagando;
      expect(apagado).toBe(true);
      expect(planificador.ejecutarEvaluacion()).toBeNull();
    });
  });

  describe('codigoDeError', () => {
    it.each<[unknown, string]>([
      [Object.assign(new Error('x'), { code: '40P01' }), 'Error:40P01'],
      [new RangeError('limite'), 'RangeError'],
      [{ name: 'nombre con espacios' }, 'Error'],
      ['texto', 'Desconocido'],
      [null, 'Desconocido'],
    ])('%p → %s', (entrada, esperado) => {
      expect(codigoDeError(entrada)).toBe(esperado);
    });
  });
});
