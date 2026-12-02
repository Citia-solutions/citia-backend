import { MotivoRecordatorio } from '../../recordatorio/domain/recordatorio.entity';
import type { MotivoRiesgo } from './regla-riesgo';

export const HORA_MS = 60 * 60 * 1000;
export const DIA_MS = 24 * HORA_MS;

/** Un código de `MotivoRecordatorio` (el compilador vigila que exista). */
export type MotivoRecordatorioLeido = `${MotivoRecordatorio}`;

/**
 * Pesos, umbrales y plazos del riesgo de la cita (US-07.02, ADR-14 §5.b y
 * enmienda E4). **Un solo lugar**: calibrar (ADR-14 §5.f) es cambiar un valor
 * aquí y su `version`, sin migración. Cambiar QUÉ datos entran exige un ADR.
 *
 * Todos los plazos son milisegundos entre instantes (no días del calendario):
 * un cambio de hora no mueve los bordes (E4).
 */
export interface ParametrosRiesgo {
  /** Se guarda en cada foto (`evaluaciones_riesgo.version_parametros`, ≤ 20). */
  readonly version: string;
  /** Puntos de cada motivo (uno por regla). */
  readonly pesos: Readonly<Record<MotivoRiesgo, number>>;
  /** `puntos ≤ bajoHasta` → bajo; `puntos ≥ altoDesde` → alto; si no, medio. */
  readonly umbrales: { readonly bajoHasta: number; readonly altoDesde: number };
  /** `inicio − reservadaEn` MAYOR que esto suma (14 días exactos no). */
  readonly reservaLejanaMs: number;
  /** Reagendamientos pedidos por el paciente desde los que suma. */
  readonly reagendamientosMinimos: number;
  /** Desde la primera entrega del recordatorio (a las 12 h exactas suma). */
  readonly sinAbrirTrasEntregaMs: number;
  /** `inicio − ahora` menor o igual que esto suma (a las 3 h exactas suma). */
  readonly sinConfirmarAntesMs: number;
  /** Ventana hacia adelante del barrido de la foto (tarea `riesgo.evaluacion`). */
  readonly ventanaBarridoMs: number;
  /**
   * Fallas del recordatorio que suman (ADR-14 E4), por estado. Un motivo
   * fuera de estas listas no es falla (`creada_tarde`, `fusionado`,
   * `sin_consentimiento`, cualquier `cancelado`).
   */
  readonly motivosFalla: {
    readonly fallido: readonly MotivoRecordatorioLeido[];
    readonly omitido: readonly MotivoRecordatorioLeido[];
  };
}

export const PARAMETROS_RIESGO: ParametrosRiesgo = {
  version: '2026-12-02',
  pesos: {
    reserva_lejana: 1,
    reagendada_por_paciente: 1,
    recordatorio_no_entregado: 3,
    enlace_sin_abrir: 1,
    sin_confirmar: 1,
    confirmada: -4,
  },
  umbrales: { bajoHasta: 0, altoDesde: 4 },
  reservaLejanaMs: 14 * DIA_MS,
  reagendamientosMinimos: 2,
  sinAbrirTrasEntregaMs: 12 * HORA_MS,
  sinConfirmarAntesMs: 3 * HORA_MS,
  ventanaBarridoMs: 7 * DIA_MS,
  motivosFalla: {
    fallido: [
      'correo_invalido',
      'rechazado',
      'vencido',
      'cuota_agotada',
      'rebote',
    ],
    omitido: ['sin_correo', 'correo_suprimido', 'limite_tenant'],
  },
};
