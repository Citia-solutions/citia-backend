import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';

import { CanalPushFalso } from '../../../../../test/support/alertas-en-memoria';
import type { Entorno } from '../../../../shared/infrastructure/config/entorno';
import {
  EnviarPushService,
  OpcionesEnvioPush,
  ResultadoEnvioPush,
} from '../../application/enviar-push.service';
import { PlanificadorPush } from './planificador-push';

const VACIO: ResultadoEnvioPush = {
  procesados: 0,
  enviados: 0,
  omitidos: 0,
  reintentos: 0,
  vencidos: 0,
  agotados: [],
  rechazados: [],
  erroresInternos: [],
  interrumpido: false,
};
const fallo = (n: number, codigo: string) => ({
  envioId: `envio-${n}`,
  alertaId: `alerta-${n}`,
  tenantId: 'tenant-1',
  codigo,
});

describe('PlanificadorPush (job alertas.push, US-05)', () => {
  let scheduler: SchedulerRegistry;
  let ejecutar: jest.Mock<Promise<ResultadoEnvioPush>, [OpcionesEnvioPush]>;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  let planificador: PlanificadorPush;

  const crear = (
    activo = true,
    clave: string | null = 'publica',
  ): PlanificadorPush =>
    new PlanificadorPush(
      { get: () => activo } as unknown as ConfigService<Entorno, true>,
      scheduler,
      { ejecutar } as unknown as EnviarPushService,
      new CanalPushFalso(clave),
    );

  beforeEach(() => {
    jest.useFakeTimers();
    scheduler = new SchedulerRegistry();
    ejecutar = jest
      .fn<Promise<ResultadoEnvioPush>, [OpcionesEnvioPush]>()
      .mockResolvedValue(VACIO);
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    planificador = crear();
  });

  afterEach(async () => {
    await planificador.beforeApplicationShutdown();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('con PLANIFICADOR_ACTIVO=false no registra nada', () => {
    planificador = crear(false);
    planificador.onApplicationBootstrap();
    expect(scheduler.getIntervals()).toEqual([]);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'planificador.inactivo' }),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('sin claves VAPID arranca, no registra nada y lo deja en el log', () => {
    planificador = crear(true, null);
    planificador.onApplicationBootstrap();
    expect(scheduler.getIntervals()).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'alertas.push_inactivo' }),
    );
  });

  it('corre cada 5 s con lote 50, y se quita al apagar', async () => {
    planificador.onApplicationBootstrap();
    expect(scheduler.getIntervals()).toEqual(['alertas.push']);
    await jest.advanceTimersByTimeAsync(4_999);
    expect(ejecutar).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(5_001);
    expect(ejecutar).toHaveBeenCalledTimes(2);
    expect(ejecutar.mock.calls[0][0].lote).toBe(50);

    await planificador.beforeApplicationShutdown();
    expect(scheduler.getIntervals()).toEqual([]);
    await jest.advanceTimersByTimeAsync(20_000);
    expect(ejecutar).toHaveBeenCalledTimes(2);
  });

  it('sin nada que enviar no deja log', async () => {
    await planificador.ejecutarEnvio();
    expect(log).not.toHaveBeenCalled();
  });

  it('conteos; agotado e interno son warn; rechazado es error con alerta', async () => {
    // Arrange
    ejecutar.mockResolvedValue({
      ...VACIO,
      procesados: 5,
      enviados: 2,
      reintentos: 1,
      agotados: [fallo(1, 'http_503')],
      rechazados: [fallo(2, 'http_403')],
      erroresInternos: [fallo(3, 'TypeError')],
    });

    // Act
    await planificador.ejecutarEnvio();

    // Assert
    expect(log).toHaveBeenCalledWith({
      evento: 'alertas.push',
      procesados: 5,
      enviados: 2,
      omitidos: 0,
      reintentos: 1,
      vencidos: 0,
      agotados: 1,
      rechazados: 1,
      interrumpido: false,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        evento: 'alertas.push_agotado',
        envioId: 'envio-1',
      }),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        evento: 'alertas.push_error_interno',
        codigo: 'TypeError',
      }),
    );
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        alerta: 'alertas.push_rechazado',
        envioId: 'envio-2',
        codigo: 'http_403',
      }),
    );
  });

  it('un fallo de la base queda en el log y el siguiente tick corre igual', async () => {
    ejecutar.mockRejectedValueOnce(new Error('connection refused'));
    await planificador.ejecutarEnvio();
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'alertas.push.fallido' }),
    );
    await planificador.ejecutarEnvio();
    expect(ejecutar).toHaveBeenCalledTimes(2);
  });

  it('no se solapa; al apagar corta el lote y espera el envío en curso', async () => {
    // Arrange
    let terminar: (r: ResultadoEnvioPush) => void = () => undefined;
    ejecutar.mockImplementationOnce(() => new Promise((r) => (terminar = r)));
    const tick = planificador.ejecutarEnvio();
    await Promise.resolve();
    expect(planificador.ejecutarEnvio()).toBeNull();
    const { continuar } = ejecutar.mock.calls[0][0];
    expect(continuar?.()).toBe(true);

    // Act
    let apagado = false;
    const apagando = planificador.beforeApplicationShutdown().then(() => {
      apagado = true;
    });
    await Promise.resolve();

    // Assert
    expect(continuar?.()).toBe(false);
    expect(apagado).toBe(false);
    terminar(VACIO);
    await tick;
    await apagando;
    expect(planificador.ejecutarEnvio()).toBeNull();
  });
});
