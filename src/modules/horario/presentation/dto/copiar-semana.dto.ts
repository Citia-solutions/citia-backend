import { IsFechaCalendario } from '../../../../shared/presentation/is-fecha-calendario.decorator';

/** Cuerpo de `POST /api/horario/semanas/:lunes/copiar`. */
export class CopiarSemanaDto {
  /** Último día que cambia, inclusive. Los límites los revisa el servicio. */
  @IsFechaCalendario()
  hasta: string;
}
