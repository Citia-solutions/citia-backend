import {
  ExecutionContext,
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common/enums/request-method.enum';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { PacientesController } from '../../paciente/presentation/pacientes.controller';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { FichaPacienteService } from '../application/ficha-paciente.service';
import { FichaPacienteDto } from './dto/ficha-paciente.dto';
import { FichaPacienteController } from './ficha-paciente.controller';

describe('FichaPacienteController (US-08)', () => {
  const PACIENTE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const MENSAJE_PAGINA = 'pagina debe ser un entero entre 1 y 10000';

  const usuario: AuthenticatedUser = {
    userId: 'usuario-1',
    email: 'prof@demo.com',
    tenantId: 'tenant-1',
    rol: RolUsuario.PROFESIONAL,
  };

  let mockFicha: { ficha: jest.Mock; citas: jest.Mock };
  let controller: FichaPacienteController;
  let app: INestApplication;

  const server = (): App => app.getHttpServer() as App;

  beforeEach(async () => {
    mockFicha = { ficha: jest.fn(), citas: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FichaPacienteController],
      providers: [{ provide: FichaPacienteService, useValue: mockFicha }],
    })
      // El guard real exige JWT; aquí deja el usuario en la request.
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          ctx.switchToHttp().getRequest<{ user: unknown }>().user = usuario;
          return true;
        },
      })
      .compile();

    controller = module.get(FichaPacienteController);
    app = module.createNestApplication();
    // Igual que src/main.ts.
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  describe('rutas', () => {
    it('vive en `pacientes` con JwtAuthGuard en la clase', () => {
      expect(Reflect.getMetadata(PATH_METADATA, FichaPacienteController)).toBe(
        'pacientes',
      );
      expect(
        Reflect.getMetadata(GUARDS_METADATA, FichaPacienteController),
      ).toEqual([JwtAuthGuard]);
    });

    it.each([
      ['ficha', ':id'],
      ['citas', ':id/citas'],
    ] as const)('%s → GET %s', (metodo, ruta) => {
      const handler = Object.getOwnPropertyDescriptor(
        FichaPacienteController.prototype,
        metodo,
      )?.value as object;
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
        RequestMethod.GET,
      );
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(ruta);
    });

    it('no choca con PacientesController (mismo prefijo, solo POST y PATCH)', () => {
      expect(Reflect.getMetadata(PATH_METADATA, PacientesController)).toBe(
        'pacientes',
      );
      const metodosDe = (clase: { prototype: object }): RequestMethod[] =>
        Object.getOwnPropertyNames(clase.prototype)
          .map((nombre) => {
            const valor = Object.getOwnPropertyDescriptor(
              clase.prototype,
              nombre,
            )?.value as object | undefined;
            return valor === undefined
              ? undefined
              : (Reflect.getMetadata(METHOD_METADATA, valor) as
                  | RequestMethod
                  | undefined);
          })
          .filter((m): m is RequestMethod => m !== undefined);

      expect(metodosDe(PacientesController)).not.toContain(RequestMethod.GET);
      expect(metodosDe(FichaPacienteController)).toEqual([
        RequestMethod.GET,
        RequestMethod.GET,
      ]);
    });
  });

  describe('GET /api/pacientes/:id', () => {
    it('200 con la ficha del servicio, con el id y el usuario del token', async () => {
      // Arrange
      const ficha = new FichaPacienteDto({
        id: PACIENTE,
        nombre: 'Ana',
        rut: null,
        telefono: '+56 9 1111 1111',
        correo: null,
        contadores: {
          desde: new Date('2025-12-02T15:00:00Z'),
          cambiosPedidosPorPaciente: 1,
          noConfirmoNiLlego: 0,
        },
      });
      mockFicha.ficha.mockResolvedValue(ficha);

      // Act
      const res = await request(server())
        .get(`/api/pacientes/${PACIENTE}`)
        .expect(200);

      // Assert
      expect(mockFicha.ficha).toHaveBeenCalledWith(PACIENTE, usuario);
      expect(res.body).toMatchObject({
        id: PACIENTE,
        contadores: {
          desde: '2025-12-02T15:00:00.000Z',
          cambiosPedidosPorPaciente: 1,
          noConfirmoNiLlego: 0,
        },
      });
    });

    it('404 si el paciente no es de la clínica (o no existe)', async () => {
      // Arrange
      mockFicha.ficha.mockRejectedValue(
        new PacienteNoEncontradoError(PACIENTE),
      );

      // Act & Assert
      await request(server()).get(`/api/pacientes/${PACIENTE}`).expect(404);
      await expect(controller.ficha(PACIENTE, usuario)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('400 con un id que no es UUID, sin llamar al servicio', async () => {
      await request(server()).get('/api/pacientes/no-es-uuid').expect(400);
      expect(mockFicha.ficha).not.toHaveBeenCalled();
    });

    it('propaga un error inesperado sin traducirlo (500)', async () => {
      // Arrange
      const error = new Error('boom');
      mockFicha.ficha.mockRejectedValue(error);

      // Act & Assert
      await expect(controller.ficha(PACIENTE, usuario)).rejects.toBe(error);
    });
  });

  describe('GET /api/pacientes/:id/citas?pagina', () => {
    beforeEach(() => {
      mockFicha.citas.mockResolvedValue({
        citas: [],
        pagina: 1,
        porPagina: 20,
        total: 0,
      });
    });

    it.each<[string, number | undefined]>([
      ['', undefined],
      ['?pagina=1', 1],
      ['?pagina=2', 2],
      ['?pagina=10000', 10_000],
    ])('%s → pagina %p (número) al servicio', async (query, esperada) => {
      // Act
      await request(server())
        .get(`/api/pacientes/${PACIENTE}/citas${query}`)
        .expect(200);

      // Assert
      expect(mockFicha.citas).toHaveBeenCalledWith(PACIENTE, esperada, usuario);
    });

    it.each(['0', 'x', '-1', '1.5', '10001', ''])(
      'pagina=%p → 400 con el mensaje del DTO, sin llamar al servicio',
      async (valor) => {
        // Act
        const res = await request(server())
          .get(`/api/pacientes/${PACIENTE}/citas`)
          .query({ pagina: valor })
          .expect(400);

        // Assert
        expect((res.body as { message: string[] }).message).toContain(
          MENSAJE_PAGINA,
        );
        expect(mockFicha.citas).not.toHaveBeenCalled();
      },
    );

    it('404 si el paciente no es de la clínica', async () => {
      // Arrange
      mockFicha.citas.mockRejectedValue(
        new PacienteNoEncontradoError(PACIENTE),
      );

      // Act & Assert
      await request(server())
        .get(`/api/pacientes/${PACIENTE}/citas?pagina=2`)
        .expect(404);
    });

    it('400 con un id que no es UUID', async () => {
      await request(server()).get('/api/pacientes/123/citas').expect(400);
      expect(mockFicha.citas).not.toHaveBeenCalled();
    });
  });
});
