import { EstadoRecordatorio } from '../../recordatorio/domain/recordatorio.entity';

/**
 * Estado de un recordatorio tal como lo guarda `recordatorios.estado`
 * (`programado`, `enviado`, `entregado`, `fallido`, `cancelado`, `omitido`).
 * Es la unión de los VALORES del enum de `recordatorio/domain` (ADR-14 E8: el
 * compilador ve esa parte de la dependencia), así que una regla puede
 * compararlo con un literal sin castear.
 */
export type EstadoRecordatorioLeido = `${EstadoRecordatorio}`;

/** Un recordatorio de la hora vigente de la cita (plan US-07.02, "Señales"). */
export interface RecordatorioLeido {
  estado: EstadoRecordatorioLeido;
  /** Código de `MotivoRecordatorio`, o `null` si el estado no lleva motivo. */
  motivo: string | null;
  /** Cuándo el proveedor confirmó la entrega (webhook), o `null`. */
  entregadoEn: Date | null;
}

/**
 * Lo que la evaluación del riesgo necesita de UNA cita (US-07.02, ADR-14 E4).
 *
 * Solo señales de la cita: **no hay** id ni datos de la persona atendida
 * (ADR-14 decisión 7 y E3), ni el tipo de consulta. Lo arma el lector SQL
 * (`LectorSenales`) en una consulta.
 */
export interface SenalesCita {
  citaId: string;
  tenantId: string;
  /** El profesional dueño de la cita. */
  usuarioId: string;
  inicio: Date;
  /**
   * `citas.estado` como texto. El lector solo devuelve `pendiente` y
   * `confirmada`; cualquier otro valor la evaluación lo trata como "no aplica".
   */
  estado: string;
  /**
   * `ocurrido_en` del ÚLTIMO cambio `creada` o `reagendada` de la cita; si no
   * hay ninguno (citas anteriores a la bitácora), `citas.creado_en`.
   */
  reservadaEn: Date;
  /** Cambios `reagendada` con `pedido_por = 'paciente'` (vacío = profesional). */
  reagendamientosPedidosPorPaciente: number;
  /**
   * Los recordatorios con `inicio_cita = citas.inicio` (la hora vigente), de
   * cualquier estado, ordenados por `programado_para` e `id`. Los de una hora
   * anterior (antes de reagendar) no vienen.
   */
  recordatoriosHoraVigente: RecordatorioLeido[];
  /**
   * `max(primera_apertura_en)` entre TODAS las versiones del enlace de la cita
   * (`null` si ninguna se abrió). Que la apertura sea posterior a
   * `reservadaEn` lo decide la regla, no el lector.
   */
  ultimaAperturaEn: Date | null;
}
