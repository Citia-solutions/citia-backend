import { TransactionContext } from '../../../shared/application/transaction-runner';
import { EstadoCita } from './cita.entity';

/**
 * "Últimos 12 meses" de la ficha del paciente (US-08, F3) = los últimos 365
 * días: `desde = ahora − VENTANA_HISTORIAL_MS`. Lo calcula quien llama (el
 * caso de uso, con su reloj); el adaptador no lee relojes.
 */
export const VENTANA_HISTORIAL_MS = 365 * 24 * 3_600_000;

/**
 * Los dos contadores de la ficha (US-08, P8). Son conteos crudos: sin
 * porcentajes, sin "tarde", sin etiqueta (ADR-14 E10). No los lee ningún
 * cálculo de riesgo.
 */
export interface ContadoresHistorialPaciente {
  /**
   * Cambios de hora PEDIDOS por el paciente: filas `reagendada` de la
   * bitácora con `pedido_por = 'paciente'` y `ocurrido_en >= desde`, de las
   * citas del paciente en el tenant. `pedido_por` vacío (= del profesional,
   * H12) no cuenta. El dato existe desde el 2026-10-20 (P9).
   */
  cambiosPedidosPorPaciente: number;
  /**
   * Citas del paciente en el tenant con estado ACTUAL `ghosting` y
   * `desde <= inicio <= ahora` (una corregida a `asistio` ya no cuenta; un
   * `no_asistio` tampoco).
   */
  noConfirmoNiLlego: number;
}

/** Una cita del historial del paciente: lo justo para listarla y enlazarla. */
export interface CitaDePaciente {
  id: string;
  inicio: Date;
  duracionMin: number;
  tipoConsulta: string;
  estado: EstadoCita;
}

/** Ventana de una página: `offset` filas saltadas, a lo más `limite`. */
export interface PaginacionHistorial {
  /** Entero ≥ 0. */
  offset: number;
  /** Entero ≥ 1. */
  limite: number;
}

/** Una página del historial y el total de citas del paciente en el tenant. */
export interface PaginaCitasDePaciente {
  items: CitaDePaciente[];
  /** Todas las citas del paciente en el tenant (no solo las de la página). */
  total: number;
}

/**
 * Puerto de SOLO LECTURA de la ficha del paciente (US-08, F2). Lee solo
 * tablas de `cita` (`citas` y `cambios_cita`), nunca tablas ajenas. Sin
 * bloqueos. El filtro por `tenantId` es requisito de seguridad: un paciente
 * de otra clínica (o inexistente) da contadores en cero y ninguna cita; la
 * existencia del paciente la comprueba quien llama (404).
 */
export abstract class LectorHistorialPaciente {
  /**
   * Los dos contadores entre `desde` y `ahora` (ver
   * `ContadoresHistorialPaciente`).
   *
   * @throws RangeError si `desde` o `ahora` no son fechas válidas.
   */
  abstract contadores(
    pacienteId: string,
    tenantId: string,
    desde: Date,
    ahora: Date,
    tx?: TransactionContext,
  ): Promise<ContadoresHistorialPaciente>;

  /**
   * TODAS las citas del paciente en el tenant (pasadas y futuras, de
   * cualquier estado), de la más nueva a la más antigua (`inicio DESC`; a
   * igual inicio, `id DESC`), paginadas. Una página fuera de rango trae
   * `items` vacío y el `total` igual.
   *
   * @throws RangeError si `offset` no es un entero ≥ 0 o `limite` no es un
   *   entero ≥ 1.
   */
  abstract citas(
    pacienteId: string,
    tenantId: string,
    paginacion: PaginacionHistorial,
    tx?: TransactionContext,
  ): Promise<PaginaCitasDePaciente>;
}
