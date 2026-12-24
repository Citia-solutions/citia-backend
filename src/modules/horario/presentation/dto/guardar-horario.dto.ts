import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsObject,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { IsFechaCalendario } from '../../../../shared/presentation/is-fecha-calendario.decorator';
import { DIAS_SEMANA } from '../../domain/horario-atencion';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const MENSAJE_HORA = 'Las horas deben tener el formato HH:mm';

// Los DTO revisan la forma; las reglas (medias horas, cruces, tope de tramos,
// jornada) son del dominio, que las rechaza con su propio mensaje.
// `@IsObject({ each: true })`: `@ValidateNested` deja pasar un `null` en la lista.

export class TramoDto {
  @Matches(HORA, { message: MENSAJE_HORA })
  desde: string;

  @Matches(HORA, { message: MENSAJE_HORA })
  hasta: string;
}

export class DiaHabitualDto {
  /** 1 = lunes … 7 = domingo. */
  @IsInt()
  @Min(1)
  @Max(DIAS_SEMANA)
  dia: number;

  /** Vacío = ese día no atiende. */
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TramoDto)
  tramos: TramoDto[];
}

/** Cuerpo de `PUT /api/horario`: los 7 días, en cualquier orden. */
export class GuardarHorarioDto {
  @IsArray()
  @ArrayMaxSize(DIAS_SEMANA)
  @ArrayUnique((d: DiaHabitualDto) => d.dia, {
    message: 'Cada día debe venir una sola vez',
  })
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DiaHabitualDto)
  dias: DiaHabitualDto[];
}

export class DiaConFechaDto {
  @IsFechaCalendario()
  fecha: string;

  /** Vacío = ese día no atiende. */
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TramoDto)
  tramos: TramoDto[];
}

/**
 * Cuerpo de `PUT /api/horario/semanas/:lunes`: SOLO los días con horario
 * propio. Los que no vienen vuelven al habitual; `[]` = toda la semana.
 */
export class GuardarSemanaDto {
  @IsArray()
  @ArrayMaxSize(DIAS_SEMANA)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DiaConFechaDto)
  dias: DiaConFechaDto[];
}
