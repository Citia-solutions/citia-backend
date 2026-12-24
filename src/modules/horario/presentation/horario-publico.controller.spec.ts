import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { METADATA_LIMITES_TASA } from '../../../shared/presentation/limitar-tasa.decorator';
import { RangoHorarioInvalidoError } from '../application/rango-horario-invalido.error';
import { HorarioPublicoController } from './horario-publico.controller';

describe('HorarioPublicoController', () => {
  const RANGO = { desde: '2026-09-17', hasta: '2026-09-17' };
  let consulta: { horasPublicas: jest.Mock };
  let controller: HorarioPublicoController;

  beforeEach(() => {
    consulta = { horasPublicas: jest.fn() };
    controller = new HorarioPublicoController(consulta as never);
  });

  it('devuelve las horas por día de la organización del enlace', async () => {
    const dias = [{ fecha: '2026-09-17', horas: ['09:00'] }];
    consulta.horasPublicas.mockResolvedValue(dias);

    expect(await controller.horas('clinica-demo', RANGO)).toEqual({ dias });
    expect(consulta.horasPublicas).toHaveBeenCalledWith(
      'clinica-demo',
      '2026-09-17',
      '2026-09-17',
    );
  });

  it('un rango inválido → 400', async () => {
    consulta.horasPublicas.mockRejectedValue(
      new RangoHorarioInvalidoError('El rango máximo es de 124 días'),
    );

    await expect(controller.horas('clinica-demo', RANGO)).rejects.toThrow(
      new BadRequestException('El rango máximo es de 124 días'),
    );
  });

  it('es anónima y lleva el cubo horarioPublico', () => {
    const horas = Object.getOwnPropertyDescriptor(
      HorarioPublicoController.prototype,
      'horas',
    )?.value as object;
    expect(Reflect.getMetadata(METADATA_LIMITES_TASA, horas)).toEqual([
      'horarioPublico',
    ]);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, HorarioPublicoController),
    ).toBeUndefined();
  });
});
