/**
 * El rango de `GET /api/riesgo/citas?desde&hasta` no es aceptable: alguna
 * fecha inválida, `hasta ≤ desde` o más de 8 días (plan US-07.02 R5). El
 * controller lo traduce a 400.
 */
export class RangoRiesgoInvalidoError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'RangoRiesgoInvalidoError';
  }
}
