import { EstadoCita } from '../../domain/cita.entity';

/** Una cita del historial del paciente (US-08): lo justo para listarla y enlazarla al voucher. */
export class CitaDePacienteDto {
  id: string;
  inicio: Date;
  // "YYYY-MM-DD" y "HH:mm" de `inicio` en la zona de la clínica (ADR-07),
  // como `CitaDashboardDto`.
  fecha: string;
  hora: string;
  duracionMin: number;
  tipoConsulta: string;
  estado: EstadoCita;

  constructor(partial: CitaDePacienteDto) {
    Object.assign(this, partial);
  }
}

/**
 * Respuesta de `GET /pacientes/:id/citas?pagina` (US-08, F4): todas las citas
 * del paciente en la clínica, de la más nueva a la más antigua, de a
 * `porPagina`. Una página fuera de rango trae `citas` vacío y el `total`.
 */
export class CitasDePacienteDto {
  citas: CitaDePacienteDto[];
  pagina: number;
  porPagina: number;
  total: number;

  constructor(partial: CitasDePacienteDto) {
    Object.assign(this, partial);
  }
}
