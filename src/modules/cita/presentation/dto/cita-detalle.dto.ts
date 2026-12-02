import { ActorCambio } from '../../domain/cambio-cita.entity';
import { AccionCita, EstadoCita } from '../../domain/cita.entity';

// Paciente tal como lo muestra el voucher. Sin `consentimiento` ni `tenantId`:
// el voucher no los usa (US-02.08 §1). Menos campos, menos superficie.
export class CitaDetallePacienteDto {
  id: string;
  nombre: string;
  // Formateado para mostrar (12.345.678-5); en BD vive canonico. Nunca viaja
  // en la URL (ADR-09 §3 regla 5): la ruta usa el id de la cita.
  rut: string | null;
  telefono: string;
  correo: string | null;

  constructor(partial: CitaDetallePacienteDto) {
    Object.assign(this, partial);
  }
}

/**
 * Detalle de una cita para el voucher del profesional (US-02.08).
 *
 * Una sola llamada basta para pintar la tarjeta: datos de la cita, del paciente
 * y que acciones son legales en su estado actual. NO incluye `tenantId`,
 * `usuarioId` ni `consentimiento`.
 *
 * Pensado para crecer sin romperse: US-02.07 le sumara campos (peticion de
 * reagendamiento abierta, etc.) sin tocar los existentes.
 */
export class CitaDetalleDto {
  id: string;
  estado: EstadoCita;
  inicio: Date;
  // Hora derivada de `inicio` (HH:mm) en la zona de la clinica (ADR-07).
  hora: string;
  duracionMin: number;
  tipoConsulta: string;
  paciente: CitaDetallePacienteDto;
  // Calculado por la entidad con las mismas guardas que las transiciones y el
  // reloj del servidor: `asistencia` e `inasistencia` solo aparecen desde la
  // hora de inicio (US-07.01). Es una pista para la interfaz: el 409 de la
  // transicion sigue siendo el guardian real si el estado (o la hora) cambio
  // entre la lectura y el clic.
  accionesPermitidas: AccionCita[];
  // Fase 3 (G3), aditivo: quien hizo la ultima confirmacion / cancelacion
  // segun la bitacora (`'paciente' | 'profesional' | 'sistema'`).
  // `confirmadaPor` (H9, US-07.01): solo con estado confirmada, asistio o
  // no_asistio, y solo si la ultima confirmacion es POSTERIOR al ultimo
  // reagendamiento (una confirmacion de otra hora no cuenta, tampoco cuando la
  // cita paso de pendiente a asistio). `canceladaPor` solo con estado
  // cancelada. En otro caso, `null`.
  confirmadaPor: ActorCambio | null;
  canceladaPor: ActorCambio | null;
  // US-08 (DT-48), aditivo: hasta cuándo se puede corregir el cierre
  // (`primerCierre + 7 días`; se corrige mientras `ahora < corregibleHasta`).
  // Solo en `asistio`, `no_asistio` o `ghosting` con primer cierre en la
  // bitácora; si no, `null`. Viene aunque ya haya vencido: el voucher puede
  // decir "ya no se puede corregir". `corregirCierre` en `accionesPermitidas`
  // dice si todavía se puede.
  corregibleHasta: Date | null;

  constructor(partial: CitaDetalleDto) {
    Object.assign(this, partial);
  }
}
