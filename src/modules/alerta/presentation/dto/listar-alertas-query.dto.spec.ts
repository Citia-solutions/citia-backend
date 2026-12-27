import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ListarAlertasQueryDto } from './listar-alertas-query.dto';

// Valida como el ValidationPipe global (transform + whitelist).
const validar = async (query: Record<string, unknown>) => {
  const dto = plainToInstance(ListarAlertasQueryDto, query);
  const errores = await validate(dto, { whitelist: true });
  return { dto, campos: errores.map((e) => e.property) };
};

describe('ListarAlertasQueryDto', () => {
  it('sin query: todas, 30 y sin cursor', async () => {
    const { dto, campos } = await validar({});
    expect(campos).toEqual([]);
    expect(dto.estado).toBe('todas');
    expect(dto.limite).toBe(30);
    expect(dto.cursor).toBeUndefined();
  });

  it('acepta estado, cursor y limite (llega como texto)', async () => {
    const { dto, campos } = await validar({
      estado: 'no_leidas',
      cursor: 'abc',
      limite: '100',
    });
    expect(campos).toEqual([]);
    expect(dto).toMatchObject({
      estado: 'no_leidas',
      cursor: 'abc',
      limite: 100,
    });
  });

  it.each([
    ['estado', 'leidas'],
    ['estado', ''],
    ['cursor', ''],
    ['cursor', ['a', 'b']],
    ['cursor', 'x'.repeat(201)],
    ['limite', '0'],
    ['limite', '101'],
    ['limite', '1.5'],
    ['limite', 'diez'],
    ['limite', ''],
  ])('rechaza %s = %p', async (campo, valor) => {
    expect((await validar({ [campo]: valor })).campos).toEqual([campo]);
  });
});
