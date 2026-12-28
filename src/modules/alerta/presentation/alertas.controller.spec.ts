import { BadRequestException, RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { AlertasService } from '../application/alertas.service';
import { CursorAlertasInvalidoError } from '../application/cursor-alertas';
import { TipoAlerta } from '../domain/alerta';
import { AlertasController } from './alertas.controller';

const USUARIO: AuthenticatedUser = {
  userId: 'usuario-1',
  email: 'ana@clinica.cl',
  tenantId: 'tenant-1',
  rol: RolUsuario.PROFESIONAL,
};
const DE = { tenantId: 'tenant-1', usuarioId: 'usuario-1' };
const OCURRIDA = new Date('2026-12-27T15:00:00.000Z');

describe('AlertasController (US-05)', () => {
  let servicio: {
    listar: jest.Mock;
    resumen: jest.Mock;
    marcarLeidas: jest.Mock;
    marcarHasta: jest.Mock;
  };
  let controller: AlertasController;

  beforeEach(() => {
    servicio = {
      listar: jest
        .fn()
        .mockResolvedValue({ alertas: [], siguienteCursor: null }),
      resumen: jest.fn().mockResolvedValue({
        noLeidas: 2,
        ultimaEn: OCURRIDA,
        ultimoAvisoEn: null,
      }),
      marcarLeidas: jest.fn().mockResolvedValue({ noLeidas: 1 }),
      marcarHasta: jest.fn().mockResolvedValue({ noLeidas: 0 }),
    };
    controller = new AlertasController(servicio as unknown as AlertasService);
  });

  it.each<[keyof AlertasController, RequestMethod, string]>([
    ['listar', RequestMethod.GET, '/'],
    ['resumen', RequestMethod.GET, 'resumen'],
    ['marcarLeidas', RequestMethod.POST, 'leidas'],
  ])('%s: ruta y método, con JwtAuthGuard', (metodo, verbo, ruta) => {
    const handler = Reflect.get(AlertasController.prototype, metodo) as object;
    expect(Reflect.getMetadata(PATH_METADATA, AlertasController)).toBe(
      'alertas',
    );
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(ruta);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(verbo);
    expect(Reflect.getMetadata(GUARDS_METADATA, AlertasController)).toEqual([
      JwtAuthGuard,
    ]);
  });

  it('POST leidas responde 200, no 201', () => {
    const handler = Reflect.get(
      AlertasController.prototype,
      'marcarLeidas',
    ) as object;
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(200);
  });

  it('listar: destinatario del TOKEN y solo los campos del contrato', async () => {
    // Arrange
    servicio.listar.mockResolvedValue({
      alertas: [
        {
          alerta: {
            id: 'a1',
            tenantId: 'tenant-1',
            usuarioId: 'usuario-1',
            eventoId: 'e1',
            tipo: TipoAlerta.CITA_CANCELADA,
            ocurridaEn: OCURRIDA,
            leidaEn: null,
            citaId: 'c1',
            solicitudId: null,
            inicioCita: OCURRIDA,
          },
          pacienteNombre: 'Ana',
        },
      ],
      siguienteCursor: 'sigue',
    });

    // Act
    const respuesta = await controller.listar(
      { estado: 'no_leidas', cursor: 'abc', limite: 10 },
      USUARIO,
    );

    // Assert
    expect(servicio.listar).toHaveBeenCalledWith(DE, {
      soloNoLeidas: true,
      cursor: 'abc',
      limite: 10,
    });
    expect(JSON.parse(JSON.stringify(respuesta))).toEqual({
      alertas: [
        {
          id: 'a1',
          tipo: 'cita_cancelada',
          ocurridaEn: OCURRIDA.toISOString(),
          leidaEn: null,
          citaId: 'c1',
          solicitudId: null,
          inicioCita: OCURRIDA.toISOString(),
          pacienteNombre: 'Ana',
        },
      ],
      siguienteCursor: 'sigue',
    });
  });

  it('un cursor inválido → 400; otro error sigue igual', async () => {
    const query = { estado: 'todas' as const, limite: 30 };
    servicio.listar.mockRejectedValueOnce(new CursorAlertasInvalidoError());
    await expect(controller.listar(query, USUARIO)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    servicio.listar.mockRejectedValueOnce(new Error('db'));
    await expect(controller.listar(query, USUARIO)).rejects.toThrow('db');
  });

  it('resumen', async () => {
    expect(await controller.resumen(USUARIO)).toEqual({
      noLeidas: 2,
      ultimaEn: OCURRIDA,
      ultimoAvisoEn: null,
    });
    expect(servicio.resumen).toHaveBeenCalledWith(DE);
  });

  it('leidas con ids o con hasta', async () => {
    expect(await controller.marcarLeidas({ ids: ['a1'] }, USUARIO)).toEqual({
      noLeidas: 1,
    });
    expect(servicio.marcarLeidas).toHaveBeenCalledWith(DE, ['a1']);
    expect(servicio.marcarHasta).not.toHaveBeenCalled();

    expect(
      await controller.marcarLeidas(
        { hasta: '2026-12-27T12:00:00-03:00' },
        USUARIO,
      ),
    ).toEqual({ noLeidas: 0 });
    expect(servicio.marcarHasta).toHaveBeenCalledWith(DE, OCURRIDA);
  });
});
