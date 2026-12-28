/**
 * Las claves del navegador no sirven para cifrar (ADR-19 §4). HTTP: 400. No
 * lleva los valores.
 */
export class ClavesPushInvalidasError extends Error {
  constructor() {
    super('claves no son las de una suscripción push válida');
    this.name = 'ClavesPushInvalidasError';
  }
}
