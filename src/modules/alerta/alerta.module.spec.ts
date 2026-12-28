import { ClassProvider, FactoryProvider, Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { RegistroSuscriptores } from '../../shared/infrastructure/salida/registro-suscriptores';
import { AlertaModule, crearCanalPush } from './alerta.module';
import { AcusePushService } from './application/acuse-push.service';
import { AlertasService } from './application/alertas.service';
import { DispositivosService } from './application/dispositivos.service';
import { EnviarPushService } from './application/enviar-push.service';
import { PurgaAlertasService } from './application/purga-alertas.service';
import { SuscriptorAlertas } from './application/suscriptor-alertas';
import { AlertaRepository } from './domain/alerta.repository';
import { CanalPush } from './domain/canal-push';
import { DispositivoRepository } from './domain/dispositivo.repository';
import { EnvioAlertaRepository } from './domain/envio-alerta.repository';
import { LectorAlertas } from './domain/lector-alertas';
import { SqlLectorAlertas } from './infrastructure/persistence/sql-lector-alertas';
import { TypeOrmAlertaRepository } from './infrastructure/persistence/typeorm-alerta.repository';
import { TypeOrmDispositivoRepository } from './infrastructure/persistence/typeorm-dispositivo.repository';
import { TypeOrmEnvioAlertaRepository } from './infrastructure/persistence/typeorm-envio-alerta.repository';
import { AcusePushController } from './presentation/acuse-push.controller';
import { AlertasController } from './presentation/alertas.controller';
import { DispositivosController } from './presentation/dispositivos.controller';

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
  it('registra los controllers y exporta solo lo que usan los jobs', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AlertaModule),
    ).toEqual([AlertasController, DispositivosController, AcusePushController]);
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, AlertaModule)).toEqual([
      PurgaAlertasService,
      EnviarPushService,
      CanalPush,
    ]);
  });

  it.each<[unknown, unknown]>([
    [AlertaRepository, TypeOrmAlertaRepository],
    [LectorAlertas, SqlLectorAlertas],
    [DispositivoRepository, TypeOrmDispositivoRepository],
    [EnvioAlertaRepository, TypeOrmEnvioAlertaRepository],
  ])('el puerto %p lo implementa %p', (token, clase) => {
    expect(proveedor<ClassProvider>(token).useClass).toBe(clase);
  });

  it.each<[unknown, unknown[]]>([
    [AlertasService, [AlertaRepository, LectorAlertas]],
    [
      SuscriptorAlertas,
      [AlertaRepository, LectorAlertas, EnvioAlertaRepository, CanalPush],
    ],
    [
      DispositivosService,
      [TransactionRunner, DispositivoRepository, LectorAlertas, CanalPush],
    ],
    [AcusePushService, [EnvioAlertaRepository]],
    [
      EnviarPushService,
      [
        TransactionRunner,
        EnvioAlertaRepository,
        DispositivoRepository,
        LectorAlertas,
        CanalPush,
        ConfigService,
      ],
    ],
    [PurgaAlertasService, [TransactionRunner, AlertaRepository]],
  ])('%p se arma con sus puertos', (clase, puertos) => {
    const p = proveedor<FactoryProvider>(clase);
    expect(p.inject).toEqual(puertos);
    const falsos = puertos.map(() => ({ get: () => 'America/Santiago' }));
    expect(p.useFactory(...falsos)).toBeInstanceOf(clase as new () => unknown);
  });

  describe('CanalPush', () => {
    const canalCon = (valores: Record<string, string | undefined>) =>
      crearCanalPush({
        get: (clave: string) => valores[clave],
      } as unknown as Parameters<typeof crearCanalPush>[0]);

    it('sin claves VAPID, o vacías, queda apagado y no lanza', () => {
      expect(canalCon({}).clavePublica).toBeNull();
      // Un valor vacío del entorno llega sin tocar por `process.env`.
      expect(
        canalCon({ VAPID_CLAVE_PUBLICA: ' ', VAPID_CLAVE_PRIVADA: '' })
          .clavePublica,
      ).toBeNull();
    });

    it('con las dos, expone la pública', () => {
      expect(
        canalCon({
          VAPID_CLAVE_PUBLICA: 'publica',
          VAPID_CLAVE_PRIVADA: 'privada',
          VAPID_CONTACTO: 'https://citiahealth.cl',
        }).clavePublica,
      ).toBe('publica');
    });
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
