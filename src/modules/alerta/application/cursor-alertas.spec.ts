import {
  aCursor,
  CursorAlertasInvalidoError,
  deCursor,
} from './cursor-alertas';

const ID = '5f0c0000-0000-4000-8000-00000000000a';
const POSICION = { ocurridaEn: new Date('2026-12-27T15:00:00.123Z'), id: ID };
const codificar = (texto: string) => Buffer.from(texto).toString('base64url');

describe('cursor de alertas', () => {
  it('ida y vuelta, con milisegundos y apto para una URL', () => {
    const cursor = aCursor(POSICION);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(deCursor(cursor)).toEqual(POSICION);
  });

  it.each([
    ['vacío', ''],
    ['texto cualquiera', 'hola'],
    ['con un carácter de más', `${aCursor(POSICION)}!`],
    ['sin id', codificar('2026-12-27T15:00:00.123Z')],
    ['id que no es uuid', codificar('2026-12-27T15:00:00.123Z|1')],
    ['fecha sin milisegundos', codificar(`2026-12-27T15:00:00Z|${ID}`)],
    ['fecha imposible', codificar(`2026-13-27T15:00:00.123Z|${ID}`)],
    ['día que no existe', codificar(`2026-02-30T15:00:00.123Z|${ID}`)],
    ['partes de más', codificar(`2026-12-27T15:00:00.123Z|${ID}|x`)],
  ])('%s: CursorAlertasInvalidoError', (_caso, cursor) => {
    expect(() => deCursor(cursor)).toThrow(CursorAlertasInvalidoError);
  });
});
