import { IsFechaCalendario } from '../../../../shared/presentation/is-fecha-calendario.decorator';

/**
 * `?desde&hasta`: fechas de calendario de la clínica, inclusivas. El orden y el
 * tope de días los revisa `fechasDelRango`.
 */
export class RangoHorarioQueryDto {
  @IsFechaCalendario()
  desde: string;

  @IsFechaCalendario()
  hasta: string;
}
