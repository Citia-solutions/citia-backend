import { BadRequestException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';

import { METADATA_LIMITES_TASA } from '../../../shared/presentation/limitar-tasa.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { ConsultarRiesgoService } from '../application/consultar-riesgo.service';
import { RangoRiesgoInvalidoError } from '../application/rango-riesgo-invalido.error';
import { RiesgoCitasDto } from './dto/riesgo-citas.dto';
import { RiesgoController } from './riesgo.controller';

const USUARIO: AuthenticatedUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  email: 'ana@clinica.cl',
  tenantId: '22222222-2222-4222-8222-222222222222',
  rol: RolUsuario.PROFESIONAL,
};
const QUERY = {
  desde: '2026-12-02T00:00:00-03:00',
  hasta: '2026-12-04T00:00:00-03:00',
};
const AHORA = new Date('2026-12-02T15:00:00Z');

describe('RiesgoController (US-07.02)', () => {
  let controller: RiesgoController;
  let servicio: { listar: jest.Mock };

  beforeEach(async () => {
    servicio = {
      listar: jest
        .fn()
        .mockResolvedValue({ activo: true, evaluadoEn: AHORA, citas: [] }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RiesgoController],
      providers: [{ provide: ConsultarRiesgoService, useValue: servicio }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = module.get(RiesgoController);
  });

  it('GET /riesgo/citas, con JwtAuthGuard y sin cubo de límite', () => {
    const handler = Reflect.get(RiesgoController.prototype, 'listar') as object;
    expect(Reflect.getMetadata(PATH_METADATA, RiesgoController)).toBe('riesgo');
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('citas');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.GET,
    );
    expect(Reflect.getMetadata(GUARDS_METADATA, RiesgoController)).toEqual([
      JwtAuthGuard,
    ]);
    expect(Reflect.getMetadata(METADATA_LIMITES_TASA, handler)).toBeUndefined();
  });

  it('consulta con el tenant y el usuario del TOKEN y los instantes de la query', async () => {
    // Act
    await controller.listar(QUERY, USUARIO);

    // Assert
    expect(servicio.listar).toHaveBeenCalledWith(
      { tenantId: USUARIO.tenantId, usuarioId: USUARIO.userId },
      new Date('2026-12-02T03:00:00Z'),
      new Date('2026-12-04T03:00:00Z'),
    );
  });

  it('200: arma RiesgoCitasDto con nivel, motivos y sugerencia; sin puntos ni datos del paciente', async () => {
    // Arrange — aunque el resultado traiga algo de más, no sale
    const inicio = new Date('2026-12-02T17:00:00Z');
    servicio.listar.mockResolvedValue({
      activo: true,
      evaluadoEn: AHORA,
      citas: [
        {
          citaId: 'c1',
          inicio,
          nivel: 'alto',
          motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
          sugerencia: 'llamar_o_sobrecupo',
          puntos: 4,
          pacienteId: 'p1',
        },
      ],
    });

    // Act
    const respuesta = await controller.listar(QUERY, USUARIO);

    // Assert
    expect(respuesta).toBeInstanceOf(RiesgoCitasDto);
    expect(JSON.parse(JSON.stringify(respuesta))).toEqual({
      activo: true,
      evaluadoEn: AHORA.toISOString(),
      citas: [
        {
          citaId: 'c1',
          inicio: inicio.toISOString(),
          nivel: 'alto',
          motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
          sugerencia: 'llamar_o_sobrecupo',
        },
      ],
    });
  });

  it('apagado: activo false y sin citas', async () => {
    // Arrange
    servicio.listar.mockResolvedValue({
      activo: false,
      evaluadoEn: AHORA,
      citas: [],
    });

    // Act
    const respuesta = await controller.listar(QUERY, USUARIO);

    // Assert
    expect(JSON.parse(JSON.stringify(respuesta))).toEqual({
      activo: false,
      evaluadoEn: AHORA.toISOString(),
      citas: [],
    });
  });

  it('400 con el mensaje si el rango no es válido', async () => {
    // Arrange
    servicio.listar.mockRejectedValue(
      new RangoRiesgoInvalidoError('no más de 8 días'),
    );

    // Act
    const error: unknown = await controller
      .listar(QUERY, USUARIO)
      .catch((e: unknown) => e);

    // Assert
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).message).toBe('no más de 8 días');
  });

  it('otros errores siguen igual (500)', async () => {
    servicio.listar.mockRejectedValue(new Error('db'));
    await expect(controller.listar(QUERY, USUARIO)).rejects.toThrow('db');
  });
});
