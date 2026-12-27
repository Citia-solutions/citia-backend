/**
 * Un hecho que escucha `SuscriptorAlertas` llegó sin un dato que necesita. El
 * despachador lo registra como `SuscriptorAlertas:EventoAlertaInvalidoError` y
 * lo reintenta hasta la carta muerta, que alerta (ADR-12 §3): es un error de
 * programación y tiene que verse.
 *
 * El mensaje nombra el campo, nunca su valor.
 */
export class EventoAlertaInvalidoError extends Error {
  constructor(
    readonly nombreEvento: string,
    readonly campo: string,
  ) {
    super(
      `El hecho ${nombreEvento} no trae "${campo}" válido; no se puede registrar la alerta`,
    );
    this.name = 'EventoAlertaInvalidoError';
  }
}
