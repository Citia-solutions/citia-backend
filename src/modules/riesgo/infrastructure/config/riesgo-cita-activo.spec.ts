import { ConfigService } from '@nestjs/config';

import { riesgoCitaActivo } from './riesgo-cita-activo';

const con = (valor: unknown): ConfigService =>
  ({ get: jest.fn().mockReturnValue(valor) }) as unknown as ConfigService;

describe('riesgoCitaActivo (RIESGO_CITA_ACTIVO, plan US-07.02 R8)', () => {
  it.each([
    [undefined, true],
    [true, true],
    ['true', true],
    ['1', true],
    [false, false],
    ['false', false],
    [' FALSE ', false],
    ['0', false],
  ])('%p → %p (prendido por defecto)', (valor, esperado) => {
    expect(riesgoCitaActivo(con(valor))).toBe(esperado);
  });

  it('lee la variable RIESGO_CITA_ACTIVO', () => {
    // Arrange
    const get = jest.fn().mockReturnValue(undefined);

    // Act
    riesgoCitaActivo({ get } as unknown as ConfigService);

    // Assert
    expect(get).toHaveBeenCalledWith('RIESGO_CITA_ACTIVO');
  });
});
