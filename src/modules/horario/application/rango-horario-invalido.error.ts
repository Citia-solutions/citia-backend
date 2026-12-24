/** Un rango de consulta al revés o demasiado largo (→ 400). */
export class RangoHorarioInvalidoError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'RangoHorarioInvalidoError';
  }
}
