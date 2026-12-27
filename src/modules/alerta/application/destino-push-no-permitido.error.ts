/**
 * El `endpoint` no es de un servicio push conocido (ADR-19 §4, A4). HTTP: 400.
 * No lleva el valor: con él se le puede escribir al dispositivo.
 */
export class DestinoPushNoPermitidoError extends Error {
  constructor() {
    super('endpoint no es de un servicio de notificaciones conocido');
    this.name = 'DestinoPushNoPermitidoError';
  }
}
