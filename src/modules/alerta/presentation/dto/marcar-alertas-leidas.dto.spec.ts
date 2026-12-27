import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { MarcarAlertasLeidasDto } from './marcar-alertas-leidas.dto';

const ID = '5f0c0000-0000-4000-8000-00000000000a';
const HASTA = '2026-12-27T12:00:00-03:00';

// Valida como el ValidationPipe global (transform + whitelist).
const camposConError = async (cuerpo: Record<string, unknown>) =>
  (
    await validate(plainToInstance(MarcarAlertasLeidasDto, cuerpo), {
      whitelist: true,
    })
  ).map((e) => e.property);

describe('MarcarAlertasLeidasDto', () => {
  it.each([
    ['ids', { ids: [ID] }],
    ['100 ids', { ids: Array.from({ length: 100 }, () => ID) }],
    ['hasta con desfase', { hasta: HASTA }],
    ['hasta en Z con milisegundos', { hasta: '2026-12-27T15:00:00.123Z' }],
  ])('acepta %s', async (_caso, cuerpo) => {
    expect(await camposConError(cuerpo)).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['ninguno', {}, ['ids']],
    ['los dos', { ids: [ID], hasta: HASTA }, ['ids']],
    ['hasta e ids nulo', { ids: null, hasta: HASTA }, ['ids']],
    ['ids vacío', { ids: [] }, ['ids']],
    ['101 ids', { ids: Array.from({ length: 101 }, () => ID) }, ['ids']],
    ['un id que no es uuid', { ids: [ID, '1'] }, ['ids']],
    ['ids que no es lista', { ids: ID }, ['ids']],
    ['hasta nulo', { hasta: null }, ['hasta']],
    ['hasta sin zona', { hasta: '2026-12-27T12:00:00' }, ['hasta']],
    ['hasta que no es fecha', { hasta: 'ayer' }, ['hasta']],
    // ISO 8601 para el validador, pero `Date` no lo sabe leer.
    ['hasta por semana', { hasta: '2026-W01-1T12:00:00Z' }, ['hasta']],
  ])('rechaza %s', async (_caso, cuerpo, esperado) => {
    expect(await camposConError(cuerpo)).toEqual(esperado);
  });
});
