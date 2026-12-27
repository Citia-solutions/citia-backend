import { PosicionAlerta } from '../domain/alerta.repository';

/** El cursor de `GET /alertas` no salió de esta API (→ 400). */
export class CursorAlertasInvalidoError extends Error {
  constructor() {
    super('El cursor no es válido');
    this.name = 'CursorAlertasInvalidoError';
  }
}

const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Cursor opaco: base64url de `ocurridaEn|id`. Los milisegundos alcanzan:
 * `ocurridaEn` viene de un `Date` (el `ocurridoEn` del hecho), así que la
 * columna no guarda microsegundos.
 */
export function aCursor({ ocurridaEn, id }: PosicionAlerta): string {
  return Buffer.from(`${ocurridaEn.toISOString()}|${id}`).toString('base64url');
}

/** @throws CursorAlertasInvalidoError si no es exactamente lo que arma `aCursor`. */
export function deCursor(cursor: string): PosicionAlerta {
  const [instante, id, ...resto] = Buffer.from(cursor, 'base64url')
    .toString('utf8')
    .split('|');
  if (
    resto.length > 0 ||
    !INSTANTE.test(instante) ||
    id === undefined ||
    !UUID.test(id)
  ) {
    throw new CursorAlertasInvalidoError();
  }
  const posicion = { ocurridaEn: new Date(instante), id };
  // `Buffer.from` y `Date` son tolerantes: se exige la ida y vuelta exacta.
  if (
    Number.isNaN(posicion.ocurridaEn.getTime()) ||
    aCursor(posicion) !== cursor
  ) {
    throw new CursorAlertasInvalidoError();
  }
  return posicion;
}
