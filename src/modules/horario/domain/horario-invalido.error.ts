/** Un horario que no cumple las reglas de `horario-atencion.ts` (→ 400). */
export class HorarioInvalidoError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'HorarioInvalidoError';
  }
}
