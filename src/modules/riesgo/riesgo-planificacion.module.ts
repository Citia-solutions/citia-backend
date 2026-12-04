import { Module } from '@nestjs/common';

import { PlanificadorRiesgo } from './infrastructure/planificacion/planificador-riesgo';
import { RiesgoModule } from './riesgo.module';

/**
 * Tarea `riesgo.evaluacion` (US-07.02, ADR-14 E5 y E8): el "módulo hermano"
 * de `RiesgoModule`, con el patrón de `CitaPlanificacionModule`. Se importa
 * SOLO desde `AppModule`, junto a `PlanificacionModule`, para que las e2e que
 * cargan `RiesgoModule` no levanten la tarea ni necesiten `ScheduleModule`.
 *
 * Necesita `SchedulerRegistry` (global, de `ScheduleModule.forRoot()` en
 * `PlanificacionModule`) y `ConfigModule` (global). Con
 * `PLANIFICADOR_ACTIVO=false` o `RIESGO_CITA_ACTIVO=false` no programa nada.
 * Sin latido (no usa `Latidos`).
 */
@Module({
  imports: [RiesgoModule],
  providers: [PlanificadorRiesgo],
})
export class RiesgoPlanificacionModule {}
