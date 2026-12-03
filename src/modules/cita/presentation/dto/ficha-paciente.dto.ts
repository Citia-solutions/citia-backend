/**
 * Los dos contadores de la ficha (US-08, P8; ADR-14 E10): conteos crudos de
 * los últimos 365 días. Sin porcentajes, sin "tarde", sin etiqueta.
 */
export class ContadoresFichaPacienteDto {
  // Inicio de la ventana: `ahora − 365 días`.
  desde: Date;
  // Reagendamientos pedidos por el paciente (`pedido_por = paciente`). Se
  // registra desde el 2026-10-20 (P9).
  cambiosPedidosPorPaciente: number;
  // Citas del paciente hoy en `ghosting` con inicio en la ventana.
  noConfirmoNiLlego: number;

  constructor(partial: ContadoresFichaPacienteDto) {
    Object.assign(this, partial);
  }
}

/**
 * Respuesta de `GET /pacientes/:id` (US-08): contacto y contadores. NO trae
 * `consentimiento` ni `tenantId` (DT-63 sigue abierta).
 */
export class FichaPacienteDto {
  id: string;
  nombre: string;
  // Formateado para mostrar (12.345.678-5), como el voucher.
  rut: string | null;
  telefono: string;
  correo: string | null;
  contadores: ContadoresFichaPacienteDto;

  constructor(partial: FichaPacienteDto) {
    Object.assign(this, partial);
  }
}
