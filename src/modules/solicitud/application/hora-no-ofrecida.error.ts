/**
 * El paciente pidió una hora fuera del horario de atención (ADR-18): lo cambió
 * el profesional mientras llenaba el formulario. El controller responde 409.
 */
export class HoraNoOfrecidaError extends Error {
  constructor() {
    super('Esa hora ya no está disponible. Elige otra hora.');
    this.name = 'HoraNoOfrecidaError';
  }
}
