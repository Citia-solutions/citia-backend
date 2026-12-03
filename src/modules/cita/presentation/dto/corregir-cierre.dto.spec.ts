import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CorregirCierreDto } from './corregir-cierre.dto';

const MENSAJE_DESENLACE = 'desenlace debe ser "asistio" o "no_asistio"';

const errores = async (
  body: Record<string, unknown>,
): Promise<Record<string, string[]>> => {
  const dto = plainToInstance(CorregirCierreDto, body);
  const resultado = await validate(dto, { whitelist: true });
  return Object.fromEntries(
    resultado.map((e) => [e.property, Object.values(e.constraints ?? {})]),
  );
};

describe('CorregirCierreDto (US-08)', () => {
  it.each<[string, Record<string, unknown>]>([
    ['asistio', { desenlace: 'asistio' }],
    ['no_asistio', { desenlace: 'no_asistio' }],
    ['con motivo', { desenlace: 'asistio', motivo: 'Sí vino' }],
    ['motivo de 300', { desenlace: 'no_asistio', motivo: 'x'.repeat(300) }],
  ])('acepta %s', async (_caso, body) => {
    expect(await errores(body)).toEqual({});
  });

  it.each<[string, unknown]>([
    ['ausente', undefined],
    ['ghosting', 'ghosting'],
    ['cancelada', 'cancelada'],
    ['en mayúsculas', 'ASISTIO'],
    ['vacío', ''],
    ['un número', 1],
    ['null', null],
  ])('rechaza desenlace %s con el mensaje del contrato', async (_caso, v) => {
    expect((await errores({ desenlace: v })).desenlace).toEqual([
      MENSAJE_DESENLACE,
    ]);
  });

  it('rechaza un motivo de 301 caracteres', async () => {
    const res = await errores({
      desenlace: 'asistio',
      motivo: 'x'.repeat(301),
    });
    expect(res.motivo).toHaveLength(1);
  });

  it('rechaza un motivo que no es texto', async () => {
    const res = await errores({ desenlace: 'asistio', motivo: 42 });
    expect(res.motivo).toBeDefined();
  });
});
