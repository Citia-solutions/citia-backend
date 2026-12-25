import {
  OrigenHorario,
  SemanaHabitual,
  Tramo,
  TramosDia,
} from '../../domain/horario-atencion';

/** Un día de la semana habitual. `dia`: 1 = lunes … 7 = domingo. */
export interface DiaHabitualVistaDto {
  dia: number;
  tramos: Tramo[];
}

export interface DiaHorarioDto {
  fecha: string;
  tramos: Tramo[];
  origen: OrigenHorario;
}

export interface DiaHorarioConHorasDto extends DiaHorarioDto {
  /** Horas de inicio que se ofrecen ese día. */
  horas: string[];
}

/** `GET` y `PUT /api/horario`. */
export interface HorarioHabitualDto {
  /** `false` = nunca guardó: `dias` es la jornada predeterminada. */
  configurado: boolean;
  dias: DiaHabitualVistaDto[];
}

/** `GET` y `PUT /api/horario/semanas/:lunes`. */
export interface HorarioSemanaDto {
  lunes: string;
  dias: DiaHorarioDto[];
}

/** `POST /api/horario/semanas/:lunes/copiar`: las fechas que cambiaron. */
export interface CopiaSemanaDto {
  desde: string;
  hasta: string;
}

/** `GET /api/horario/dias`. */
export interface HorarioDiasDto {
  dias: DiaHorarioConHorasDto[];
}

/** `GET /api/publico/:tenantSlug/horario`: solo horas, nunca de quién son. */
export interface HorarioPublicoDto {
  dias: { fecha: string; horas: string[] }[];
}

/** Lo que agregan los `PUT` y la copia: citas vigentes futuras fuera del horario guardado. */
export interface CitasFueraDto {
  citasFuera: number;
}

export function aTramosDto(tramos: TramosDia): Tramo[] {
  return tramos.map(({ desde, hasta }) => ({ desde, hasta }));
}

export function aDiasHabituales(semana: SemanaHabitual): DiaHabitualVistaDto[] {
  return semana.map((tramos, i) => ({
    dia: i + 1,
    tramos: aTramosDto(tramos),
  }));
}
