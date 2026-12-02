import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TransactionRunner } from '../../shared/application/transaction-runner';
import { SharedModule } from '../../shared/shared.module';
import { ConsultarRiesgoService } from './application/consultar-riesgo.service';
import { RegistrarEvaluacionesService } from './application/registrar-evaluaciones.service';
import { CandadoTarea } from './domain/candado-tarea';
import { EvaluacionesRiesgoRepository } from './domain/evaluaciones-riesgo.repository';
import { LectorSenales } from './domain/lector-senales';
import { riesgoCitaActivo } from './infrastructure/config/riesgo-cita-activo';
import { EvaluacionRiesgoOrmEntity } from './infrastructure/persistence/evaluacion-riesgo.orm-entity';
import { PgCandadoTarea } from './infrastructure/persistence/pg-candado-tarea';
import { SqlLectorSenales } from './infrastructure/persistence/sql-lector-senales';
import { TypeOrmEvaluacionesRiesgoRepository } from './infrastructure/persistence/typeorm-evaluaciones-riesgo.repository';
import { RiesgoController } from './presentation/riesgo.controller';

/**
 * Riesgo de la cita (US-07.02, ADR-14 enmienda E8): `GET /api/riesgo/citas`
 * y la foto de la tarea `riesgo.evaluacion`.
 *
 * - **No importa `paciente`** (ni `CitaModule` ni `RecordatorioModule`): lee
 *   `citas`, `cambios_cita`, `recordatorios` y `enlaces_cita` con su propio
 *   SQL de solo lectura (`SqlLectorSenales`, ADR-17). **Nadie importa
 *   `riesgo`**, salvo su módulo hermano de planificación.
 * - `JwtAuthGuard` sin importar `AuthModule` (como `tenant`).
 * - `RIESGO_CITA_ACTIVO` (prendido por defecto) se lee al arrancar: apagado,
 *   la ruta responde `{ activo: false, citas: [] }` y queda un `warn`.
 */
@Module({
  imports: [
    // Registra `evaluaciones_riesgo` para `autoLoadEntities`. El repositorio
    // escribe con SQL sobre el EntityManager del tx; no la inyecta.
    TypeOrmModule.forFeature([EvaluacionRiesgoOrmEntity]),
    // TransactionRunner: la foto corre en una transacción con el candado.
    SharedModule,
  ],
  controllers: [RiesgoController],
  providers: [
    {
      // Solo lectura de tablas ajenas (ADR-17); nunca datos de la persona.
      provide: LectorSenales,
      useClass: SqlLectorSenales,
    },
    {
      // Solo inserción (sin UPDATE ni DELETE).
      provide: EvaluacionesRiesgoRepository,
      useClass: TypeOrmEvaluacionesRiesgoRepository,
    },
    {
      // pg_try_advisory_xact_lock(hashtext(clave)): exclusión entre réplicas.
      provide: CandadoTarea,
      useClass: PgCandadoTarea,
    },
    {
      // Caso de uso sin Nest (ADR-02): se arma con fábrica.
      provide: ConsultarRiesgoService,
      useFactory: (lector: LectorSenales, config: ConfigService) => {
        const activo = riesgoCitaActivo(config);
        if (!activo) {
          new Logger('RiesgoModule').warn({
            evento: 'riesgo.desactivado',
            msg: 'RIESGO_CITA_ACTIVO=false: GET /api/riesgo/citas responde activo: false y la foto del riesgo no se programa',
          });
        }
        return new ConsultarRiesgoService(lector, activo);
      },
      inject: [LectorSenales, ConfigService],
    },
    {
      // El tick de `riesgo.evaluacion`. Lo agenda el planificador del módulo
      // hermano (`riesgo-planificacion.module.ts`), no este módulo.
      provide: RegistrarEvaluacionesService,
      useFactory: (
        tx: TransactionRunner,
        candado: CandadoTarea,
        lector: LectorSenales,
        evaluaciones: EvaluacionesRiesgoRepository,
      ) => new RegistrarEvaluacionesService(tx, candado, lector, evaluaciones),
      inject: [
        TransactionRunner,
        CandadoTarea,
        LectorSenales,
        EvaluacionesRiesgoRepository,
      ],
    },
  ],
  // Solo para el módulo hermano de planificación.
  exports: [RegistrarEvaluacionesService],
})
export class RiesgoModule {}
