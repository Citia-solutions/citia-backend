import { IsInstanteConZona } from '../../../../shared/presentation/is-instante-con-zona.decorator';

/**
 * Query de `GET /api/riesgo/citas?desde&hasta` (US-07.02).
 *
 * Son INSTANTES ISO 8601 con zona explícita (`Z` o `±HH:MM`), no fechas de
 * calendario: el frontend manda el rango que ya muestra (p. ej. las 00:00 de
 * hoy y de pasado mañana en la zona de la clínica). Las reglas entre ambos
 * (`hasta > desde`, máximo 8 días) viven en `ConsultarRiesgoService`.
 */
export class ListarRiesgoQueryDto {
  @IsInstanteConZona()
  desde: string;

  @IsInstanteConZona()
  hasta: string;
}
