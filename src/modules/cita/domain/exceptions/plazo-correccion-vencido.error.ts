/**
 * Error de dominio (US-08, DT-48; ADR-14 E9): se intentó corregir el cierre
 * de una cita cuando ya pasaron 7 días desde su PRIMER cierre.
 *
 * La petición está bien formada y la cita existe: en este momento no admite
 * la operación. El controller lo traduce a **409** con este mensaje fijo (lo
 * muestra el voucher). Sin ids, fechas ni datos del paciente.
 */
export const MENSAJE_PLAZO_CORRECCION_VENCIDO =
  'El cierre ya no se puede corregir: pasaron 7 días';

export class PlazoCorreccionVencidoError extends Error {
  constructor() {
    super(MENSAJE_PLAZO_CORRECCION_VENCIDO);
    this.name = 'PlazoCorreccionVencidoError';
  }
}
