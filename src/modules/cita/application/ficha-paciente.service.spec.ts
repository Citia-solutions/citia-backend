import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { Paciente } from '../../paciente/domain/paciente.entity';
import { PacienteRepository } from '../../paciente/domain/paciente.repository';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { EstadoCita } from '../domain/cita.entity';
import { VENTANA_HISTORIAL_MS } from '../domain/lector-historial-paciente';
import {
  CitaDePacienteDto,
  CitasDePacienteDto,
} from '../presentation/dto/citas-de-paciente.dto';
import { FichaPacienteDto } from '../presentation/dto/ficha-paciente.dto';
import {
  CITAS_POR_PAGINA,
  FichaPacienteService,
} from './ficha-paciente.service';

describe('FichaPacienteService (US-08)', () => {
  const AHORA = new Date('2026-12-02T15:00:00Z');
  const PACIENTE_ID = 'paciente-1';

  const usuario: AuthenticatedUser = {
    userId: 'usuario-1',
    email: 'prof@demo.com',
    tenantId: 'tenant-1',
    rol: RolUsuario.PROFESIONAL,
  };

  const paciente: Paciente = {
    id: PACIENTE_ID,
    rut: '123456785',
    nombre: 'Ana Pérez',
    telefono: '+56 9 1111 1111',
    correo: null,
    consentimiento: true,
    tenantId: 'tenant-1',
  };

  let pacientes: { buscarPorId: jest.Mock };
  let lector: { contadores: jest.Mock; citas: jest.Mock };
  let service: FichaPacienteService;

  beforeEach(() => {
    pacientes = { buscarPorId: jest.fn().mockResolvedValue(paciente) };
    lector = {
      contadores: jest.fn().mockResolvedValue({
        cambiosPedidosPorPaciente: 2,
        noConfirmoNiLlego: 1,
      }),
      citas: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    };
    service = new FichaPacienteService(
      pacientes as unknown as PacienteRepository,
      lector,
      'America/Santiago',
      () => AHORA,
    );
  });

  describe('ficha', () => {
    it('busca el paciente en el tenant del token y arma contacto y contadores', async () => {
      // Act
      const result = await service.ficha(PACIENTE_ID, usuario);

      // Assert
      expect(pacientes.buscarPorId).toHaveBeenCalledWith(
        PACIENTE_ID,
        'tenant-1',
      );
      expect(result).toBeInstanceOf(FichaPacienteDto);
      expect(result).toEqual({
        id: PACIENTE_ID,
        nombre: 'Ana Pérez',
        rut: '12.345.678-5',
        telefono: '+56 9 1111 1111',
        correo: null,
        contadores: {
          desde: new Date(AHORA.getTime() - VENTANA_HISTORIAL_MS),
          cambiosPedidosPorPaciente: 2,
          noConfirmoNiLlego: 1,
        },
      });
    });

    it('desde = ahora − 365 días con el reloj inyectado, y el lector recibe esa ventana', async () => {
      // Act
      await service.ficha(PACIENTE_ID, usuario);

      // Assert
      const desde = new Date('2025-12-02T15:00:00Z');
      expect(VENTANA_HISTORIAL_MS).toBe(365 * 24 * 3_600_000);
      expect(lector.contadores).toHaveBeenCalledWith(
        PACIENTE_ID,
        'tenant-1',
        desde,
        AHORA,
      );
    });

    it('no expone consentimiento ni tenantId', async () => {
      // Act
      const result = await service.ficha(PACIENTE_ID, usuario);

      // Assert
      expect(result).not.toHaveProperty('consentimiento');
      expect(result).not.toHaveProperty('tenantId');
      expect(JSON.stringify(result)).not.toMatch(/consentimiento|tenant/);
    });

    it('paciente inexistente o de otro tenant → PacienteNoEncontradoError, sin leer contadores', async () => {
      // Arrange — el puerto filtra por tenant: otro tenant = null
      pacientes.buscarPorId.mockResolvedValue(null);

      // Act & Assert
      await expect(service.ficha(PACIENTE_ID, usuario)).rejects.toBeInstanceOf(
        PacienteNoEncontradoError,
      );
      expect(lector.contadores).not.toHaveBeenCalled();
    });
  });

  describe('citas', () => {
    it.each<[number | undefined, number, number]>([
      [undefined, 1, 0],
      [1, 1, 0],
      [2, 2, 20],
      [10_000, 10_000, 199_980],
    ])(
      'pagina %p → página %p con offset %p y límite 20',
      async (pagina, esperada, offset) => {
        // Act
        const result = await service.citas(PACIENTE_ID, pagina, usuario);

        // Assert
        expect(CITAS_POR_PAGINA).toBe(20);
        expect(lector.citas).toHaveBeenCalledWith(PACIENTE_ID, 'tenant-1', {
          offset,
          limite: 20,
        });
        expect(result.pagina).toBe(esperada);
        expect(result.porPagina).toBe(20);
      },
    );

    it('arma cada cita con fecha y hora en la zona de la clínica y devuelve el total', async () => {
      // Arrange
      lector.citas.mockResolvedValue({
        items: [
          {
            id: 'cita-2',
            // 13:00Z = 10:00 en Santiago (UTC-3 en diciembre)
            inicio: new Date('2026-12-10T13:00:00Z'),
            duracionMin: 50,
            tipoConsulta: 'Control',
            estado: EstadoCita.PENDIENTE,
          },
          {
            id: 'cita-1',
            // 02:30Z del 1 = 23:30 del 30 de noviembre en Santiago
            inicio: new Date('2026-12-01T02:30:00Z'),
            duracionMin: 45,
            tipoConsulta: 'Primera consulta',
            estado: EstadoCita.GHOSTING,
          },
        ],
        total: 21,
      });

      // Act
      const result = await service.citas(PACIENTE_ID, 1, usuario);

      // Assert
      expect(result).toBeInstanceOf(CitasDePacienteDto);
      expect(result.total).toBe(21);
      expect(result.citas[0]).toBeInstanceOf(CitaDePacienteDto);
      expect(result.citas).toEqual([
        {
          id: 'cita-2',
          inicio: new Date('2026-12-10T13:00:00Z'),
          fecha: '2026-12-10',
          hora: '10:00',
          duracionMin: 50,
          tipoConsulta: 'Control',
          estado: EstadoCita.PENDIENTE,
        },
        {
          id: 'cita-1',
          inicio: new Date('2026-12-01T02:30:00Z'),
          fecha: '2026-11-30',
          hora: '23:30',
          duracionMin: 45,
          tipoConsulta: 'Primera consulta',
          estado: EstadoCita.GHOSTING,
        },
      ]);
    });

    it('página fuera de rango → lista vacía con el total', async () => {
      // Arrange
      lector.citas.mockResolvedValue({ items: [], total: 3 });

      // Act
      const result = await service.citas(PACIENTE_ID, 5, usuario);

      // Assert
      expect(result).toEqual({
        citas: [],
        pagina: 5,
        porPagina: 20,
        total: 3,
      });
    });

    it('paciente de otro tenant → PacienteNoEncontradoError, sin leer citas', async () => {
      // Arrange
      pacientes.buscarPorId.mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.citas(PACIENTE_ID, 1, usuario),
      ).rejects.toBeInstanceOf(PacienteNoEncontradoError);
      expect(pacientes.buscarPorId).toHaveBeenCalledWith(
        PACIENTE_ID,
        'tenant-1',
      );
      expect(lector.citas).not.toHaveBeenCalled();
    });
  });
});
