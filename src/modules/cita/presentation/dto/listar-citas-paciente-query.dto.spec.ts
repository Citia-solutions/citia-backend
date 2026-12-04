import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import {
  ListarCitasPacienteQueryDto,
  PAGINA_MAXIMA,
} from './listar-citas-paciente-query.dto';

const MENSAJE = 'pagina debe ser un entero entre 1 y 10000';

// Transforma y valida como el ValidationPipe global (whitelist + transform):
// la query llega como texto.
const validar = async (
  query: Record<string, unknown>,
): Promise<{ dto: ListarCitasPacienteQueryDto; errores: string[] }> => {
  const dto = plainToInstance(ListarCitasPacienteQueryDto, query);
  const resultado = await validate(dto, { whitelist: true });
  return {
    dto,
    errores: resultado.flatMap((e) => Object.values(e.constraints ?? {})),
  };
};

describe('ListarCitasPacienteQueryDto (US-08, F4)', () => {
  it('el tope es 10.000', () => {
    expect(PAGINA_MAXIMA).toBe(10_000);
  });

  it('pagina ausente es válida y queda undefined (el servicio usa 1)', async () => {
    const { dto, errores } = await validar({});
    expect(errores).toEqual([]);
    expect(dto.pagina).toBeUndefined();
  });

  it.each([
    ['1', 1],
    ['2', 2],
    ['10000', 10_000],
  ])('pagina "%s" → %p (número)', async (texto, numero) => {
    const { dto, errores } = await validar({ pagina: texto });
    expect(errores).toEqual([]);
    expect(dto.pagina).toBe(numero);
  });

  it.each(['0', '-1', 'x', '1.5', '10001', ''])(
    'pagina "%s" → 400 con el mensaje',
    async (texto) => {
      const { errores } = await validar({ pagina: texto });
      expect(errores.length).toBeGreaterThan(0);
      expect(new Set(errores)).toEqual(new Set([MENSAJE]));
    },
  );
});
