import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { RangoHorarioInvalidoError } from '../application/rango-horario-invalido.error';
import { JORNADA } from '../domain/horario-atencion';
import { HorarioInvalidoError } from '../domain/horario-invalido.error';
import { HorarioController } from './horario.controller';

describe('HorarioController', () => {
  const usuario: AuthenticatedUser = {
    userId: 'usuario-1',
    email: 'prof@demo.com',
    tenantId: 'tenant-1',
    rol: RolUsuario.PROFESIONAL,
  };
  const DEL_TOKEN = { tenantId: 'tenant-1', usuarioId: 'usuario-1' };
  const LUNES = '2026-09-14';
  const MANANA = [{ desde: '09:00', hasta: '13:00' }];

  let servicio: {
    obtenerHabitual: jest.Mock;
    guardarHabitual: jest.Mock;
    obtenerSemana: jest.Mock;
    guardarSemana: jest.Mock;
    copiarSemana: jest.Mock;
    dias: jest.Mock;
  };
  let controller: HorarioController;

  beforeEach(() => {
    servicio = {
      obtenerHabitual: jest.fn(),
      guardarHabitual: jest.fn(),
      obtenerSemana: jest.fn(),
      guardarSemana: jest.fn(),
      copiarSemana: jest.fn(),
      dias: jest.fn(),
    };
    controller = new HorarioController(servicio as never);
  });

  it('todas las rutas exigen sesión', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, HorarioController)).toEqual([
      JwtAuthGuard,
    ]);
  });

  it('GET /horario: los 7 días numerados desde el lunes', async () => {
    servicio.obtenerHabitual.mockResolvedValue({
      configurado: false,
      semana: Array.from({ length: 7 }, () => [JORNADA]),
    });

    const dto = await controller.obtener(usuario);

    expect(servicio.obtenerHabitual).toHaveBeenCalledWith(DEL_TOKEN);
    expect(dto).toEqual({
      configurado: false,
      dias: [1, 2, 3, 4, 5, 6, 7].map((dia) => ({ dia, tramos: [JORNADA] })),
    });
  });

  it('PUT /horario: ordena los días por número y agrega citasFuera', async () => {
    // Arrange — llegan de domingo a lunes; solo el lunes atiende
    const semana = [MANANA, [], [], [], [], [], []];
    servicio.guardarHabitual.mockResolvedValue({
      configurado: true,
      semana,
      citasFuera: 2,
    });

    // Act
    const dto = await controller.guardar(
      {
        dias: [7, 6, 5, 4, 3, 2, 1].map((dia) => ({
          dia,
          tramos: dia === 1 ? MANANA : [],
        })),
      },
      usuario,
    );

    // Assert
    expect(servicio.guardarHabitual).toHaveBeenCalledWith(DEL_TOKEN, semana);
    expect(dto.configurado).toBe(true);
    expect(dto.dias[0]).toEqual({ dia: 1, tramos: MANANA });
    expect(dto.citasFuera).toBe(2);
  });

  it('GET y PUT /horario/semanas/:lunes', async () => {
    const dias = [{ fecha: LUNES, tramos: MANANA, origen: 'fecha' }];
    servicio.obtenerSemana.mockResolvedValue(dias);
    servicio.guardarSemana.mockResolvedValue({ dias, citasFuera: 1 });

    expect(await controller.obtenerSemana({ lunes: LUNES }, usuario)).toEqual({
      lunes: LUNES,
      dias,
    });
    expect(
      await controller.guardarSemana(
        { lunes: LUNES },
        { dias: [{ fecha: LUNES, tramos: MANANA }] },
        usuario,
      ),
    ).toEqual({ lunes: LUNES, dias, citasFuera: 1 });
    expect(servicio.guardarSemana).toHaveBeenCalledWith(DEL_TOKEN, LUNES, [
      { fecha: LUNES, tramos: MANANA },
    ]);
  });

  it('POST /horario/semanas/:lunes/copiar: del profesional del token', async () => {
    const copia = { desde: '2026-09-21', hasta: '2026-09-30', citasFuera: 2 };
    servicio.copiarSemana.mockResolvedValue(copia);

    expect(
      await controller.copiarSemana(
        { lunes: LUNES },
        { hasta: '2026-09-30' },
        usuario,
      ),
    ).toEqual(copia);
    expect(servicio.copiarSemana).toHaveBeenCalledWith(
      DEL_TOKEN,
      LUNES,
      '2026-09-30',
    );
  });

  it('copiar con una fecha inválida → 400 con su mensaje', async () => {
    servicio.copiarSemana.mockRejectedValue(
      new HorarioInvalidoError('Esa semana ya terminó'),
    );

    await expect(
      controller.copiarSemana(
        { lunes: LUNES },
        { hasta: '2026-09-30' },
        usuario,
      ),
    ).rejects.toThrow(new BadRequestException('Esa semana ya terminó'));
  });

  it('GET /horario/dias: con las horas de cada día', async () => {
    const dias = [
      {
        fecha: LUNES,
        tramos: [{ desde: '09:00', hasta: '10:00' }],
        origen: 'habitual',
        horas: ['09:00'],
      },
    ];
    servicio.dias.mockResolvedValue(dias);

    expect(
      await controller.dias({ desde: LUNES, hasta: LUNES }, usuario),
    ).toEqual({ dias });
    expect(servicio.dias).toHaveBeenCalledWith(DEL_TOKEN, LUNES, LUNES);
  });

  it.each([
    new HorarioInvalidoError('Los tramos de un día no se pueden cruzar'),
    new RangoHorarioInvalidoError('El rango máximo es de 124 días'),
  ])('reglas incumplidas → 400 con su mensaje (%p)', async (error) => {
    servicio.guardarHabitual.mockRejectedValue(error);

    await expect(controller.guardar({ dias: [] }, usuario)).rejects.toThrow(
      new BadRequestException(error.message),
    );
  });

  it('deja pasar otros errores (500)', async () => {
    servicio.guardarHabitual.mockRejectedValue(new Error('db'));

    await expect(controller.guardar({ dias: [] }, usuario)).rejects.toThrow(
      'db',
    );
  });
});
