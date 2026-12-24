import {
  formatearFechaEnZona,
  minutoDelDiaEnZona,
} from '../../../shared/domain/timezone';
import { HorarioInvalidoError } from './horario-invalido.error';

/**
 * Horario de atención de un profesional (ADR-18). Todo en hora de la clínica
 * (`APP_TZ`): son horas de reloj de pared, no instantes.
 *
 * Qué rige un día, en este orden:
 *  1. lo guardado para ESA fecha (una semana distinta a la habitual);
 *  2. el horario habitual de ese día de la semana;
 *  3. la jornada predeterminada (`JORNADA`), si el profesional no configuró
 *     nada: la misma lista de horas que se ofrecía antes de esta función.
 */

/** Un tramo de atención `[desde, hasta)`, en `HH:mm`. */
export interface Tramo {
  desde: string;
  hasta: string;
}

/** Tramos de un día, ordenados y sin cruces. Vacío = ese día no atiende. */
export type TramosDia = readonly Tramo[];

/** Los 7 días, de lunes (posición 0) a domingo (posición 6). */
export type SemanaHabitual = readonly TramosDia[];

/** Límites de la agenda (decisión del 2026-10-05). También es lo predeterminado. */
export const JORNADA: Tramo = { desde: '07:00', hasta: '22:00' };
/** Largo de una hora ofrecida y distancia entre dos inicios seguidos. */
export const DURACION_BLOQUE_MIN = 60;
/** Los tramos empiezan y terminan a la hora en punto o a la media. */
export const PASO_TRAMO_MIN = 30;
export const MAX_TRAMOS_POR_DIA = 3;
export const DIAS_SEMANA = 7;

/** De dónde sale el horario de un día. */
export type OrigenHorario = 'predeterminado' | 'habitual' | 'fecha';

export interface HorarioDia {
  tramos: TramosDia;
  origen: OrigenHorario;
}

const FORMATO_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const FORMATO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `HH:mm` → minutos desde la medianoche. */
export function aMinutos(hora: string): number {
  const partes = FORMATO_HORA.exec(hora);
  if (!partes) {
    throw new HorarioInvalidoError('Las horas deben tener el formato HH:mm');
  }
  return Number(partes[1]) * 60 + Number(partes[2]);
}

function aHora(minutos: number): string {
  const h = String(Math.floor(minutos / 60)).padStart(2, '0');
  return `${h}:${String(minutos % 60).padStart(2, '0')}`;
}

/** Posición en `SemanaHabitual` de una fecha `YYYY-MM-DD`: 0 = lunes. */
export function posicionEnSemana(fecha: string): number {
  const partes = FORMATO_FECHA.exec(fecha);
  if (!partes) {
    throw new RangeError(`Fecha inválida (se esperaba YYYY-MM-DD): "${fecha}"`);
  }
  const dia = new Date(
    Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])),
  ).getUTCDay();
  return (dia + 6) % 7;
}

/**
 * Valida los tramos de un día y los devuelve ordenados. Dos tramos pegados
 * (09:00–13:00 y 13:00–17:00) se unen en uno: así una cita que cruza las 13:00
 * no queda "fuera de horario" por cómo se escribió.
 *
 * @throws HorarioInvalidoError
 */
export function normalizarTramos(tramos: TramosDia): Tramo[] {
  if (tramos.length > MAX_TRAMOS_POR_DIA) {
    throw new HorarioInvalidoError(
      `Un día puede tener como máximo ${MAX_TRAMOS_POR_DIA} tramos`,
    );
  }
  const minimo = aMinutos(JORNADA.desde);
  const maximo = aMinutos(JORNADA.hasta);
  const enMinutos = tramos
    .map((t) => ({ desde: aMinutos(t.desde), hasta: aMinutos(t.hasta) }))
    .sort((a, b) => a.desde - b.desde);

  const unidos: { desde: number; hasta: number }[] = [];
  for (const tramo of enMinutos) {
    if (
      tramo.desde % PASO_TRAMO_MIN !== 0 ||
      tramo.hasta % PASO_TRAMO_MIN !== 0
    ) {
      throw new HorarioInvalidoError(
        'Los tramos deben empezar y terminar a la hora en punto o a la media',
      );
    }
    if (tramo.desde < minimo || tramo.hasta > maximo) {
      throw new HorarioInvalidoError(
        `El horario debe estar entre las ${JORNADA.desde} y las ${JORNADA.hasta}`,
      );
    }
    if (tramo.hasta - tramo.desde < DURACION_BLOQUE_MIN) {
      throw new HorarioInvalidoError(
        'Cada tramo debe terminar al menos una hora después de empezar',
      );
    }
    const anterior = unidos.at(-1);
    if (anterior && tramo.desde < anterior.hasta) {
      throw new HorarioInvalidoError(
        'Los tramos de un día no se pueden cruzar',
      );
    }
    if (anterior && tramo.desde === anterior.hasta) {
      anterior.hasta = tramo.hasta;
    } else {
      unidos.push({ ...tramo });
    }
  }
  return unidos.map((t) => ({ desde: aHora(t.desde), hasta: aHora(t.hasta) }));
}

/** @throws HorarioInvalidoError si no son 7 días o alguno no es válido. */
export function normalizarSemana(semana: SemanaHabitual): Tramo[][] {
  if (semana.length !== DIAS_SEMANA) {
    throw new HorarioInvalidoError('El horario habitual debe traer los 7 días');
  }
  return semana.map(normalizarTramos);
}

/**
 * Horas de inicio que se ofrecen: bloques de `DURACION_BLOQUE_MIN` completos
 * dentro de cada tramo. 11:00–17:00 → 11:00 … 16:00.
 */
export function horasOfrecidas(tramos: TramosDia): string[] {
  return tramos.flatMap((t) => {
    const horas: string[] = [];
    const hasta = aMinutos(t.hasta);
    for (
      let inicio = aMinutos(t.desde);
      inicio + DURACION_BLOQUE_MIN <= hasta;
      inicio += DURACION_BLOQUE_MIN
    ) {
      horas.push(aHora(inicio));
    }
    return horas;
  });
}

/** El horario de UN profesional, con las fechas especiales ya cargadas. */
export class HorarioAtencion {
  constructor(
    /** `null` = nunca guardó un horario habitual. */
    readonly habitual: SemanaHabitual | null,
    /** Fechas `YYYY-MM-DD` con horario propio, del rango que se consultó. */
    readonly porFecha: ReadonlyMap<string, TramosDia> = new Map(),
  ) {}

  dia(fecha: string): HorarioDia {
    const especial = this.porFecha.get(fecha);
    if (especial) return { tramos: especial, origen: 'fecha' };
    if (this.habitual) {
      return {
        tramos: this.habitual[posicionEnSemana(fecha)],
        origen: 'habitual',
      };
    }
    return { tramos: [JORNADA], origen: 'predeterminado' };
  }

  /**
   * ¿La cita `[inicio, inicio + duracionMin)` se sale del horario de su día?
   * Tiene que caber entera en un tramo. Un día predeterminado nunca avisa: sin
   * configurar nada, todo sigue como antes.
   */
  dejaFuera(inicio: Date, duracionMin: number, tz: string): boolean {
    const { tramos, origen } = this.dia(formatearFechaEnZona(inicio, tz));
    if (origen === 'predeterminado') return false;
    const desde = minutoDelDiaEnZona(inicio, tz);
    const hasta = desde + duracionMin;
    return !tramos.some(
      (t) => aMinutos(t.desde) <= desde && hasta <= aMinutos(t.hasta),
    );
  }
}
