import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import type { Entorno } from '../../shared/infrastructure/config/entorno';
import { RegistroSuscriptores } from '../../shared/infrastructure/salida/registro-suscriptores';
import { SharedModule } from '../../shared/shared.module';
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
import { AlertaOrmEntity } from './infrastructure/persistence/alerta.orm-entity';
import { DispositivoAlertaOrmEntity } from './infrastructure/persistence/dispositivo-alerta.orm-entity';
import { EnvioAlertaOrmEntity } from './infrastructure/persistence/envio-alerta.orm-entity';
import { SqlLectorAlertas } from './infrastructure/persistence/sql-lector-alertas';
import { TypeOrmAlertaRepository } from './infrastructure/persistence/typeorm-alerta.repository';
import { TypeOrmDispositivoRepository } from './infrastructure/persistence/typeorm-dispositivo.repository';
import { TypeOrmEnvioAlertaRepository } from './infrastructure/persistence/typeorm-envio-alerta.repository';
import { CanalWebPush } from './infrastructure/push/canal-web-push';
import { AcusePushController } from './presentation/acuse-push.controller';
import { AlertasController } from './presentation/alertas.controller';
import { DispositivosController } from './presentation/dispositivos.controller';

/** Sin las dos claves VAPID (o vacías), el canal queda apagado (ADR-19, A7). */
export function crearCanalPush(
  config: ConfigService<Entorno, true>,
): CanalPush {
  const publica = config.get('VAPID_CLAVE_PUBLICA', { infer: true })?.trim();
  const privada = config.get('VAPID_CLAVE_PRIVADA', { infer: true })?.trim();
  return new CanalWebPush(
    publica && privada
      ? {
          publica,
          privada,
          contacto: config.get('VAPID_CONTACTO', { infer: true }),
        }
      : null,
  );
}

/**
 * Alertas al profesional (US-05, ADR-19). Contexto local: `CLAUDE.md` de esta
 * carpeta.
 *
 * No importa módulos de negocio y ninguno lo importa (ADR-19 §8): escucha el
 * outbox y lee tablas ajenas con `SqlLectorAlertas` (ADR-17).
 */
@Module({
  imports: [
    // Registra las tres tablas para `autoLoadEntities`.
    TypeOrmModule.forFeature([
      AlertaOrmEntity,
      DispositivoAlertaOrmEntity,
      EnvioAlertaOrmEntity,
    ]),
    // TransactionRunner y RegistroSuscriptores.
    SharedModule,
  ],
  controllers: [AlertasController, DispositivosController, AcusePushController],
  providers: [
    { provide: AlertaRepository, useClass: TypeOrmAlertaRepository },
    { provide: LectorAlertas, useClass: SqlLectorAlertas },
    { provide: DispositivoRepository, useClass: TypeOrmDispositivoRepository },
    { provide: EnvioAlertaRepository, useClass: TypeOrmEnvioAlertaRepository },
    {
      provide: CanalPush,
      useFactory: crearCanalPush,
      inject: [ConfigService],
    },
    {
      provide: AlertasService,
      useFactory: (alertas: AlertaRepository, lector: LectorAlertas) =>
        new AlertasService(alertas, lector),
      inject: [AlertaRepository, LectorAlertas],
    },
    {
      provide: SuscriptorAlertas,
      useFactory: (
        alertas: AlertaRepository,
        lector: LectorAlertas,
        envios: EnvioAlertaRepository,
        canal: CanalPush,
      ) => new SuscriptorAlertas(alertas, lector, envios, canal),
      inject: [
        AlertaRepository,
        LectorAlertas,
        EnvioAlertaRepository,
        CanalPush,
      ],
    },
    {
      provide: DispositivosService,
      useFactory: (
        tx: TransactionRunner,
        dispositivos: DispositivoRepository,
        lector: LectorAlertas,
        canal: CanalPush,
      ) => new DispositivosService(tx, dispositivos, lector, canal),
      inject: [
        TransactionRunner,
        DispositivoRepository,
        LectorAlertas,
        CanalPush,
      ],
    },
    {
      provide: AcusePushService,
      useFactory: (envios: EnvioAlertaRepository) =>
        new AcusePushService(envios),
      inject: [EnvioAlertaRepository],
    },
    {
      // BARRIDO GLOBAL (ADR-12 §6): solo lo invoca el planificador.
      provide: EnviarPushService,
      useFactory: (
        tx: TransactionRunner,
        envios: EnvioAlertaRepository,
        dispositivos: DispositivoRepository,
        lector: LectorAlertas,
        canal: CanalPush,
        config: ConfigService<Entorno, true>,
      ) =>
        new EnviarPushService(tx, envios, dispositivos, lector, canal, {
          tz: config.get('APP_TZ', { infer: true }),
        }),
      inject: [
        TransactionRunner,
        EnvioAlertaRepository,
        DispositivoRepository,
        LectorAlertas,
        CanalPush,
        ConfigService,
      ],
    },
    {
      // BARRIDO GLOBAL (ADR-12 §6): solo lo invoca el planificador.
      provide: PurgaAlertasService,
      useFactory: (tx: TransactionRunner, alertas: AlertaRepository) =>
        new PurgaAlertasService(tx, alertas),
      inject: [TransactionRunner, AlertaRepository],
    },
  ],
  // Para `AlertaPlanificacionModule`; nadie más lo necesita.
  exports: [PurgaAlertasService, EnviarPushService, CanalPush],
})
export class AlertaModule implements OnModuleInit {
  constructor(
    private readonly registro: RegistroSuscriptores,
    private readonly suscriptor: SuscriptorAlertas,
  ) {}

  /** Antes de `onApplicationBootstrap`: el primer tick del despachador ya lo ve. */
  onModuleInit(): void {
    this.registro.registrar(this.suscriptor);
  }
}
