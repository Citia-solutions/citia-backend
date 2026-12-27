import { Module } from '@nestjs/common';

import { AlertaModule } from './alerta.module';
import { PlanificadorAlertas } from './infrastructure/planificacion/planificador-alertas';
import { PlanificadorPush } from './infrastructure/planificacion/planificador-push';

/**
 * Jobs `alertas.purga` y `alertas.push` (US-05): el "módulo hermano" de
 * `AlertaModule`, con el patrón de `SoportePlanificacionModule`. Se importa
 * SOLO desde `AppModule`, para que las e2e que cargan `AlertaModule` no
 * levanten los jobs ni necesiten `ScheduleModule`. Con
 * `PLANIFICADOR_ACTIVO=false` no programa nada.
 */
@Module({
  imports: [AlertaModule],
  providers: [PlanificadorAlertas, PlanificadorPush],
})
export class AlertaPlanificacionModule {}
