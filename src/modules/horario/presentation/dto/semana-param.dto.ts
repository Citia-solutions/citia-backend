import { IsFechaCalendario } from '../../../../shared/presentation/is-fecha-calendario.decorator';

/** `:lunes` de `/horario/semanas/:lunes`. Que sea lunes lo revisa el servicio. */
export class SemanaParamDto {
  @IsFechaCalendario()
  lunes: string;
}
