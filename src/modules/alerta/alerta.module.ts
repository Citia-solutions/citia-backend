import { Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { RegistroSuscriptores } from '../../shared/infrastructure/salida/registro-suscriptores';
import { SharedModule } from '../../shared/shared.module';
import { AlertasService } from './application/alertas.service';
import { PurgaAlertasService } from './application/purga-alertas.service';
import { SuscriptorAlertas } from './application/suscriptor-alertas';
import { AlertaRepository } from './domain/alerta.repository';
import { LectorAlertas } from './domain/lector-alertas';
import { AlertaOrmEntity } from './infrastructure/persistence/alerta.orm-entity';
import { SqlLectorAlertas } from './infrastructure/persistence/sql-lector-alertas';
import { TypeOrmAlertaRepository } from './infrastructure/persistence/typeorm-alerta.repository';
import { AlertasController } from './presentation/alertas.controller';

/**
 * Alertas al profesional (US-05, ADR-19). Contexto local: `CLAUDE.md` de esta
 * carpeta.
 *
 * No importa módulos de negocio y ninguno lo importa (ADR-19 §8): escucha el
 * outbox y lee tablas ajenas con `SqlLectorAlertas` (ADR-17).
 */
@Module({
  imports: [
    // Registra `alertas` para `autoLoadEntities`.
    TypeOrmModule.forFeature([AlertaOrmEntity]),
    // TransactionRunner y RegistroSuscriptores.
    SharedModule,
  ],
  controllers: [AlertasController],
  providers: [
    { provide: AlertaRepository, useClass: TypeOrmAlertaRepository },
    { provide: LectorAlertas, useClass: SqlLectorAlertas },
    {
      provide: AlertasService,
      useFactory: (alertas: AlertaRepository, lector: LectorAlertas) =>
        new AlertasService(alertas, lector),
      inject: [AlertaRepository, LectorAlertas],
    },
    {
      provide: SuscriptorAlertas,
      useFactory: (alertas: AlertaRepository, lector: LectorAlertas) =>
        new SuscriptorAlertas(alertas, lector),
      inject: [AlertaRepository, LectorAlertas],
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
  exports: [PurgaAlertasService],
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
