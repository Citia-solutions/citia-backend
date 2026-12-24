import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { SharedModule } from '../../shared/shared.module';
import { ITenantRepository } from '../tenant/domain/tenant.repository';
import { TenantModule } from '../tenant/tenant.module';
import { ConsultaHorarioService } from './application/consulta-horario.service';
import { HorarioAtencionService } from './application/horario-atencion.service';
import { HorarioAtencionRepository } from './domain/horario-atencion.repository';
import { LectorCitasVigentes } from './domain/lector-citas-vigentes';
import { HorarioAtencionFechaOrmEntity } from './infrastructure/persistence/horario-atencion-fecha.orm-entity';
import { HorarioAtencionOrmEntity } from './infrastructure/persistence/horario-atencion.orm-entity';
import { SqlLectorCitasVigentes } from './infrastructure/persistence/sql-lector-citas-vigentes';
import { TypeOrmHorarioAtencionRepository } from './infrastructure/persistence/typeorm-horario-atencion.repository';
import { HorarioPublicoController } from './presentation/horario-publico.controller';
import { HorarioController } from './presentation/horario.controller';

/**
 * Horario de atención del profesional (ADR-18). Contexto local: `CLAUDE.md`.
 *
 * Lo importan `cita`, `solicitud` y `portal-paciente`; él no importa ninguno
 * de ellos (lee `citas` con SQL propio, ADR-17): así no hay ciclo.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      HorarioAtencionOrmEntity,
      HorarioAtencionFechaOrmEntity,
    ]),
    // TransactionRunner: guardar y contar las citas fuera, en un solo tx.
    SharedModule,
    // La vía pública resuelve la organización por su slug.
    TenantModule,
  ],
  controllers: [HorarioController, HorarioPublicoController],
  providers: [
    {
      provide: HorarioAtencionRepository,
      useClass: TypeOrmHorarioAtencionRepository,
    },
    {
      // Solo lectura de `citas`.
      provide: LectorCitasVigentes,
      useClass: SqlLectorCitasVigentes,
    },
    {
      provide: HorarioAtencionService,
      useFactory: (
        tx: TransactionRunner,
        horarios: HorarioAtencionRepository,
        citas: LectorCitasVigentes,
        config: ConfigService,
      ) =>
        new HorarioAtencionService(
          tx,
          horarios,
          citas,
          config.get<string>('APP_TZ', 'America/Santiago'),
        ),
      inject: [
        TransactionRunner,
        HorarioAtencionRepository,
        LectorCitasVigentes,
        ConfigService,
      ],
    },
    {
      provide: ConsultaHorarioService,
      useFactory: (
        horarios: HorarioAtencionRepository,
        tenants: ITenantRepository,
        config: ConfigService,
      ) =>
        new ConsultaHorarioService(
          horarios,
          tenants,
          config.get<string>('APP_TZ', 'America/Santiago'),
        ),
      inject: [HorarioAtencionRepository, ITenantRepository, ConfigService],
    },
  ],
  exports: [ConsultaHorarioService],
})
export class HorarioModule {}
