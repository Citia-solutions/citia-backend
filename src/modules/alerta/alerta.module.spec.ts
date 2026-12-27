import { ClassProvider, FactoryProvider, Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { RegistroSuscriptores } from '../../shared/infrastructure/salida/registro-suscriptores';
import { AlertaModule } from './alerta.module';
import { AlertasService } from './application/alertas.service';
import { PurgaAlertasService } from './application/purga-alertas.service';
import { SuscriptorAlertas } from './application/suscriptor-alertas';
import { AlertaRepository } from './domain/alerta.repository';
import { LectorAlertas } from './domain/lector-alertas';
import { SqlLectorAlertas } from './infrastructure/persistence/sql-lector-alertas';
import { TypeOrmAlertaRepository } from './infrastructure/persistence/typeorm-alerta.repository';
import { AlertasController } from './presentation/alertas.controller';

/** El armado sin base; la inyección completa la cubre `app.module.spec.ts`. */
function proveedor<T extends Provider>(token: unknown): T {
  const providers = Reflect.getMetadata(
    MODULE_METADATA.PROVIDERS,
    AlertaModule,
  ) as Provider[];
  const encontrado = providers.find(
    (p) => typeof p === 'object' && 'provide' in p && p.provide === token,
  );
  if (!encontrado) throw new Error(`sin provider para ${String(token)}`);
  return encontrado as T;
}

describe('AlertaModule', () => {
  it('registra el controller y exporta solo la purga', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AlertaModule),
    ).toEqual([AlertasController]);
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, AlertaModule)).toEqual([
      PurgaAlertasService,
    ]);
  });

  it.each<[unknown, unknown]>([
    [AlertaRepository, TypeOrmAlertaRepository],
    [LectorAlertas, SqlLectorAlertas],
  ])('el puerto %p lo implementa %p', (token, clase) => {
    expect(proveedor<ClassProvider>(token).useClass).toBe(clase);
  });

  it.each<[unknown, unknown[]]>([
    [AlertasService, [AlertaRepository, LectorAlertas]],
    [SuscriptorAlertas, [AlertaRepository, LectorAlertas]],
    [PurgaAlertasService, [TransactionRunner, AlertaRepository]],
  ])('%p se arma con sus puertos', (clase, puertos) => {
    const p = proveedor<FactoryProvider>(clase);
    expect(p.inject).toEqual(puertos);
    expect(p.useFactory({}, {})).toBeInstanceOf(clase as new () => unknown);
  });

  it('onModuleInit registra el suscriptor en el outbox', () => {
    // Arrange
    const registro = new RegistroSuscriptores();
    const suscriptor = proveedor<FactoryProvider<SuscriptorAlertas>>(
      SuscriptorAlertas,
    ).useFactory({}, {}) as SuscriptorAlertas;

    // Act
    new AlertaModule(registro, suscriptor).onModuleInit();

    // Assert
    expect(registro.suscriptoresDe('SolicitudCitaRecibida')).toEqual([
      suscriptor,
    ]);
  });
});
