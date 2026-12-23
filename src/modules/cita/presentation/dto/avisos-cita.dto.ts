import { CitaDashboardDto } from './cita-dashboard.dto';

/**
 * Avisos informativos de una cita recién creada o movida (ADR-11 §3).
 *
 * Nunca cambian el código de estado ni son un error: la decisión sigue en el
 * profesional. `solapamientos` usa la forma de `/citas/hoy` a propósito (el
 * frontend ya sabe pintarla) y va ordenada por `inicio ASC`. Vacía = se
 * calculó y no hay choque.
 *
 * `fueraDeHorario` (ADR-18): la cita no cabe entera en el horario de atención
 * que definió su profesional. Sin horario definido es siempre `false`.
 */
export class AvisosCitaDto {
  solapamientos: CitaDashboardDto[];
  fueraDeHorario: boolean;

  constructor(partial: AvisosCitaDto) {
    Object.assign(this, partial);
  }
}
