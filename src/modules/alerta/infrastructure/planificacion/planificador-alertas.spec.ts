import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';

import type { Entorno } from '../../../../shared/infrastructure/config/entorno';
import {
  PurgaAlertasService,
  ResultadoPurgaAlertas,
} from '../../application/purga-alertas.service';
import {
  CRON_PURGA_ALERTAS,
  HORARIO_PURGA_ALERTAS,
  PlanificadorAlertas,
} from './planificador-alertas';

describe('PlanificadorAlertas (job alertas.purga, US-05)', () => {
  let scheduler: SchedulerRegistry;
  let ejecutar: jest.Mock<Promise<ResultadoPurgaAlertas>, []>;
  let log: jest.SpyInstance;
  let debug: jest.SpyInstance;
  let error: jest.SpyInstance;
  let planificador: PlanificadorAlertas;

  const crear = (activo: boolean): PlanificadorAlertas => {
    const valores = {
      PLANIFICADOR_ACTIVO: activo,
      APP_TZ: 'America/Santiago',
    };
    const config = {
      get: (clave: keyof typeof valores) => valores[clave],
    } as unknown as ConfigService<Entorno, true>;
    return new PlanificadorAlertas(config, scheduler, {
      ejecutar,
    } as unknown as PurgaAlertasService);
  };

  beforeEach(() => {
    scheduler = new SchedulerRegistry();
    ejecutar = jest
      .fn<Promise<ResultadoPurgaAlertas>, []>()
      .mockResolvedValue({ ejecutada: true, borradas: 4 });
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    debug = jest.spyOn(Logger.prototype, 'debug').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    planificador = crear(true);
  });

  afterEach(async () => {
    await planificador.beforeApplicationShutdown();
    jest.restoreAllMocks();
  });

  it('con PLANIFICADOR_ACTIVO=false no registra nada', () => {
    planificador = crear(false);
    planificador.onApplicationBootstrap();
    expect(scheduler.getCronJobs().size).toBe(0);
    expect(ejecutar).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'planificador.inactivo' }),
    );
  });

  it('registra alertas.purga todos los días a las 04:20 en APP_TZ y lo quita al apagar', async () => {
    // Act
    planificador.onApplicationBootstrap();

    // Assert
    expect(HORARIO_PURGA_ALERTAS).toBe('0 20 4 * * *');
    expect([...scheduler.getCronJobs().keys()]).toEqual(['alertas.purga']);
    const cron = scheduler.getCronJob(CRON_PURGA_ALERTAS);
    expect(cron.isActive).toBe(true);
    for (const fecha of cron.nextDates(2)) {
      expect(fecha.setZone('America/Santiago').toFormat('HH:mm:ss')).toBe(
        '04:20:00',
      );
    }

    // Act
    await planificador.beforeApplicationShutdown();

    // Assert
    expect(scheduler.getCronJobs().size).toBe(0);
  });

  it('un tick deja solo el conteo', async () => {
    await planificador.ejecutarPurga();
    expect(log).toHaveBeenCalledWith({
      evento: 'alertas.purga',
      borradas: 4,
      retencionDias: 90,
    });
  });

  it('si otra réplica tiene el candado no es un error', async () => {
    ejecutar.mockResolvedValue({ ejecutada: false, borradas: 0 });
    await planificador.ejecutarPurga();
    expect(debug).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'alertas.purga_omitida' }),
    );
    expect(error).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('un fallo de la base queda en el log y el siguiente tick corre igual', async () => {
    ejecutar.mockRejectedValueOnce(new Error('connection refused'));
    await planificador.ejecutarPurga();
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'alertas.purga.fallida' }),
    );
    await planificador.ejecutarPurga();
    expect(ejecutar).toHaveBeenCalledTimes(2);
  });

  it('no se solapa, y al apagar espera el tick en curso', async () => {
    // Arrange
    let terminar: (r: ResultadoPurgaAlertas) => void = () => undefined;
    ejecutar.mockImplementationOnce(() => new Promise((r) => (terminar = r)));
    const tick = planificador.ejecutarPurga();
    expect(planificador.ejecutarPurga()).toBeNull();
    await Promise.resolve();

    // Act
    let apagado = false;
    const apagando = planificador.beforeApplicationShutdown().then(() => {
      apagado = true;
    });
    await Promise.resolve();

    // Assert
    expect(apagado).toBe(false);
    terminar({ ejecutada: true, borradas: 0 });
    await tick;
    await apagando;
    expect(planificador.ejecutarPurga()).toBeNull();
  });
});
