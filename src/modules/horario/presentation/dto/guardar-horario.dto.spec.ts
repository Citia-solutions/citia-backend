import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CopiarSemanaDto } from './copiar-semana.dto';
import { GuardarHorarioDto, GuardarSemanaDto } from './guardar-horario.dto';
import { RangoHorarioQueryDto } from './rango-horario-query.dto';
import { SemanaParamDto } from './semana-param.dto';

// Como el ValidationPipe (whitelist + transform).
const esValido = async (
  clase: new () => object,
  cuerpo: unknown,
): Promise<boolean> =>
  (
    await validate(plainToInstance(clase, cuerpo), {
      whitelist: true,
    })
  ).length === 0;

const TRAMO = { desde: '09:00', hasta: '13:00' };

describe('GuardarHorarioDto', () => {
  const semana = Array.from({ length: 7 }, (_, i) => ({
    dia: i + 1,
    tramos: [TRAMO],
  }));

  it('acepta los 7 días, también sin tramos', async () => {
    expect(await esValido(GuardarHorarioDto, { dias: semana })).toBe(true);
    expect(
      await esValido(GuardarHorarioDto, {
        dias: semana.map((d) => ({ ...d, tramos: [] })),
      }),
    ).toBe(true);
  });

  it.each([
    ['sin dias', {}],
    ['dias que no es lista', { dias: 'lunes' }],
    ['un día nulo', { dias: [null] }],
    ['un día que es una lista', { dias: [[]] }],
    ['día 0', { dias: [{ dia: 0, tramos: [] }] }],
    ['día 8', { dias: [{ dia: 8, tramos: [] }] }],
    ['día en texto', { dias: [{ dia: '1', tramos: [] }] }],
    [
      'un día repetido',
      {
        dias: [
          { dia: 1, tramos: [] },
          { dia: 1, tramos: [] },
        ],
      },
    ],
    ['sin tramos', { dias: [{ dia: 1 }] }],
    ['un tramo nulo', { dias: [{ dia: 1, tramos: [null] }] }],
    ['tramo sin hasta', { dias: [{ dia: 1, tramos: [{ desde: '09:00' }] }] }],
    [
      'hora mal escrita',
      { dias: [{ dia: 1, tramos: [{ desde: '9:00', hasta: '24:00' }] }] },
    ],
  ])('rechaza %s', async (_caso, cuerpo) => {
    expect(await esValido(GuardarHorarioDto, cuerpo)).toBe(false);
  });
});

describe('GuardarSemanaDto', () => {
  it('acepta la lista vacía y días con fecha', async () => {
    expect(await esValido(GuardarSemanaDto, { dias: [] })).toBe(true);
    expect(
      await esValido(GuardarSemanaDto, {
        dias: [{ fecha: '2026-09-17', tramos: [TRAMO] }],
      }),
    ).toBe(true);
  });

  it.each([
    ['sin dias', {}],
    ['un día nulo', { dias: [null] }],
    [
      'una fecha que no existe',
      { dias: [{ fecha: '2026-02-30', tramos: [] }] },
    ],
    ['un tramo nulo', { dias: [{ fecha: '2026-09-17', tramos: [null] }] }],
  ])('rechaza %s', async (_caso, cuerpo) => {
    expect(await esValido(GuardarSemanaDto, cuerpo)).toBe(false);
  });
});

describe('fechas de la ruta y de la consulta', () => {
  it('acepta fechas reales', async () => {
    expect(await esValido(SemanaParamDto, { lunes: '2026-09-14' })).toBe(true);
    expect(await esValido(CopiarSemanaDto, { hasta: '2026-09-30' })).toBe(true);
    expect(
      await esValido(RangoHorarioQueryDto, {
        desde: '2028-02-29',
        hasta: '2028-03-01',
      }),
    ).toBe(true);
  });

  // `0000-01-01` es ISO válida, pero PostgreSQL la rechaza (sería un 500).
  it.each([
    '2026-02-30',
    '2026-9-14',
    '0000-01-01',
    '2026-09-14T00:00:00Z',
    '',
  ])('rechaza %p', async (fecha) => {
    expect(await esValido(SemanaParamDto, { lunes: fecha })).toBe(false);
    expect(await esValido(CopiarSemanaDto, { hasta: fecha })).toBe(false);
    expect(
      await esValido(RangoHorarioQueryDto, {
        desde: fecha,
        hasta: '2026-09-14',
      }),
    ).toBe(false);
  });

  it('rechaza un parámetro repetido o ausente', async () => {
    expect(
      await esValido(RangoHorarioQueryDto, {
        desde: ['2026-09-14', '2026-09-15'],
        hasta: '2026-09-16',
      }),
    ).toBe(false);
    expect(await esValido(RangoHorarioQueryDto, { desde: '2026-09-14' })).toBe(
      false,
    );
  });
});
