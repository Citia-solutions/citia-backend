import { Module } from '@nestjs/common';

import { AlertaModule } from './alerta.module';
import { PlanificadorAlertas } from './infrastructure/planificacion/planificador-alertas';

/**
 * Job `alertas.purga` (US-05): el "módulo hermano" de `AlertaModule`, con el
 * patrón de `SoportePlanificacionModule`. Se importa SOLO desde `AppModule`,
 * para que las e2e que cargan `AlertaModule` no levanten el job ni necesiten
 * `ScheduleModule`. Con `PLANIFICADOR_ACTIVO=false` no programa nada.
 */
@Module({
  imports: [AlertaModule],
  providers: [PlanificadorAlertas],
})
export class AlertaPlanificacionModule {}
