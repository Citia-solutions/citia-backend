import {
  ClassProvider,
  FactoryProvider,
  Logger,
  Provider,
} from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { ConsultarRiesgoService } from './application/consultar-riesgo.service';
import { RegistrarEvaluacionesService } from './application/registrar-evaluaciones.service';
import { CandadoTarea } from './domain/candado-tarea';
import { EvaluacionesRiesgoRepository } from './domain/evaluaciones-riesgo.repository';
import { LectorSenales } from './domain/lector-senales';
import { PgCandadoTarea } from './infrastructure/persistence/pg-candado-tarea';
import { SqlLectorSenales } from './infrastructure/persistence/sql-lector-senales';
import { TypeOrmEvaluacionesRiesgoRepository } from './infrastructure/persistence/typeorm-evaluaciones-riesgo.repository';
import { RiesgoController } from './presentation/riesgo.controller';
import { RiesgoModule } from './riesgo.module';

/**
 * El armado de `RiesgoModule` sin base: los puertos como token, los casos de
 * uso con fábrica y `RIESGO_CITA_ACTIVO`. La inyección completa (con
 * TypeORM) la prueban las e2e que levantan `AppModule`.
 */

const providers = (): Provider[] =>
  Reflect.getMetadata(MODULE_METADATA.PROVIDERS, RiesgoModule) as Provider[];

function proveedor<T extends Provider>(token: unknown): T {
  const encontrado = providers().find(
    (p) => typeof p === 'object' && 'provide' in p && p.provide === token,
  );
  if (!encontrado) throw new Error(`sin provider para ${String(token)}`);
  return encontrado as T;
}

const config = (valor: unknown): ConfigService =>
  ({ get: jest.fn().mockReturnValue(valor) }) as unknown as ConfigService;

describe('RiesgoModule', () => {
  const PROFESIONAL = { tenantId: 't', usuarioId: 'u' };
  const DESDE = new Date('2026-12-02T03:00:00Z');
  const HASTA = new Date('2026-12-04T03:00:00Z');
  let lector: { delProfesional: jest.Mock; proximas: jest.Mock };
  let warn: jest.SpyInstance;

  beforeEach(() => {
    lector = {
      delProfesional: jest.fn().mockResolvedValue([]),
      proximas: jest.fn(),
    };
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => warn.mockRestore());

  it('registra el controller y exporta solo RegistrarEvaluacionesService', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, RiesgoModule),
    ).toEqual([RiesgoController]);
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, RiesgoModule)).toEqual([
      RegistrarEvaluacionesService,
    ]);
  });

  it.each<[unknown, unknown]>([
    [LectorSenales, SqlLectorSenales],
    [EvaluacionesRiesgoRepository, TypeOrmEvaluacionesRiesgoRepository],
    [CandadoTarea, PgCandadoTarea],
  ])('el puerto %p lo implementa %p', (token, clase) => {
    expect(proveedor<ClassProvider>(token).useClass).toBe(clase);
  });

  it('ConsultarRiesgoService: prendido por defecto (sin la variable)', async () => {
    // Arrange
    const p = proveedor<FactoryProvider<ConsultarRiesgoService>>(
      ConsultarRiesgoService,
    );
    expect(p.inject).toEqual([LectorSenales, ConfigService]);

    // Act
    const servicio = await p.useFactory(lector, config(undefined));
    const resultado = await servicio.listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(resultado.activo).toBe(true);
    expect(lector.delProfesional).toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('ConsultarRiesgoService: RIESGO_CITA_ACTIVO=false → activo: false y un warn al arrancar', async () => {
    // Arrange
    const p = proveedor<FactoryProvider<ConsultarRiesgoService>>(
      ConsultarRiesgoService,
    );

    // Act
    const servicio = await p.useFactory(lector, config('false'));
    const resultado = await servicio.listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(resultado).toMatchObject({ activo: false, citas: [] });
    expect(lector.delProfesional).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ evento: 'riesgo.desactivado' }),
    );
  });

  it('RegistrarEvaluacionesService: con tx, candado, lector y fotos', () => {
    // Arrange
    const p = proveedor<FactoryProvider<RegistrarEvaluacionesService>>(
      RegistrarEvaluacionesService,
    );

    // Act
    const servicio = p.useFactory({}, {}, lector, {});

    // Assert
    expect(p.inject).toEqual([
      TransactionRunner,
      CandadoTarea,
      LectorSenales,
      EvaluacionesRiesgoRepository,
    ]);
    expect(servicio).toBeInstanceOf(RegistrarEvaluacionesService);
  });
});
