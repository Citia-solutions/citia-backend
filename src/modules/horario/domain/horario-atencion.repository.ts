import { TransactionContext } from '../../../shared/application/transaction-runner';
import { HorarioAtencion, SemanaHabitual, TramosDia } from './horario-atencion';

/** Fechas de calendario `YYYY-MM-DD`, inclusivas. `hasta: null` = sin tope. */
export interface RangoFechas {
  desde: string;
  hasta: string | null;
}

export interface HorarioDeFecha {
  fecha: string;
  /** Vacío = ese día no atiende. */
  tramos: TramosDia;
}

/**
 * Puerto de `horarios_atencion` (una fila por profesional: su semana habitual)
 * y `horarios_atencion_fechas` (una fila por fecha con horario propio).
 *
 * Guarda lo que recibe: las reglas las aplica antes el dominio
 * (`normalizarSemana`, `normalizarTramos`). Todo se filtra por `tenantId`.
 * `rango` acota solo las fechas especiales que se cargan.
 */
export abstract class HorarioAtencionRepository {
  /** Sin filas devuelve un `HorarioAtencion` sin configurar, nunca `null`. */
  abstract obtener(
    tenantId: string,
    usuarioId: string,
    rango: RangoFechas,
    tx?: TransactionContext,
  ): Promise<HorarioAtencion>;

  /**
   * Un `HorarioAtencion` por cada profesional de la organización que tenga
   * algo guardado (habitual, o una fecha dentro de `rango`). Vacío = nadie
   * configuró nada. Lo usa la vía pública, que se dirige a la organización.
   */
  abstract obtenerDeOrganizacion(
    tenantId: string,
    rango: RangoFechas,
    tx?: TransactionContext,
  ): Promise<HorarioAtencion[]>;

  /** Crea o reemplaza la semana habitual del profesional. */
  abstract guardarHabitual(
    tenantId: string,
    usuarioId: string,
    semana: SemanaHabitual,
    tx: TransactionContext,
  ): Promise<void>;

  /**
   * Deja `dias` como las ÚNICAS fechas especiales de `[desde, hasta]`: las que
   * no vienen vuelven al horario habitual. Fuera del rango no toca nada.
   */
  abstract reemplazarFechas(
    tenantId: string,
    usuarioId: string,
    rango: { desde: string; hasta: string },
    dias: readonly HorarioDeFecha[],
    tx: TransactionContext,
  ): Promise<void>;
}
