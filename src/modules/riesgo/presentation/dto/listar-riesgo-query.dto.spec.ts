import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ListarRiesgoQueryDto } from './listar-riesgo-query.dto';

// Valida como el ValidationPipe global (transform + whitelist).
const errores = async (
  query: Record<string, unknown>,
): Promise<Record<string, string[]>> => {
  const dto = plainToInstance(ListarRiesgoQueryDto, query);
  const resultado = await validate(dto, { whitelist: true });
  return Object.fromEntries(
    resultado.map((e) => [e.property, Object.keys(e.constraints ?? {})]),
  );
};

describe('ListarRiesgoQueryDto', () => {
  it.each([
    ['2026-12-02T00:00:00-03:00', '2026-12-04T00:00:00-03:00'],
    ['2026-12-02T03:00:00Z', '2026-12-04T03:00:00.000Z'],
    ['2026-12-02T00:00:00-0300', '2026-12-04T00:00:00+00:00'],
  ])('acepta instantes con zona: %s, %s', async (desde, hasta) => {
    expect(await errores({ desde, hasta })).toEqual({});
  });

  it('rechaza cuando faltan desde y hasta', async () => {
    expect(Object.keys(await errores({})).sort()).toEqual(['desde', 'hasta']);
  });

  it.each([
    '2026-12-02T00:00:00',
    '2026-12-02',
    'hoy',
    '',
    '2026-13-02T00:00:00Z',
  ])('rechaza "%s" (sin zona o no ISO) → 400', async (valor) => {
    const resultado = await errores({
      desde: valor,
      hasta: '2026-12-04T00:00:00-03:00',
    });
    expect(Object.keys(resultado)).toEqual(['desde']);
  });
});
