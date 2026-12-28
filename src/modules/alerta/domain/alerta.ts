/**
 * Alertas al profesional (US-05, ADR-19). Una alerta es el registro de algo
 * que OCURRIÓ, no un estado: guarda ids, el tipo, la hora que tenía la cita en
 * ese momento y cuándo pasó. Nunca nombres ni textos (el nombre se lee al
 * mostrarla; el texto lo pone el frontend).
 */
export enum TipoAlerta {
  CITA_CONFIRMADA = 'cita_confirmada',
  CITA_CANCELADA = 'cita_cancelada',
  OTRA_HORA_SOLICITADA = 'otra_hora_solicitada',
  SOLICITUD_RECIBIDA = 'solicitud_recibida',
  /** Entrega 1b: la tabla ya lo admite; todavía nadie lo crea. */
  CITA_RIESGO_ALTO = 'cita_riesgo_alto',
}

/**
 * Los que además salen de la app, como notificación (ADR-19 §1), y suenan con
 * Citia a la vista. Confirmaciones y riesgo alto quedan solo en la campana.
 */
export const TIPOS_CON_AVISO: readonly TipoAlerta[] = [
  TipoAlerta.CITA_CANCELADA,
  TipoAlerta.OTRA_HORA_SOLICITADA,
  TipoAlerta.SOLICITUD_RECIBIDA,
];

/** Días que se guarda una alerta, leída o no (ADR-19 §6). */
export const RETENCION_ALERTAS_DIAS = 90;

/** Lo que se inserta: una fila por destinatario. */
export interface NuevaAlerta {
  tenantId: string;
  /** El destinatario. */
  usuarioId: string;
  tipo: TipoAlerta;
  /** Id de la fila de `eventos_salida`: con el usuario, evita duplicados. */
  eventoId: string;
  citaId: string | null;
  solicitudId: string | null;
  /** La hora de la cita cuando ocurrió el hecho. */
  inicioCita: Date | null;
  /** `ocurridoEn` del hecho: ordena el historial. */
  ocurridaEn: Date;
  /** Distinto de `null` si nace leída (la solicitud ya estaba resuelta). */
  leidaEn: Date | null;
}

export interface Alerta extends NuevaAlerta {
  id: string;
}
