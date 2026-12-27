import { TransactionContext } from '../../../shared/application/transaction-runner';
import { Alerta, NuevaAlerta } from './alerta';

/** El dueño de las alertas; sale SIEMPRE del token, nunca de la petición. */
export interface Destinatario {
  tenantId: string;
  usuarioId: string;
}

/** Posición en el historial: la última alerta de la página anterior. */
export interface PosicionAlerta {
  ocurridaEn: Date;
  id: string;
}

export interface FiltroAlertas {
  soloNoLeidas: boolean;
  /** Trae las que van DESPUÉS de esta en el historial (más antiguas). */
  despuesDe: PosicionAlerta | null;
  limite: number;
}

export interface ResumenAlertas {
  noLeidas: number;
  /** `ocurridaEn` de la alerta más reciente, leída o no; `null` sin alertas. */
  ultimaEn: Date | null;
  /**
   * `ocurridaEn` de la más reciente SIN LEER de `TIPOS_CON_AVISO`; `null` si no
   * hay. Es lo que mira el frontend para sonar.
   */
  ultimoAvisoEn: Date | null;
}

/** Puerto de la tabla `alertas` (ADR-19). */
export abstract class AlertaRepository {
  /**
   * Inserta las alertas; las que ya existen se ignoran sin error (mismo
   * usuario y evento, o la misma cita y hora en riesgo alto). Devuelve los ids
   * de las que creó en esta llamada. `tx` obligatorio: es la transacción del despachador del outbox.
   */
  abstract crear(
    alertas: readonly NuevaAlerta[],
    tx: TransactionContext,
  ): Promise<string[]>;

  /** Orden: `ocurridaEn` descendente y, a igualdad, `id` descendente. */
  abstract listar(de: Destinatario, filtro: FiltroAlertas): Promise<Alerta[]>;

  abstract resumen(de: Destinatario): Promise<ResumenAlertas>;

  /**
   * Marca como leídas las no leídas de esa lista. Un id de otro usuario o que
   * no existe se ignora. No cambia la fecha de las ya leídas.
   */
  abstract marcarLeidas(
    de: Destinatario,
    ids: readonly string[],
    en: Date,
  ): Promise<void>;

  /** Marca las no leídas con `ocurridaEn <= hasta`. */
  abstract marcarLeidasHasta(
    de: Destinatario,
    hasta: Date,
    en: Date,
  ): Promise<void>;

  /**
   * Marca leídas las alertas de una solicitud ya resuelta, las de TODOS los
   * destinatarios de la organización (ADR-19 §3). `tx` obligatorio.
   */
  abstract marcarLeidasPorSolicitud(
    tenantId: string,
    solicitudId: string,
    en: Date,
    tx: TransactionContext,
  ): Promise<void>;

  // BARRIDO GLOBAL (ADR-12 §6): solo lo invoca el job `alertas.purga`.
  /**
   * Borra las creadas antes de `limite`. Toma un candado de transacción: si
   * otra réplica está purgando, `ejecutada: false` y no borra nada.
   */
  abstract purgar(
    limite: Date,
    tx: TransactionContext,
  ): Promise<{ ejecutada: boolean; borradas: number }>;
}
