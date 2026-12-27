/** Sin claves VAPID no se activan dispositivos (ADR-19, A7). HTTP: 409. */
export class PushApagadoError extends Error {
  constructor() {
    super('Las notificaciones no están disponibles por ahora');
    this.name = 'PushApagadoError';
  }
}
