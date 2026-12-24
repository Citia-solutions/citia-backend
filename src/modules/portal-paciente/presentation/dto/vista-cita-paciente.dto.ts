import { EstadoCita } from '../../../cita/domain/cita.entity';
import { AccionPaciente } from '../../domain/acciones-paciente';

/** La petición de otra hora abierta, como la ve el paciente. */
export interface SolicitudOtraHoraVistaDto {
  preferencia: string;
  /** ISO UTC. */
  solicitadaEn: string;
}

/** Un día del horario de atención habitual. `dia`: 1 = lunes … 7 = domingo. */
export interface DiaAtencionVistaDto {
  dia: number;
  /** `HH:mm` en la zona de la clínica. Vacío = ese día no atiende. */
  tramos: { desde: string; hasta: string }[];
}

/**
 * Lo que ve el paciente de SU cita (contrato de la Fase 3 §3.4, decisión S2).
 *
 * Lo mínimo para decidir: hora, duración, estado, quién y dónde, qué puede
 * hacer, si ya pidió otra hora, si falta su autorización y en qué horario
 * atiende el profesional (el mismo dato que publica el formulario de la
 * organización: no dice qué horas están ocupadas). **Nunca**: nombre
 * del paciente, RUT, contacto, `tipoConsulta`, ids internos (de la cita, el
 * enlace, el tenant, el profesional o la solicitud) ni el token. Si se agrega
 * un campo aquí, revisar esa lista.
 */
export class VistaCitaPacienteDto {
  /** ISO UTC. */
  inicio: string;
  /** `APP_TZ` de la clínica, p. ej. `America/Santiago`. */
  zonaHoraria: string;
  duracionMin: number;
  estado: EstadoCita;
  /** Nombre completo del profesional DUEÑO de la cita. */
  profesional: string;
  /** Nombre de la organización. */
  organizacion: string;
  accionesPermitidas: AccionPaciente[];
  solicitudOtraHora: SolicitudOtraHoraVistaDto | null;
  /**
   * US-11 (ADR-16 §8): `true` si el paciente no tiene una aceptación PROPIA
   * (formulario o enlace) de una versión que cubre; la del profesional no
   * cuenta. Es un booleano sobre la autorización, no un dato del paciente.
   * Con `true` el frontend muestra la tarjeta «Acepto», sin bloquear las
   * acciones.
   */
  terminosPendientes: boolean;
  /**
   * Semana habitual del profesional DUEÑO de la cita (ADR-18), para orientar a
   * quien pide otra hora. `null` si no la configuró. Sin las semanas
   * distintas a la habitual.
   */
  horarioAtencion: DiaAtencionVistaDto[] | null;

  constructor(partial: VistaCitaPacienteDto) {
    Object.assign(this, partial);
  }
}
