import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { EventoDominio } from '../../../shared/application/publicador-eventos';
import {
  ActorCambio,
  CambioCita,
  PedidoPor,
  TipoCambio,
} from '../domain/cambio-cita.entity';
import { CitaAunNoComienzaError } from '../domain/exceptions/cita-aun-no-comienza.error';
import {
  Cita,
  DURACION_MAXIMA_MIN,
  ESTADOS_VIGENTES,
  EstadoCita,
  OrigenCita,
} from '../domain/cita.entity';
import { UltimoCambio } from '../domain/cambio-cita.repository';
import { EnlaceCita } from '../domain/enlace-cita.entity';
import { PlazoCorreccionVencidoError } from '../domain/exceptions/plazo-correccion-vencido.error';
import { TransicionEstadoInvalidaError } from '../domain/exceptions/transicion-estado-invalida.error';
import { AvisosCitaDto } from '../presentation/dto/avisos-cita.dto';
import { CitaDashboardDto } from '../presentation/dto/cita-dashboard.dto';
import { CitaDetalleDto } from '../presentation/dto/cita-detalle.dto';
import { CitaResponseDto } from '../presentation/dto/cita-response.dto';
import { CambioCitaDto } from '../presentation/dto/cambio-cita.dto';
import { CrearCitaDto } from '../presentation/dto/crear-cita.dto';
import { PacientesService } from '../../paciente/application/pacientes.service';
import { CanalAceptacion } from '../../paciente/domain/aceptacion-terminos.entity';
import { CitasService, MAX_DIAS_RANGO, TOPE_SIN_CERRAR } from './citas.service';
import { CitaNoEncontradaError } from './cita-no-encontrada.error';
import { DatosPacienteRequeridosError } from './datos-paciente-requeridos.error';
import { EnlaceCitaNoValidoError } from './enlace-cita-no-valido.error';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { RangoFechasInvalidoError } from './rango-fechas-invalido.error';

/** Se calculó y no hay nada que avisar. */
const SIN_AVISOS = { solapamientos: [], fueraDeHorario: false };

describe('CitasService', () => {
  let service: CitasService;
  let mockCitaRepository: {
    guardar: jest.Mock;
    buscarPorId: jest.Mock;
    buscarPorIdParaActualizar: jest.Mock;
    buscarPorIds: jest.Mock;
    buscarDelDiaPorProfesional: jest.Mock;
    buscarPorProfesionalEnRango: jest.Mock;
    buscarSinCerrar: jest.Mock;
  };
  let mockCambioCitaRepository: {
    registrar: jest.Mock;
    historialDeCita: jest.Mock;
    ultimosCambiosPorTipo: jest.Mock;
    primerCierre: jest.Mock;
  };
  // Tipado con la firma del puerto (ADR-12 §2): `publicar(evento, tx)`.
  let mockEventos: {
    publicar: jest.Mock<Promise<void>, [EventoDominio, unknown]>;
  };
  let mockPacienteRepository: {
    guardar: jest.Mock;
    buscarPorId: jest.Mock;
    buscarPorRut: jest.Mock;
    buscarPorIds: jest.Mock;
    actualizarContacto: jest.Mock;
    completarCorreoSiVacio: jest.Mock;
    marcarConsentimiento: jest.Mock;
  };
  let mockPacientesService: {
    resolverOCrear: jest.Mock;
    registrarAceptacion: jest.Mock;
  };
  // TransactionRunner de mentira: ejecuta el trabajo con un contexto ficticio,
  // sin transaccion real. Basta para probar el orden de las llamadas.
  let mockTx: { run: jest.Mock };
  // Horario de atención (ADR-18): por defecto, la cuenta no configuró nada.
  let mockHorario: { fueraDeHorario: jest.Mock };

  const usuarioAutenticado: AuthenticatedUser = {
    userId: 'usuario-1',
    email: 'prof@demo.com',
    tenantId: 'tenant-1',
    rol: RolUsuario.PROFESIONAL,
  };

  beforeEach(() => {
    mockCitaRepository = {
      guardar: jest.fn(),
      buscarPorId: jest.fn(),
      buscarPorIdParaActualizar: jest.fn(),
      buscarPorIds: jest.fn().mockResolvedValue([]),
      buscarDelDiaPorProfesional: jest.fn(),
      buscarPorProfesionalEnRango: jest.fn().mockResolvedValue([]),
      buscarSinCerrar: jest.fn().mockResolvedValue([]),
    };
    mockCambioCitaRepository = {
      registrar: jest.fn().mockResolvedValue(undefined),
      historialDeCita: jest.fn().mockResolvedValue([]),
      ultimosCambiosPorTipo: jest.fn().mockResolvedValue({}),
      primerCierre: jest.fn().mockResolvedValue(null),
    };
    mockEventos = {
      publicar: jest
        .fn<Promise<void>, [EventoDominio, unknown]>()
        .mockResolvedValue(undefined),
    };
    mockPacienteRepository = {
      guardar: jest.fn(),
      buscarPorId: jest.fn(),
      buscarPorRut: jest.fn(),
      buscarPorIds: jest.fn().mockResolvedValue([]),
      actualizarContacto: jest.fn(),
      completarCorreoSiVacio: jest.fn(),
      marcarConsentimiento: jest.fn(),
    };
    mockPacientesService = {
      resolverOCrear: jest.fn(),
      // US-11: la aceptación del canal profesional al crear con `paciente`.
      registrarAceptacion: jest.fn().mockResolvedValue(true),
    };
    mockTx = {
      run: jest.fn((work: (tx: unknown) => Promise<unknown>) => work('tx')),
    };

    mockHorario = { fueraDeHorario: jest.fn().mockResolvedValue(false) };

    service = new CitasService(
      mockCitaRepository,
      mockCambioCitaRepository,
      mockPacienteRepository,
      // PacientesService es una clase concreta: el doble no es estructuralmente
      // compatible, por eso el cast. Solo se usan `resolverOCrear` y
      // `registrarAceptacion`.
      mockPacientesService as unknown as PacientesService,
      mockTx,
      mockEventos,
      'America/Santiago',
      mockHorario,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // Extrae, tipada, la Cita pasada al primer `guardar` (evita el `any` de
  // mock.calls). El adaptador real recibe una entidad de dominio Cita.
  const primeraCitaGuardada = (): Cita =>
    (mockCitaRepository.guardar.mock.calls as unknown as Cita[][])[0][0];

  // Llamadas a `publicar`, tipadas: [hecho, tx con el que se publicó].
  const llamadasPublicar = (): [EventoDominio, unknown][] =>
    mockEventos.publicar.mock.calls;

  describe('crearCita', () => {
    const dto: CrearCitaDto = {
      inicio: '2026-06-30T10:30:00Z',
      duracionMin: 30,
      tipoConsulta: 'Control',
      pacienteId: 'paciente-1',
    };

    it('debería validar que el paciente pertenece al tenant del usuario autenticado', async () => {
      // Arrange
      mockPacienteRepository.buscarPorId.mockResolvedValue({
        id: 'paciente-1',
        rut: '111111111',
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
        cita.id = 'cita-1';
        return Promise.resolve(cita);
      });

      // Act
      await service.crearCita(dto, usuarioAutenticado);

      // Assert — el tenant sale del token, no del body
      expect(mockPacienteRepository.buscarPorId).toHaveBeenCalledWith(
        dto.pacienteId,
        usuarioAutenticado.tenantId,
        'tx',
      );
    });

    it('debería lanzar PacienteNoEncontradoError cuando el paciente no existe o es de otro tenant', async () => {
      // Arrange — el puerto devuelve null (paciente inexistente en este tenant)
      mockPacienteRepository.buscarPorId.mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.crearCita(dto, usuarioAutenticado),
      ).rejects.toBeInstanceOf(PacienteNoEncontradoError);

      // No se debe intentar guardar la cita
      expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
    });

    it('debería crear una cita PENDIENTE con tenantId/usuarioId del token y guardarla (happy path)', async () => {
      // Arrange
      mockPacienteRepository.buscarPorId.mockResolvedValue({
        id: 'paciente-1',
        rut: '111111111',
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
        cita.id = 'cita-1';
        return Promise.resolve(cita);
      });

      // Act
      const result = await service.crearCita(dto, usuarioAutenticado);

      // Assert — se guardó una Cita de dominio con los datos correctos
      expect(mockCitaRepository.guardar).toHaveBeenCalledTimes(1);
      const citaGuardada = primeraCitaGuardada();
      expect(citaGuardada).toBeInstanceOf(Cita);
      expect(citaGuardada.estado).toBe(EstadoCita.PENDIENTE);
      expect(citaGuardada.tenantId).toBe(usuarioAutenticado.tenantId);
      expect(citaGuardada.usuarioId).toBe(usuarioAutenticado.userId);
      expect(citaGuardada.pacienteId).toBe(dto.pacienteId);
      expect(citaGuardada.duracionMin).toBe(dto.duracionMin);
      expect(citaGuardada.tipoConsulta).toBe(dto.tipoConsulta);
      expect(citaGuardada.inicio).toEqual(new Date(dto.inicio));

      // Assert — respuesta DTO
      expect(result).toBeInstanceOf(CitaResponseDto);
      expect(result.id).toBe('cita-1');
      expect(result.estado).toBe(EstadoCita.PENDIENTE);
      expect(result.pacienteId).toBe(dto.pacienteId);
    });

    it('NO debe tomar tenantId/usuarioId del dto — solo del usuario autenticado', async () => {
      // Arrange — el dto no expone tenantId/usuarioId (whitelist), pero forzamos
      // valores maliciosos para probar que se ignoran a nivel de service.
      const dtoMalicioso = {
        ...dto,
        tenantId: 'tenant-ATACANTE',
        usuarioId: 'usuario-ATACANTE',
      } as CrearCitaDto & { tenantId: string; usuarioId: string };

      mockPacienteRepository.buscarPorId.mockResolvedValue({
        id: 'paciente-1',
        rut: '111111111',
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
        cita.id = 'cita-1';
        return Promise.resolve(cita);
      });

      // Act
      await service.crearCita(dtoMalicioso, usuarioAutenticado);

      // Assert — se usan los datos del token, no los del body
      const citaGuardada = primeraCitaGuardada();
      expect(citaGuardada.tenantId).toBe('tenant-1');
      expect(citaGuardada.usuarioId).toBe('usuario-1');
    });

    it('debería resolver-o-crear el paciente cuando llegan sus datos en vez de pacienteId', async () => {
      // Arrange — formulario "nueva cita" con los datos del paciente
      const dtoConPaciente: CrearCitaDto = {
        inicio: '2026-06-30T10:30:00Z',
        duracionMin: 30,
        tipoConsulta: 'Primera consulta',
        paciente: {
          rut: '12.345.678-5',
          nombre: 'Ana Soto',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          consentimiento: true,
        },
      };
      mockPacientesService.resolverOCrear.mockResolvedValue({
        id: 'paciente-nuevo',
        rut: '123456785',
        nombre: 'Ana Soto',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
        cita.id = 'cita-1';
        return Promise.resolve(cita);
      });

      // Act
      const result = await service.crearCita(
        dtoConPaciente,
        usuarioAutenticado,
      );

      // Assert — se delega en el caso de uso de paciente, con el tenant del token
      expect(mockPacientesService.resolverOCrear).toHaveBeenCalledWith(
        dtoConPaciente.paciente,
        usuarioAutenticado.tenantId,
        'tx',
      );
      // Assert — no se busca por id: no se recibió ninguno
      expect(mockPacienteRepository.buscarPorId).not.toHaveBeenCalled();
      // Assert — la cita queda vinculada al paciente resuelto
      expect(primeraCitaGuardada().pacienteId).toBe('paciente-nuevo');
      expect(result.pacienteId).toBe('paciente-nuevo');
      expect(result.paciente?.nombre).toBe('Ana Soto');
    });

    it('debería agendar dentro de una transacción (paciente y cita, todo o nada)', async () => {
      // Arrange
      mockPacientesService.resolverOCrear.mockResolvedValue({
        id: 'paciente-nuevo',
        rut: null,
        nombre: 'Sin RUT',
        telefono: '+56 9 0000 0000',
        correo: null,
        consentimiento: false,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
        cita.id = 'cita-1';
        return Promise.resolve(cita);
      });

      // Act
      await service.crearCita(
        {
          inicio: '2026-06-30T10:30:00Z',
          duracionMin: 30,
          tipoConsulta: 'Control',
          paciente: {
            nombre: 'Sin RUT',
            telefono: '+56 9 0000 0000',
            correo: 'sin.rut@mail.com',
            consentimiento: false,
          },
        },
        usuarioAutenticado,
      );

      // Assert — todo el trabajo pasó por el TransactionRunner
      expect(mockTx.run).toHaveBeenCalledTimes(1);
      // Assert — ambos escritores recibieron el mismo contexto
      expect(mockPacientesService.resolverOCrear).toHaveBeenCalledWith(
        expect.anything(),
        'tenant-1',
        'tx',
      );
      expect(mockCitaRepository.guardar).toHaveBeenCalledWith(
        expect.any(Cita),
        'tx',
      );
    });

    it('debería lanzar DatosPacienteRequeridosError si no llega ni pacienteId ni paciente', async () => {
      // Act & Assert
      await expect(
        service.crearCita(
          {
            inicio: '2026-06-30T10:30:00Z',
            duracionMin: 30,
            tipoConsulta: 'Control',
          },
          usuarioAutenticado,
        ),
      ).rejects.toBeInstanceOf(DatosPacienteRequeridosError);

      expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
    });

    describe('US-11: aceptación de los términos del canal profesional', () => {
      const AHORA = new Date('2026-11-14T15:00:00.000Z');
      const dtoConPaciente: CrearCitaDto = {
        inicio: '2026-11-20T13:00:00Z',
        duracionMin: 30,
        tipoConsulta: 'Control',
        paciente: {
          rut: '12.345.678-5',
          nombre: 'Ana Soto',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          consentimiento: true,
          terminosVersion: '1.0',
        },
      };

      beforeEach(() => {
        // Un paciente existente por RUT que tenía la bandera en false.
        mockPacientesService.resolverOCrear.mockResolvedValue({
          id: 'paciente-ana',
          rut: '123456785',
          nombre: 'Ana Soto',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          consentimiento: false,
          tenantId: 'tenant-1',
        });
        mockCitaRepository.guardar.mockImplementation((cita: Cita) => {
          cita.id = 'cita-1';
          return Promise.resolve(cita);
        });
      });

      it('con `paciente`: registra canal profesional con el userId, la versión y el reloj, en el MISMO tx y después de agendar', async () => {
        // Arrange — el servicio con reloj fijo
        const conReloj = new CitasService(
          mockCitaRepository,
          mockCambioCitaRepository,
          mockPacienteRepository,
          mockPacientesService as unknown as PacientesService,
          mockTx,
          mockEventos,
          'America/Santiago',
          mockHorario,
          () => AHORA,
        );

        // Act
        const result = await conReloj.crearCita(
          dtoConPaciente,
          usuarioAutenticado,
        );

        // Assert
        expect(mockTx.run).toHaveBeenCalledTimes(1);
        expect(mockPacientesService.registrarAceptacion).toHaveBeenCalledWith(
          {
            canal: CanalAceptacion.PROFESIONAL,
            usuarioId: 'usuario-1',
            tenantId: 'tenant-1',
            pacienteId: 'paciente-ana',
            version: '1.0',
            aceptadaEn: AHORA,
          },
          'tx',
        );
        expect(
          mockCitaRepository.guardar.mock.invocationCallOrder[0],
        ).toBeLessThan(
          mockPacientesService.registrarAceptacion.mock.invocationCallOrder[0],
        );
        // La respuesta sale con la bandera encendida
        expect(result.paciente?.consentimiento).toBe(true);
      });

      it('con `pacienteId`: no registra nada', async () => {
        // Arrange
        mockPacienteRepository.buscarPorId.mockResolvedValue({
          id: 'paciente-1',
          rut: null,
          nombre: 'Ana',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          consentimiento: false,
          tenantId: 'tenant-1',
        });

        // Act
        await service.crearCita(
          {
            inicio: '2026-11-20T13:00:00Z',
            duracionMin: 30,
            tipoConsulta: 'Control',
            pacienteId: 'paciente-1',
          },
          usuarioAutenticado,
        );

        // Assert
        expect(mockPacientesService.registrarAceptacion).not.toHaveBeenCalled();
      });

      it('agendar (lo que llama la bandeja) no registra nada por sí mismo', async () => {
        // Act
        const result = await service.agendar(
          dtoConPaciente,
          usuarioAutenticado,
          'tx-bandeja',
          OrigenCita.SOLICITUD_PUBLICA,
        );

        // Assert
        expect(mockPacientesService.registrarAceptacion).not.toHaveBeenCalled();
        expect(result.paciente?.consentimiento).toBe(false);
      });

      it('si el registro falla, el error sube (la transacción se revierte)', async () => {
        // Arrange
        mockPacientesService.registrarAceptacion.mockRejectedValue(
          new Error('fallo al registrar'),
        );

        // Act & Assert
        await expect(
          service.crearCita(dtoConPaciente, usuarioAutenticado),
        ).rejects.toThrow('fallo al registrar');
      });
    });
  });

  describe('transiciones de estado', () => {
    const CITA_ID = 'cita-1';

    // Devuelve una cita reconstituida en el estado pedido, como la traeria el
    // repositorio desde BD.
    const citaEn = (
      estado: EstadoCita,
      inicio = new Date('2026-08-25T14:00:00Z'),
    ) =>
      Cita.reconstituir({
        id: CITA_ID,
        inicio,
        duracionMin: 30,
        tipoConsulta: 'Control',
        estado,
        tenantId: 'tenant-1',
        pacienteId: 'paciente-1',
        usuarioId: 'usuario-1',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });

    // Las mutaciones cargan la cita BLOQUEANDO su fila (FOR NO KEY UPDATE).
    const prepararCita = (estado: EstadoCita, inicio?: Date) => {
      const cita = citaEn(estado, inicio);
      mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(cita);
      mockCitaRepository.guardar.mockImplementation((c: Cita) =>
        Promise.resolve(c),
      );
      return cita;
    };

    // Extrae, tipado, el CambioCita pasado al primer `registrar`.
    const primerCambio = (): CambioCita =>
      (
        mockCambioCitaRepository.registrar.mock
          .calls as unknown as CambioCita[][]
      )[0][0];

    it('deberia confirmar una cita pendiente y dejar el cambio en la bitacora', async () => {
      // Arrange
      prepararCita(EstadoCita.PENDIENTE);

      // Act
      const result = await service.confirmar(CITA_ID, usuarioAutenticado);

      // Assert - el estado se movio
      expect(result.estado).toBe(EstadoCita.CONFIRMADA);
      // Assert - quedo registrado el antes y el despues
      const cambio = primerCambio();
      expect(cambio.tipo).toBe(TipoCambio.CONFIRMADA);
      expect(cambio.estadoAnterior).toBe(EstadoCita.PENDIENTE);
      expect(cambio.estadoNuevo).toBe(EstadoCita.CONFIRMADA);
      expect(cambio.actorId).toBe(usuarioAutenticado.userId);
    });

    it('deberia cancelar guardando el motivo en la bitacora', async () => {
      // Arrange
      prepararCita(EstadoCita.PENDIENTE);

      // Act
      await service.cancelar(CITA_ID, usuarioAutenticado, 'El paciente aviso');

      // Assert
      expect(primerCambio().motivo).toBe('El paciente aviso');
      expect(primerCambio().tipo).toBe(TipoCambio.CANCELADA);
    });

    it('deberia propagar TransicionEstadoInvalidaError sin escribir nada', async () => {
      // Arrange - confirmar una cita ya cancelada es ilegal
      prepararCita(EstadoCita.CANCELADA);

      // Act & Assert
      await expect(
        service.confirmar(CITA_ID, usuarioAutenticado),
      ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);

      // Ni la cita ni la bitacora se tocan
      expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
      expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
      expect(mockEventos.publicar).not.toHaveBeenCalled();
    });

    it('deberia lanzar CitaNoEncontradaError si la cita es de otro tenant', async () => {
      // Arrange - el repositorio filtra por tenant y no la encuentra
      mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(null);

      // Act & Assert
      await expect(
        service.confirmar(CITA_ID, usuarioAutenticado),
      ).rejects.toBeInstanceOf(CitaNoEncontradaError);

      // Assert - se busco acotado al tenant del token (y con bloqueo, en el tx)
      expect(mockCitaRepository.buscarPorIdParaActualizar).toHaveBeenCalledWith(
        CITA_ID,
        usuarioAutenticado.tenantId,
        'tx',
      );
    });

    it('deberia marcar asistencia desde confirmada', async () => {
      // Arrange
      prepararCita(EstadoCita.CONFIRMADA);

      // Act
      const result = await service.marcarAsistencia(
        CITA_ID,
        usuarioAutenticado,
      );

      // Assert
      expect(result.estado).toBe(EstadoCita.ASISTIO);
    });

    it('deberia guardar cita, bitacora y evento en la misma transaccion', async () => {
      // Arrange
      prepararCita(EstadoCita.PENDIENTE);

      // Act
      await service.confirmar(CITA_ID, usuarioAutenticado);

      // Assert - una sola transaccion, y ambas escrituras con su contexto
      expect(mockTx.run).toHaveBeenCalledTimes(1);
      expect(mockCitaRepository.guardar).toHaveBeenCalledWith(
        expect.any(Cita),
        'tx',
      );
      expect(mockCambioCitaRepository.registrar).toHaveBeenCalledWith(
        expect.any(CambioCita),
        'tx',
      );
      expect(mockEventos.publicar).toHaveBeenCalledWith(
        expect.objectContaining({ nombre: 'CitaConfirmada' }),
        'tx',
      );
    });
  });

  describe('reagendar', () => {
    const CITA_ID = 'cita-1';
    const INICIO_ORIGINAL = new Date('2026-08-25T14:00:00Z');
    const NUEVO_INICIO = '2026-08-26T16:00:00Z';

    const prepararConfirmada = () => {
      const cita = Cita.reconstituir({
        id: CITA_ID,
        inicio: INICIO_ORIGINAL,
        duracionMin: 30,
        tipoConsulta: 'Control',
        estado: EstadoCita.CONFIRMADA,
        tenantId: 'tenant-1',
        pacienteId: 'paciente-1',
        usuarioId: 'usuario-1',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
      mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(cita);
      mockCitaRepository.guardar.mockImplementation((c: Cita) =>
        Promise.resolve(c),
      );
      return cita;
    };

    it('deberia mover la cita y devolverla a pendiente', async () => {
      // Arrange
      prepararConfirmada();

      // Act
      const result = await service.reagendar(
        CITA_ID,
        { inicio: NUEVO_INICIO },
        usuarioAutenticado,
      );

      // Assert - misma cita, nueva hora, confirmacion invalidada
      expect(result.id).toBe(CITA_ID);
      expect(result.inicio).toEqual(new Date(NUEVO_INICIO));
      expect(result.estado).toBe(EstadoCita.PENDIENTE);
    });

    it('deberia dejar el antes y el despues en la bitacora (materia prima de RF-08)', async () => {
      // Arrange
      prepararConfirmada();

      // Act
      await service.reagendar(
        CITA_ID,
        { inicio: NUEVO_INICIO, motivo: 'Choque de agenda' },
        usuarioAutenticado,
      );

      // Assert
      const cambio = (
        mockCambioCitaRepository.registrar.mock
          .calls as unknown as CambioCita[][]
      )[0][0];
      expect(cambio.tipo).toBe(TipoCambio.REAGENDADA);
      expect(cambio.inicioAnterior).toEqual(INICIO_ORIGINAL);
      expect(cambio.inicioNuevo).toEqual(new Date(NUEVO_INICIO));
      expect(cambio.motivo).toBe('Choque de agenda');
      expect(cambio.estadoAnterior).toBe(EstadoCita.CONFIRMADA);
      expect(cambio.estadoNuevo).toBe(EstadoCita.PENDIENTE);
    });

    it('deberia publicar el hecho con la hora anterior', async () => {
      // Arrange
      prepararConfirmada();

      // Act
      await service.reagendar(
        CITA_ID,
        { inicio: NUEVO_INICIO },
        usuarioAutenticado,
      );

      // Assert - US-03 y US-05 se enchufaran a este hecho sin tocar el caso de uso
      const [evento, txPublicado] = llamadasPublicar()[0];
      expect(txPublicado).toBe('tx');
      expect(evento.nombre).toBe('CitaReagendada');
      expect(evento.tenantId).toBe('tenant-1');
      expect(evento.payload.citaId).toBe(CITA_ID);
      expect(evento.payload.inicioAnterior).toEqual(INICIO_ORIGINAL);
    });
  });

  describe('citasDeHoy', () => {
    const reconstituir = (id: string, pacienteId: string, inicio: Date): Cita =>
      Cita.reconstituir({
        id,
        inicio,
        duracionMin: 30,
        tipoConsulta: 'Control',
        estado: EstadoCita.CONFIRMADA,
        tenantId: 'tenant-1',
        pacienteId,
        usuarioId: 'usuario-1',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });

    it('debería consultar el repositorio con el tenantId y usuarioId del token', async () => {
      // Arrange
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue([]);

      // Act
      await service.citasDeHoy(usuarioAutenticado);

      // Assert
      expect(
        mockCitaRepository.buscarDelDiaPorProfesional,
      ).toHaveBeenCalledTimes(1);
      const [tenantId, usuarioId, dia] = (
        mockCitaRepository.buscarDelDiaPorProfesional.mock.calls as unknown as [
          string,
          string,
          Date,
        ][]
      )[0];
      expect(tenantId).toBe(usuarioAutenticado.tenantId);
      expect(usuarioId).toBe(usuarioAutenticado.userId);
      expect(dia).toBeInstanceOf(Date);
    });

    it('debería mapear cada cita a CitaDashboardDto con la hora "HH:mm" en la zona de la clínica', async () => {
      // Arrange — 18:05Z = 14:05 en America/Santiago (UTC-4). Instante UTC
      // explícito: el test es determinista sin importar la TZ de la máquina.
      const inicio = new Date('2026-06-30T18:05:00Z');
      const cita = reconstituir('cita-1', 'paciente-1', inicio);
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue([cita]);
      mockPacienteRepository.buscarPorIds.mockResolvedValue([
        {
          id: 'paciente-1',
          nombre: 'Ana Pérez',
          contacto: 'ana@mail.com',
          consentimiento: true,
          tenantId: 'tenant-1',
        },
      ]);

      // Act
      const result = await service.citasDeHoy(usuarioAutenticado);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0]).toBeInstanceOf(CitaDashboardDto);
      expect(result[0].hora).toBe('14:05');
      expect(result[0].pacienteNombre).toBe('Ana Pérez');
      expect(result[0].id).toBe('cita-1');
      expect(result[0].estado).toBe(EstadoCita.CONFIRMADA);
    });

    it('debería resolver los nombres de paciente SIN N+1: un solo buscarPorIds con ids únicos', async () => {
      // Arrange — 3 citas pero solo 2 pacientes distintos
      const base = new Date();
      base.setHours(9, 0, 0, 0);
      const citas = [
        reconstituir('c1', 'paciente-A', base),
        reconstituir('c2', 'paciente-A', new Date(base.getTime() + 60000)),
        reconstituir('c3', 'paciente-B', new Date(base.getTime() + 120000)),
      ];
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue(citas);
      mockPacienteRepository.buscarPorIds.mockImplementation((ids: string[]) =>
        Promise.resolve(
          ids.map((id) => ({
            id,
            nombre: id === 'paciente-A' ? 'Ana' : 'Beto',
            contacto: 'x',
            consentimiento: true,
            tenantId: 'tenant-1',
          })),
        ),
      );

      // Act
      const result = await service.citasDeHoy(usuarioAutenticado);

      // Assert — 3 citas, pero UNA consulta con los 2 ids únicos
      expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledTimes(1);
      expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledWith(
        ['paciente-A', 'paciente-B'],
        'tenant-1',
        undefined,
      );
      expect(mockPacienteRepository.buscarPorId).not.toHaveBeenCalled();
      expect(result.map((c) => c.pacienteNombre)).toEqual([
        'Ana',
        'Ana',
        'Beto',
      ]);
    });

    it('debería usar "Paciente" como nombre por defecto cuando el paciente no se resuelve', async () => {
      // Arrange
      const inicio = new Date();
      inicio.setHours(8, 0, 0, 0);
      const cita = reconstituir('cita-1', 'paciente-fantasma', inicio);
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue([cita]);
      // El id no vuelve del lote (inexistente u otro tenant).
      mockPacienteRepository.buscarPorIds.mockResolvedValue([]);

      // Act
      const result = await service.citasDeHoy(usuarioAutenticado);

      // Assert
      expect(result[0].pacienteNombre).toBe('Paciente');
    });

    it('debería preservar el orden que entrega el repositorio (ASC)', async () => {
      // Arrange — el repo ya devuelve en orden ASC; el service debe respetarlo
      const base = new Date();
      base.setHours(9, 0, 0, 0);
      const citas = [
        reconstituir('c1', 'paciente-A', base),
        reconstituir('c2', 'paciente-B', new Date(base.getTime() + 3600000)),
        reconstituir('c3', 'paciente-C', new Date(base.getTime() + 7200000)),
      ];
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue(citas);
      mockPacienteRepository.buscarPorIds.mockImplementation((ids: string[]) =>
        Promise.resolve(
          ids.map((id) => ({
            id,
            nombre: id,
            contacto: 'x',
            consentimiento: true,
            tenantId: 'tenant-1',
          })),
        ),
      );

      // Act
      const result = await service.citasDeHoy(usuarioAutenticado);

      // Assert
      expect(result.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    });

    it('debería devolver una lista vacía cuando no hay citas del día', async () => {
      // Arrange
      mockCitaRepository.buscarDelDiaPorProfesional.mockResolvedValue([]);

      // Act
      const result = await service.citasDeHoy(usuarioAutenticado);

      // Assert
      expect(result).toEqual([]);
      expect(mockPacienteRepository.buscarPorIds).not.toHaveBeenCalled();
    });
  });

  describe('detalle (US-02.08)', () => {
    const citaEn = (estado: EstadoCita): Cita =>
      Cita.reconstituir({
        id: 'cita-1',
        // 18:05Z = 15:05 en America/Santiago (UTC-3 en septiembre).
        inicio: new Date('2026-09-25T18:05:00Z'),
        duracionMin: 45,
        tipoConsulta: 'Control',
        estado,
        tenantId: 'tenant-1',
        pacienteId: 'paciente-1',
        usuarioId: 'otro-profesional',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });

    const paciente = {
      id: 'paciente-1',
      rut: '123456785',
      nombre: 'Ana Pérez',
      telefono: '+56 9 1111 1111',
      correo: null,
      consentimiento: true,
      tenantId: 'tenant-1',
    };

    it('carga la cita y el paciente por el tenant del token (no filtra por profesional)', async () => {
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.PENDIENTE),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      await service.detalle('cita-1', usuarioAutenticado);

      expect(mockCitaRepository.buscarPorId).toHaveBeenCalledWith(
        'cita-1',
        usuarioAutenticado.tenantId,
        undefined,
      );
      expect(mockPacienteRepository.buscarPorId).toHaveBeenCalledWith(
        'paciente-1',
        usuarioAutenticado.tenantId,
      );
    });

    it('arma el detalle: hora en zona de la clínica, RUT formateado y acciones de la entidad', async () => {
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.CONFIRMADA),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      const result = await service.detalle('cita-1', usuarioAutenticado);

      expect(result).toBeInstanceOf(CitaDetalleDto);
      expect(result).toEqual({
        id: 'cita-1',
        estado: EstadoCita.CONFIRMADA,
        inicio: new Date('2026-09-25T18:05:00Z'),
        hora: '15:05',
        duracionMin: 45,
        tipoConsulta: 'Control',
        paciente: {
          id: 'paciente-1',
          nombre: 'Ana Pérez',
          rut: '12.345.678-5',
          telefono: '+56 9 1111 1111',
          correo: null,
        },
        accionesPermitidas: [
          'cancelar',
          'reagendar',
          'asistencia',
          'inasistencia',
          'editar',
        ],
        // Fase 3 (G3), aditivo: la bitácora del doble está vacía.
        confirmadaPor: null,
        canceladaPor: null,
        // US-08: confirmada, sin cierre que corregir.
        corregibleHasta: null,
      });
    });

    it('no expone tenantId, usuarioId ni consentimiento', async () => {
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.PENDIENTE),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      const result = await service.detalle('cita-1', usuarioAutenticado);

      expect(result).not.toHaveProperty('tenantId');
      expect(result).not.toHaveProperty('usuarioId');
      expect(result.paciente).not.toHaveProperty('tenantId');
      expect(result.paciente).not.toHaveProperty('consentimiento');
    });

    it('lanza CitaNoEncontradaError si la cita no existe o es de otro tenant', async () => {
      mockCitaRepository.buscarPorId.mockResolvedValue(null);

      await expect(
        service.detalle('cita-x', usuarioAutenticado),
      ).rejects.toBeInstanceOf(CitaNoEncontradaError);
      expect(mockPacienteRepository.buscarPorId).not.toHaveBeenCalled();
    });

    it('debería lanzar el MISMO error cuando la cita es de otro tenant que cuando no existe', async () => {
      // Arrange: repositorio que filtra por tenant de verdad. La cita vive en
      // tenant-2; el usuario autenticado es de tenant-1.
      const deOtroTenant = Cita.reconstituir({
        id: 'cita-1',
        inicio: new Date('2026-09-25T18:05:00Z'),
        duracionMin: 45,
        tipoConsulta: 'Control',
        estado: EstadoCita.PENDIENTE,
        tenantId: 'tenant-2',
        pacienteId: 'paciente-2',
        usuarioId: 'usuario-2',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date(),
        actualizadoEn: new Date(),
      });
      mockCitaRepository.buscarPorId.mockImplementation(
        (id: string, tenantId: string) =>
          Promise.resolve(
            id === deOtroTenant.id && tenantId === deOtroTenant.tenantId
              ? deOtroTenant
              : null,
          ),
      );

      // Act
      const errorOtroTenant = await service
        .detalle('cita-1', usuarioAutenticado)
        .catch((e: unknown) => e);
      mockCitaRepository.buscarPorId.mockResolvedValue(null);
      const errorInexistente = await service
        .detalle('cita-1', usuarioAutenticado)
        .catch((e: unknown) => e);

      // Assert: misma clase y mismo mensaje; nada delata que existe en otro lado.
      expect(errorOtroTenant).toBeInstanceOf(CitaNoEncontradaError);
      expect(errorInexistente).toBeInstanceOf(CitaNoEncontradaError);
      expect((errorOtroTenant as Error).message).toBe(
        (errorInexistente as Error).message,
      );
      expect((errorOtroTenant as Error).message).not.toMatch(/tenant/i);
      expect(mockPacienteRepository.buscarPorId).not.toHaveBeenCalled();
    });

    it('debería serializar sin tenantId, usuarioId, consentimiento ni RUT canónico cuando se envía por HTTP', async () => {
      // Arrange
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.PENDIENTE),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      // Act: lo que realmente viaja es el JSON, no la instancia.
      const json = JSON.stringify(
        await service.detalle('cita-1', usuarioAutenticado),
      );

      // Assert: ni las claves ni sus valores aparecen en el cuerpo.
      expect(json).not.toMatch(/tenantId|usuarioId|consentimiento/);
      expect(json).not.toContain('tenant-1');
      expect(json).not.toContain('otro-profesional');
      expect(json).not.toContain('"123456785"');
      expect(json).toContain('"rut":"12.345.678-5"');
    });

    it('debería devolver rut y correo en null cuando el paciente no tiene RUT ni correo', async () => {
      // Arrange: el alta manual admite pacientes sin RUT (ADR-09 §3).
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.PENDIENTE),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue({
        ...paciente,
        rut: null,
        correo: undefined,
      });

      // Act
      const result = await service.detalle('cita-1', usuarioAutenticado);

      // Assert
      expect(result.paciente.rut).toBeNull();
      expect(result.paciente.correo).toBeNull();
    });

    it('debería transportar las acciones que calcula la entidad sin recalcularlas', async () => {
      // Arrange: la entidad responde algo que ninguna tabla del service daría
      // para "pendiente". Si el service calculara por su cuenta, no coincidiría.
      const cita = citaEn(EstadoCita.PENDIENTE);
      const espia = jest
        .spyOn(cita, 'accionesPermitidas')
        .mockReturnValue(['editar']);
      mockCitaRepository.buscarPorId.mockResolvedValue(cita);
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      // Act
      const result = await service.detalle('cita-1', usuarioAutenticado);

      // Assert
      expect(espia).toHaveBeenCalledTimes(1);
      expect(result.accionesPermitidas).toEqual(['editar']);
    });

    it('debería ser de solo lectura: sin transacción, sin guardar, sin bitácora ni eventos', async () => {
      // Arrange
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.CONFIRMADA),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);

      // Act
      await service.detalle('cita-1', usuarioAutenticado);

      // Assert
      expect(mockTx.run).not.toHaveBeenCalled();
      expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
      expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
      expect(mockEventos.publicar).not.toHaveBeenCalled();
    });

    it('falla con un error interno (no 404) si el paciente de la cita no existe en su tenant', async () => {
      mockCitaRepository.buscarPorId.mockResolvedValue(
        citaEn(EstadoCita.PENDIENTE),
      );
      mockPacienteRepository.buscarPorId.mockResolvedValue(null);

      const promesa = service.detalle('cita-1', usuarioAutenticado);

      await expect(promesa).rejects.toThrow(/Integridad/);
      await expect(promesa).rejects.not.toBeInstanceOf(CitaNoEncontradaError);
    });
  });

  // -------------------------------------------------------------------------
  // Cierre de Fase 1 (ADR-11 + agenda por rango)
  // -------------------------------------------------------------------------

  // Cita reconstituida como la traeria el repositorio. Por defecto: del
  // profesional del token, pendiente, 50 minutos.
  const citaFase1 = (props: {
    id: string;
    inicio: string;
    duracionMin?: number;
    estado?: EstadoCita;
    usuarioId?: string;
    pacienteId?: string;
    creadoEn?: Date;
  }): Cita =>
    Cita.reconstituir({
      id: props.id,
      inicio: new Date(props.inicio),
      duracionMin: props.duracionMin ?? 50,
      tipoConsulta: 'Control',
      estado: props.estado ?? EstadoCita.PENDIENTE,
      tenantId: 'tenant-1',
      pacienteId: props.pacienteId ?? 'paciente-1',
      usuarioId: props.usuarioId ?? 'usuario-1',
      origen: OrigenCita.MANUAL,
      creadoEn: props.creadoEn ?? new Date('2026-09-01T00:00:00Z'),
      actualizadoEn: new Date('2026-09-01T00:00:00Z'),
    });

  // Argumentos tipados de la llamada `n` a buscarPorProfesionalEnRango.
  type ArgsRango = [
    string,
    string,
    Date,
    Date,
    { estados?: readonly EstadoCita[] } | undefined,
    unknown,
  ];
  const llamadaRango = (n = 0): ArgsRango =>
    (
      mockCitaRepository.buscarPorProfesionalEnRango.mock
        .calls as unknown as ArgsRango[]
    )[n];

  // Nombres de paciente: el doble devuelve un paciente por id pedido.
  const pacientesPorId = (nombres: Record<string, string>) =>
    mockPacienteRepository.buscarPorIds.mockImplementation((ids: string[]) =>
      Promise.resolve(
        ids
          .filter((id) => nombres[id] !== undefined)
          .map((id) => ({
            id,
            nombre: nombres[id],
            telefono: 'x',
            consentimiento: true,
            tenantId: 'tenant-1',
          })),
      ),
    );

  describe('resumenesPorIds (bandeja de solicitudes, Fase 3)', () => {
    const citaResumen = (id: string, estado: EstadoCita): Cita =>
      Cita.reconstituir({
        id,
        inicio: new Date('2026-10-20T13:00:00.000Z'),
        duracionMin: 45,
        tipoConsulta: 'Control (no debe salir)',
        estado,
        tenantId: 'tenant-1',
        pacienteId: 'paciente-1',
        usuarioId: 'usuario-1',
        origen: OrigenCita.MANUAL,
        creadoEn: new Date('2026-10-01T00:00:00Z'),
        actualizadoEn: new Date('2026-10-01T00:00:00Z'),
      });

    it('debería leer en UNA consulta los ids deduplicados, del tenant pedido y con el tx recibido', async () => {
      // Arrange
      mockCitaRepository.buscarPorIds.mockResolvedValue([
        citaResumen('cita-1', EstadoCita.PENDIENTE),
        citaResumen('cita-2', EstadoCita.CANCELADA),
      ]);

      // Act
      const resumenes = await service.resumenesPorIds(
        ['cita-1', 'cita-2', 'cita-1'],
        'tenant-1',
        'tx-lectura',
      );

      // Assert
      expect(mockCitaRepository.buscarPorIds).toHaveBeenCalledTimes(1);
      expect(mockCitaRepository.buscarPorIds).toHaveBeenCalledWith(
        ['cita-1', 'cita-2'],
        'tenant-1',
        'tx-lectura',
      );
      expect([...resumenes.keys()]).toEqual(['cita-1', 'cita-2']);
      expect(resumenes.get('cita-2')).toEqual({
        id: 'cita-2',
        inicio: new Date('2026-10-20T13:00:00.000Z'),
        duracionMin: 45,
        estado: EstadoCita.CANCELADA,
      });
    });

    it('no debería exponer paciente ni tipo de consulta', async () => {
      // Arrange
      mockCitaRepository.buscarPorIds.mockResolvedValue([
        citaResumen('cita-1', EstadoCita.PENDIENTE),
      ]);

      // Act
      const resumenes = await service.resumenesPorIds(['cita-1'], 'tenant-1');

      // Assert
      const json = JSON.stringify([...resumenes.values()]);
      expect(json).not.toContain('paciente');
      expect(json).not.toContain('tipoConsulta');
      expect(json).not.toContain('no debe salir');
    });

    it('debería omitir del mapa los ids que no vuelven (otro tenant o inexistente)', async () => {
      // Act
      const resumenes = await service.resumenesPorIds(['de-otro'], 'tenant-1');

      // Assert
      expect(resumenes.size).toBe(0);
    });

    it('no debería consultar con la lista vacía', async () => {
      // Act
      const resumenes = await service.resumenesPorIds([], 'tenant-1');

      // Assert
      expect(resumenes.size).toBe(0);
      expect(mockCitaRepository.buscarPorIds).not.toHaveBeenCalled();
    });
  });

  describe('listarEnRango (GET /citas?desde&hasta)', () => {
    it('debería aceptar un rango de 1 día (desde = hasta) y consultar [00:00, 00:00 del día siguiente) en APP_TZ', async () => {
      // Arrange — 22-sep-2026 en Santiago es UTC-3 (horario de verano).

      // Act
      const result = await service.listarEnRango(
        '2026-09-22',
        '2026-09-22',
        usuarioAutenticado,
      );

      // Assert
      expect(result).toEqual([]);
      expect(
        mockCitaRepository.buscarPorProfesionalEnRango,
      ).toHaveBeenCalledTimes(1);
      const [, , desde, hasta] = llamadaRango();
      expect(desde).toEqual(new Date('2026-09-22T03:00:00.000Z'));
      expect(hasta).toEqual(new Date('2026-09-23T03:00:00.000Z'));
    });

    it(`debería aceptar el máximo de ${MAX_DIAS_RANGO} días inclusivos`, async () => {
      // Arrange — 1-sep..12-oct = 30 + 12 = 42 días.
      expect(MAX_DIAS_RANGO).toBe(42);

      // Act
      await service.listarEnRango(
        '2026-09-01',
        '2026-10-12',
        usuarioAutenticado,
      );

      // Assert — 1-sep aún es invierno (UTC-4); 13-oct ya es verano (UTC-3).
      const [, , desde, hasta] = llamadaRango();
      expect(desde).toEqual(new Date('2026-09-01T04:00:00.000Z'));
      expect(hasta).toEqual(new Date('2026-10-13T03:00:00.000Z'));
    });

    it('debería lanzar RangoFechasInvalidoError cuando el rango tiene 43 días', async () => {
      // Act
      const promesa = service.listarEnRango(
        '2026-09-01',
        '2026-10-13',
        usuarioAutenticado,
      );

      // Assert
      await expect(promesa).rejects.toBeInstanceOf(RangoFechasInvalidoError);
      await expect(promesa).rejects.toThrow('El rango máximo es de 42 días');
      expect(
        mockCitaRepository.buscarPorProfesionalEnRango,
      ).not.toHaveBeenCalled();
    });

    it('debería lanzar RangoFechasInvalidoError cuando hasta es anterior a desde', async () => {
      // Act
      const promesa = service.listarEnRango(
        '2026-09-22',
        '2026-09-21',
        usuarioAutenticado,
      );

      // Assert
      await expect(promesa).rejects.toBeInstanceOf(RangoFechasInvalidoError);
      await expect(promesa).rejects.toThrow(
        'El parámetro "hasta" debe ser igual o posterior a "desde"',
      );
      expect(
        mockCitaRepository.buscarPorProfesionalEnRango,
      ).not.toHaveBeenCalled();
    });

    it('debería consultar con tenantId y usuarioId del token y SIN filtro de estado', async () => {
      // Act
      await service.listarEnRango(
        '2026-09-21',
        '2026-09-27',
        usuarioAutenticado,
      );

      // Assert — la agenda muestra todos los estados (opciones ausente)
      const [tenantId, usuarioId, , , opciones] = llamadaRango();
      expect(tenantId).toBe(usuarioAutenticado.tenantId);
      expect(usuarioId).toBe(usuarioAutenticado.userId);
      expect(opciones).toBeUndefined();
    });

    it('debería calcular bien los instantes en una semana que cruza el cambio de horario de septiembre en Chile', async () => {
      // Arrange — el domingo 6-sep-2026 a las 00:00 Santiago salta a las 01:00
      // (UTC-4 -> UTC-3). La semana 3..9-sep dura 7 días menos 1 hora.
      const antesDelSalto = citaFase1({
        id: 'c-sabado-noche',
        // 23:30 del sábado 5-sep (UTC-4)
        inicio: '2026-09-06T03:30:00Z',
      });
      const primeraDelDomingo = citaFase1({
        id: 'c-domingo',
        // 01:00 del domingo 6-sep: el día empieza a esa hora (UTC-3)
        inicio: '2026-09-06T04:00:00Z',
      });
      mockCitaRepository.buscarPorProfesionalEnRango.mockResolvedValue([
        antesDelSalto,
        primeraDelDomingo,
      ]);

      // Act
      const result = await service.listarEnRango(
        '2026-09-03',
        '2026-09-09',
        usuarioAutenticado,
      );

      // Assert — extremos: 00:00 del 3-sep (UTC-4) y 00:00 del 10-sep (UTC-3)
      const [, , desde, hasta] = llamadaRango();
      expect(desde).toEqual(new Date('2026-09-03T04:00:00.000Z'));
      expect(hasta).toEqual(new Date('2026-09-10T03:00:00.000Z'));
      expect(hasta.getTime() - desde.getTime()).toBe((7 * 24 - 1) * 3_600_000);

      // Assert — `fecha` y `hora` proyectadas en la zona de la clínica
      expect(result.map((c) => [c.id, c.fecha, c.hora])).toEqual([
        ['c-sabado-noche', '2026-09-05', '23:30'],
        ['c-domingo', '2026-09-06', '01:00'],
      ]);
    });

    it('debería consultar el día del salto (6-sep) como un día de 23 horas que empieza a las 01:00', async () => {
      // Act
      await service.listarEnRango(
        '2026-09-06',
        '2026-09-06',
        usuarioAutenticado,
      );

      // Assert
      const [, , desde, hasta] = llamadaRango();
      expect(desde).toEqual(new Date('2026-09-06T04:00:00.000Z'));
      expect(hasta).toEqual(new Date('2026-09-07T03:00:00.000Z'));
    });

    it('debería preservar el orden del repositorio y mapear a CitaDashboardDto con fecha', async () => {
      // Arrange — el repositorio ya ordena por inicio ASC, creadoEn ASC
      const citas = [
        citaFase1({ id: 'c1', inicio: '2026-09-22T13:00:00Z' }),
        citaFase1({
          id: 'c2',
          inicio: '2026-09-22T13:00:00Z',
          pacienteId: 'paciente-2',
          estado: EstadoCita.CANCELADA,
        }),
        citaFase1({ id: 'c3', inicio: '2026-09-24T21:00:00Z' }),
      ];
      mockCitaRepository.buscarPorProfesionalEnRango.mockResolvedValue(citas);
      pacientesPorId({ 'paciente-1': 'Ana', 'paciente-2': 'Beto' });

      // Act
      const result = await service.listarEnRango(
        '2026-09-21',
        '2026-09-27',
        usuarioAutenticado,
      );

      // Assert
      expect(result.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
      expect(result[0]).toBeInstanceOf(CitaDashboardDto);
      expect(result[0]).toEqual({
        id: 'c1',
        pacienteNombre: 'Ana',
        fecha: '2026-09-22',
        hora: '10:00',
        inicio: new Date('2026-09-22T13:00:00Z'),
        duracionMin: 50,
        tipoConsulta: 'Control',
        estado: EstadoCita.PENDIENTE,
      });
      expect(result[1].estado).toBe(EstadoCita.CANCELADA);
      expect(result[1].pacienteNombre).toBe('Beto');
    });

    it('debería resolver los nombres con UN solo buscarPorIds (ids únicos) y sin transacción', async () => {
      // Arrange — 3 citas, 2 pacientes
      mockCitaRepository.buscarPorProfesionalEnRango.mockResolvedValue([
        citaFase1({ id: 'c1', inicio: '2026-09-22T13:00:00Z' }),
        citaFase1({ id: 'c2', inicio: '2026-09-22T14:00:00Z' }),
        citaFase1({
          id: 'c3',
          inicio: '2026-09-22T15:00:00Z',
          pacienteId: 'paciente-2',
        }),
      ]);
      pacientesPorId({ 'paciente-1': 'Ana', 'paciente-2': 'Beto' });

      // Act
      await service.listarEnRango(
        '2026-09-22',
        '2026-09-22',
        usuarioAutenticado,
      );

      // Assert
      expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledTimes(1);
      expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledWith(
        ['paciente-1', 'paciente-2'],
        'tenant-1',
        undefined,
      );
      expect(mockPacienteRepository.buscarPorId).not.toHaveBeenCalled();
      expect(mockTx.run).not.toHaveBeenCalled();
    });
  });

  describe('avisos de solapamiento (ADR-11)', () => {
    const CITA_ID = 'cita-1';

    // La cita que se opera: 22-sep 10:00-10:50 en Santiago.
    const INICIO = '2026-09-22T13:00:00Z';

    const prepararExistente = (
      estado: EstadoCita,
      usuarioId = 'usuario-1',
    ): Cita => {
      const cita = citaFase1({
        id: CITA_ID,
        inicio: INICIO,
        estado,
        usuarioId,
      });
      mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(cita);
      mockCitaRepository.guardar.mockImplementation((c: Cita) =>
        Promise.resolve(c),
      );
      return cita;
    };

    const prepararAlta = () => {
      mockPacienteRepository.buscarPorId.mockResolvedValue({
        id: 'paciente-1',
        rut: '111111111',
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((c: Cita) => {
        c.id = CITA_ID;
        return Promise.resolve(c);
      });
    };

    const dtoAlta: CrearCitaDto = {
      inicio: INICIO,
      duracionMin: 50,
      tipoConsulta: 'Control',
      pacienteId: 'paciente-1',
    };

    describe('presencia según la operación', () => {
      it('debería incluir avisos con lista vacía al crear cuando no hay choque', async () => {
        // Arrange
        prepararAlta();

        // Act
        const result = await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert
        expect(result.avisos).toBeInstanceOf(AvisosCitaDto);
        expect(result.avisos).toEqual(SIN_AVISOS);
      });

      it('debería incluir avisos al reagendar', async () => {
        // Arrange
        prepararExistente(EstadoCita.CONFIRMADA);

        // Act
        const result = await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        expect(result).toHaveProperty('avisos', SIN_AVISOS);
      });

      it('debería incluir avisos al editar', async () => {
        // Arrange
        prepararExistente(EstadoCita.PENDIENTE);

        // Act
        const result = await service.editar(
          CITA_ID,
          { duracionMin: 90 },
          usuarioAutenticado,
        );

        // Assert
        expect(result).toHaveProperty('avisos', SIN_AVISOS);
      });

      it.each([
        [
          'confirmar',
          EstadoCita.PENDIENTE,
          (s: CitasService, u: AuthenticatedUser) => s.confirmar(CITA_ID, u),
        ],
        [
          'cancelar',
          EstadoCita.PENDIENTE,
          (s: CitasService, u: AuthenticatedUser) =>
            s.cancelar(CITA_ID, u, 'motivo'),
        ],
        [
          'marcarAsistencia',
          EstadoCita.CONFIRMADA,
          (s: CitasService, u: AuthenticatedUser) =>
            s.marcarAsistencia(CITA_ID, u),
        ],
        [
          'marcarInasistencia',
          EstadoCita.CONFIRMADA,
          (s: CitasService, u: AuthenticatedUser) =>
            s.marcarInasistencia(CITA_ID, u),
        ],
      ])(
        'NO debería incluir la clave avisos ni consultar solapamientos al %s',
        async (_nombre, estadoInicial, operar) => {
          // Arrange
          prepararExistente(estadoInicial);

          // Act
          const result = await operar(service, usuarioAutenticado);

          // Assert — no se calcula y NO viaja en el JSON. Nota: con target
          // ES2023 los campos declarados de la clase existen como propiedad
          // propia con valor `undefined`; lo que importa es el cable.
          expect(result.avisos).toBeUndefined();
          expect(JSON.stringify(result)).not.toContain('avisos');
          expect(
            mockCitaRepository.buscarPorProfesionalEnRango,
          ).not.toHaveBeenCalled();
          expect(mockHorario.fueraDeHorario).not.toHaveBeenCalled();
        },
      );
    });

    describe('fuera del horario de atención (ADR-18)', () => {
      beforeEach(() => mockHorario.fueraDeHorario.mockResolvedValue(true));

      it('al crear: avisa y crea igual, consultando la ventana de la cita en el mismo tx', async () => {
        // Arrange
        prepararAlta();

        // Act
        const result = await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert
        expect(result.id).toBe(CITA_ID);
        expect(result.avisos).toEqual({
          solapamientos: [],
          fueraDeHorario: true,
        });
        expect(mockHorario.fueraDeHorario).toHaveBeenCalledWith(
          'tenant-1',
          'usuario-1',
          new Date(INICIO),
          50,
          'tx',
        );
      });

      it('al reagendar: mira la hora NUEVA y el horario del DUEÑO de la cita', async () => {
        // Arrange — un colega del tenant mueve una cita ajena
        prepararExistente(EstadoCita.CONFIRMADA, 'otro-profesional');

        // Act
        const result = await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        expect(result.avisos?.fueraDeHorario).toBe(true);
        expect(mockHorario.fueraDeHorario).toHaveBeenCalledWith(
          'tenant-1',
          'otro-profesional',
          new Date('2026-09-23T13:00:00Z'),
          50,
          'tx',
        );
      });

      it('al editar: mira la duración NUEVA', async () => {
        // Arrange
        prepararExistente(EstadoCita.PENDIENTE);

        // Act
        const result = await service.editar(
          CITA_ID,
          { duracionMin: 120 },
          usuarioAutenticado,
        );

        // Assert
        expect(result.avisos?.fueraDeHorario).toBe(true);
        expect(mockHorario.fueraDeHorario).toHaveBeenCalledWith(
          'tenant-1',
          'usuario-1',
          new Date(INICIO),
          120,
          'tx',
        );
      });
    });

    describe('pre-filtro del repositorio', () => {
      it('debería pre-filtrar con ESTADOS_VIGENTES, ventana [inicio - 1440 min, fin) y el mismo tx al crear', async () => {
        // Arrange
        prepararAlta();

        // Act
        await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert
        expect(DURACION_MAXIMA_MIN).toBe(1440);
        expect(
          mockCitaRepository.buscarPorProfesionalEnRango,
        ).toHaveBeenCalledWith(
          'tenant-1',
          'usuario-1',
          new Date('2026-09-21T13:00:00.000Z'), // inicio - 24h
          new Date('2026-09-22T13:50:00.000Z'), // fin = inicio + 50 min
          { estados: ESTADOS_VIGENTES },
          'tx',
        );
      });

      it('debería usar la ventana de la cita YA reagendada (calculado después de mutar)', async () => {
        // Arrange
        prepararExistente(EstadoCita.CONFIRMADA);

        // Act
        await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-25T15:00:00Z' },
          usuarioAutenticado,
        );

        // Assert — ventana de la NUEVA hora, no de la original
        const [, , desde, hasta, opciones, tx] = llamadaRango();
        expect(desde).toEqual(new Date('2026-09-24T15:00:00.000Z'));
        expect(hasta).toEqual(new Date('2026-09-25T15:50:00.000Z'));
        expect(opciones).toEqual({ estados: ESTADOS_VIGENTES });
        expect(tx).toBe('tx');
      });

      it('debería usar el fin con la duración nueva al editar', async () => {
        // Arrange
        prepararExistente(EstadoCita.PENDIENTE);

        // Act
        await service.editar(CITA_ID, { duracionMin: 120 }, usuarioAutenticado);

        // Assert — fin = 13:00Z + 120 min
        const [, , , hasta] = llamadaRango();
        expect(hasta).toEqual(new Date('2026-09-22T15:00:00.000Z'));
      });

      it('debería comparar contra la agenda del DUEÑO de la cita (cita.usuarioId), no de quien hace la petición', async () => {
        // Arrange — un colega del tenant reagenda una cita ajena
        prepararExistente(EstadoCita.PENDIENTE, 'otro-profesional');

        // Act
        await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        const [tenantId, usuarioId] = llamadaRango();
        expect(tenantId).toBe('tenant-1');
        expect(usuarioId).toBe('otro-profesional');
        expect(usuarioId).not.toBe(usuarioAutenticado.userId);
      });

      it('debería calcular los avisos DESPUÉS de guardar la cita y registrar el cambio', async () => {
        // Arrange
        prepararAlta();

        // Act
        await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert — orden de invocación
        const ordenGuardar =
          mockCitaRepository.guardar.mock.invocationCallOrder[0];
        const ordenRegistrar =
          mockCambioCitaRepository.registrar.mock.invocationCallOrder[0];
        const ordenAvisos =
          mockCitaRepository.buscarPorProfesionalEnRango.mock
            .invocationCallOrder[0];
        expect(ordenGuardar).toBeLessThan(ordenAvisos);
        expect(ordenRegistrar).toBeLessThan(ordenAvisos);
      });

      it('debería calcular los avisos DESPUÉS de guardar también al reagendar', async () => {
        // Arrange
        prepararExistente(EstadoCita.PENDIENTE);

        // Act
        await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        expect(
          mockCitaRepository.guardar.mock.invocationCallOrder[0],
        ).toBeLessThan(
          mockCitaRepository.buscarPorProfesionalEnRango.mock
            .invocationCallOrder[0],
        );
      });
    });

    describe('decisión fina (Cita.chocaCon)', () => {
      it('debería excluir la propia cita, las pegadas y quedarse solo con los choques reales, en orden', async () => {
        // Arrange — el pre-filtro devuelve la propia cita (misma id) y otras
        prepararAlta();
        const choqueTemprano = citaFase1({
          id: 'choque-1',
          inicio: '2026-09-22T12:30:00Z', // 09:30-10:20 -> se cruza
          pacienteId: 'paciente-2',
        });
        const propia = citaFase1({ id: CITA_ID, inicio: INICIO });
        const choqueTardio = citaFase1({
          id: 'choque-2',
          inicio: '2026-09-22T13:40:00Z', // 10:40-11:30 -> se cruza
          pacienteId: 'paciente-3',
          estado: EstadoCita.CONFIRMADA,
        });
        const pegada = citaFase1({
          id: 'pegada',
          inicio: '2026-09-22T12:10:00Z', // 09:10-10:00 -> NO se cruza
        });
        mockCitaRepository.buscarPorProfesionalEnRango.mockResolvedValue([
          pegada,
          choqueTemprano,
          propia,
          choqueTardio,
        ]);
        pacientesPorId({ 'paciente-2': 'Beto', 'paciente-3': 'Carla' });

        // Act
        const result = await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert
        const solapamientos = result.avisos?.solapamientos ?? [];
        expect(solapamientos.map((s) => s.id)).toEqual([
          'choque-1',
          'choque-2',
        ]);
        expect(solapamientos[0]).toBeInstanceOf(CitaDashboardDto);
        expect(solapamientos[1]).toEqual({
          id: 'choque-2',
          pacienteNombre: 'Carla',
          fecha: '2026-09-22',
          hora: '10:40',
          inicio: new Date('2026-09-22T13:40:00Z'),
          duracionMin: 50,
          tipoConsulta: 'Control',
          estado: EstadoCita.CONFIRMADA,
        });
      });

      it('debería resolver los nombres de los solapamientos con UN solo buscarPorIds dentro del tx', async () => {
        // Arrange
        prepararExistente(EstadoCita.PENDIENTE);
        mockCitaRepository.buscarPorProfesionalEnRango.mockResolvedValue([
          citaFase1({
            id: 'a',
            inicio: '2026-09-23T12:30:00Z',
            pacienteId: 'paciente-2',
          }),
          citaFase1({
            id: 'b',
            inicio: '2026-09-23T13:10:00Z',
            pacienteId: 'paciente-2',
          }),
          citaFase1({
            id: 'c',
            inicio: '2026-09-23T13:20:00Z',
            pacienteId: 'paciente-3',
          }),
        ]);
        pacientesPorId({ 'paciente-2': 'Beto', 'paciente-3': 'Carla' });

        // Act
        const result = await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        expect(result.avisos?.solapamientos).toHaveLength(3);
        expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledTimes(1);
        expect(mockPacienteRepository.buscarPorIds).toHaveBeenCalledWith(
          ['paciente-2', 'paciente-3'],
          'tenant-1',
          'tx',
        );
      });

      it('no debería consultar pacientes cuando no hay solapamientos', async () => {
        // Arrange — solo vuelve la propia cita
        prepararExistente(EstadoCita.PENDIENTE);
        mockCitaRepository.buscarPorProfesionalEnRango.mockImplementation(() =>
          Promise.resolve([
            citaFase1({ id: CITA_ID, inicio: '2026-09-23T13:00:00Z' }),
          ]),
        );

        // Act
        const result = await service.reagendar(
          CITA_ID,
          { inicio: '2026-09-23T13:00:00Z' },
          usuarioAutenticado,
        );

        // Assert
        expect(result.avisos).toEqual(SIN_AVISOS);
        expect(mockPacienteRepository.buscarPorIds).not.toHaveBeenCalled();
      });
    });

    describe('crearCita / agendar', () => {
      it('debería abrir UNA sola transacción y delegar en agendar con ese tx y origen manual', async () => {
        // Arrange
        prepararAlta();
        const espiaAgendar = jest.spyOn(service, 'agendar');

        // Act
        const result = await service.crearCita(dtoAlta, usuarioAutenticado);

        // Assert
        expect(mockTx.run).toHaveBeenCalledTimes(1);
        expect(espiaAgendar).toHaveBeenCalledTimes(1);
        expect(espiaAgendar).toHaveBeenCalledWith(
          dtoAlta,
          usuarioAutenticado,
          'tx',
          OrigenCita.MANUAL,
        );
        expect(result).toBe(await espiaAgendar.mock.results[0].value);
        expect(primeraCitaGuardada().origen).toBe(OrigenCita.MANUAL);
      });

      it('agendar NO debería abrir otra transacción: usa en todo el tx que recibe', async () => {
        // Arrange — quien llama (la bandeja) ya tiene su transacción
        prepararAlta();
        const txExterna = { soy: 'tx-externa' };

        // Act
        const result = await service.agendar(
          dtoAlta,
          usuarioAutenticado,
          txExterna,
          OrigenCita.SOLICITUD_PUBLICA,
        );

        // Assert
        expect(mockTx.run).not.toHaveBeenCalled();
        expect(mockPacienteRepository.buscarPorId).toHaveBeenCalledWith(
          'paciente-1',
          'tenant-1',
          txExterna,
        );
        expect(mockCitaRepository.guardar).toHaveBeenCalledWith(
          expect.any(Cita),
          txExterna,
        );
        expect(mockCambioCitaRepository.registrar).toHaveBeenCalledWith(
          expect.any(CambioCita),
          txExterna,
        );
        expect(llamadaRango()[5]).toBe(txExterna);
        expect(mockEventos.publicar).toHaveBeenCalledTimes(1);
        const [evento, txPublicado] = llamadasPublicar()[0];
        expect(evento.nombre).toBe('CitaCreada');
        expect(txPublicado).toBe(txExterna);
        expect(result.avisos).toEqual(SIN_AVISOS);
        expect(result.paciente?.id).toBe('paciente-1');
        // El origen lo decide quien llama (US-07.01).
        expect(primeraCitaGuardada().origen).toBe(OrigenCita.SOLICITUD_PUBLICA);
      });

      it('agendar debería registrar el cambio "creada" y responder con el paciente', async () => {
        // Arrange
        prepararAlta();

        // Act
        const result = await service.agendar(
          dtoAlta,
          usuarioAutenticado,
          'tx',
          OrigenCita.MANUAL,
        );

        // Assert
        const cambio = (
          mockCambioCitaRepository.registrar.mock
            .calls as unknown as CambioCita[][]
        )[0][0];
        expect(cambio.tipo).toBe(TipoCambio.CREADA);
        expect(cambio.estadoNuevo).toBe(EstadoCita.PENDIENTE);
        expect(result.id).toBe(CITA_ID);
        expect(result.paciente?.rut).toBe('11.111.111-1');
      });
    });
  });

  // ADR-12 §2: el hecho se escribe en la MISMA transacción que el cambio. Se
  // verifica que cada caso de uso que publica lo hace dentro del callback de
  // `TransactionRunner.run`, con el contexto que ese callback recibe y después
  // de guardar la cita y su bitácora.
  describe('publicación de hechos dentro de la transacción (ADR-12 §2)', () => {
    const CITA_ID = 'cita-1';
    const txOperacion = { soy: 'tx-de-la-operacion' };

    // ¿Estaba el callback de `run` en curso cuando se llamó a `publicar`?
    let enTransaccion: boolean;
    let publicadoEnTransaccion: boolean[];

    const dtoAlta: CrearCitaDto = {
      inicio: '2026-09-22T13:00:00Z',
      duracionMin: 50,
      tipoConsulta: 'Control',
      pacienteId: 'paciente-1',
    };

    beforeEach(() => {
      enTransaccion = false;
      publicadoEnTransaccion = [];
      mockTx.run.mockImplementation(
        async (work: (tx: unknown) => Promise<unknown>) => {
          enTransaccion = true;
          try {
            return await work(txOperacion);
          } finally {
            enTransaccion = false;
          }
        },
      );
      mockEventos.publicar.mockImplementation(() => {
        publicadoEnTransaccion.push(enTransaccion);
        return Promise.resolve();
      });
      mockPacienteRepository.buscarPorId.mockResolvedValue({
        id: 'paciente-1',
        rut: '111111111',
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: 'ana@mail.com',
        consentimiento: true,
        tenantId: 'tenant-1',
      });
      mockCitaRepository.guardar.mockImplementation((c: Cita) => {
        if (!c.id) c.id = CITA_ID;
        return Promise.resolve(c);
      });
    });

    const prepararExistente = (estado: EstadoCita) =>
      mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
        Cita.reconstituir({
          id: CITA_ID,
          inicio: new Date('2026-09-22T13:00:00Z'),
          duracionMin: 50,
          tipoConsulta: 'Control',
          estado,
          tenantId: 'tenant-1',
          pacienteId: 'paciente-1',
          usuarioId: 'usuario-1',
          origen: OrigenCita.MANUAL,
          creadoEn: new Date(),
          actualizadoEn: new Date(),
        }),
      );

    it.each<[string, EstadoCita | null, (s: CitasService) => Promise<unknown>]>(
      [
        ['CitaCreada', null, (s) => s.crearCita(dtoAlta, usuarioAutenticado)],
        [
          'CitaConfirmada',
          EstadoCita.PENDIENTE,
          (s) => s.confirmar(CITA_ID, usuarioAutenticado),
        ],
        [
          'CitaCancelada',
          EstadoCita.PENDIENTE,
          (s) => s.cancelar(CITA_ID, usuarioAutenticado, 'Aviso'),
        ],
        [
          'CitaAsistida',
          EstadoCita.CONFIRMADA,
          (s) => s.marcarAsistencia(CITA_ID, usuarioAutenticado),
        ],
        [
          'CitaNoAsistida',
          EstadoCita.CONFIRMADA,
          (s) => s.marcarInasistencia(CITA_ID, usuarioAutenticado),
        ],
        [
          'CitaReagendada',
          EstadoCita.CONFIRMADA,
          (s) =>
            s.reagendar(
              CITA_ID,
              { inicio: '2026-09-23T13:00:00Z' },
              usuarioAutenticado,
            ),
        ],
        [
          'CitaEditada',
          EstadoCita.PENDIENTE,
          (s) => s.editar(CITA_ID, { duracionMin: 30 }, usuarioAutenticado),
        ],
      ],
    )(
      '%s: se publica una vez, dentro del callback, con SU tx y después de guardar',
      async (nombre, estadoInicial, operar) => {
        // Arrange
        if (estadoInicial) prepararExistente(estadoInicial);

        // Act
        await operar(service);

        // Assert — una transacción y un hecho, publicado mientras estaba abierta
        expect(mockTx.run).toHaveBeenCalledTimes(1);
        expect(mockEventos.publicar).toHaveBeenCalledTimes(1);
        expect(publicadoEnTransaccion).toEqual([true]);
        const [evento, txPublicado] = llamadasPublicar()[0];
        expect(evento.nombre).toBe(nombre);
        expect(txPublicado).toBe(txOperacion);
        // Después de la cita y de su bitácora, en ese mismo tx
        const ordenPublicar = mockEventos.publicar.mock.invocationCallOrder[0];
        expect(
          mockCitaRepository.guardar.mock.invocationCallOrder[0],
        ).toBeLessThan(ordenPublicar);
        expect(
          mockCambioCitaRepository.registrar.mock.invocationCallOrder[0],
        ).toBeLessThan(ordenPublicar);
      },
    );

    it('si algo falla DESPUÉS de publicar, el error sale del callback: el hecho se revierte con la cita', async () => {
      // Arrange — `calcularAvisos`, último paso de `agendar`, falla
      const fallo = new Error('fallo al calcular avisos');
      mockCitaRepository.buscarPorProfesionalEnRango.mockRejectedValue(fallo);

      // Act & Assert
      await expect(service.crearCita(dtoAlta, usuarioAutenticado)).rejects.toBe(
        fallo,
      );
      expect(publicadoEnTransaccion).toEqual([true]);
      // `run` recibe el rechazo de su callback: el adaptador real hace ROLLBACK
      // de la cita, la bitácora y la fila de `eventos_salida` a la vez.
      await expect(
        mockTx.run.mock.results[0].value as Promise<unknown>,
      ).rejects.toBe(fallo);
    });
  });

  // -------------------------------------------------------------------------
  // Fase 3 (ADR-10 §3): actor, FOR NO KEY UPDATE, acciones del paciente, bandeja
  // -------------------------------------------------------------------------

  describe('Fase 3: refactor del actor y acciones del paciente', () => {
    const CITA_ID = 'cita-1';
    const DUENO = 'dueno-de-la-cita';
    const ENLACE_ID = 'enlace-1';
    // Reloj del servicio: una hora antes del inicio de la cita.
    const INICIO = new Date('2026-10-20T13:00:00Z');
    const ANTES = new Date('2026-10-20T12:00:00Z');
    const HASH = 'a'.repeat(64);

    let reloj: Date;
    let conReloj: CitasService;

    const citaDe = (estado: EstadoCita, usuarioId = DUENO): Cita =>
      Cita.reconstituir({
        id: CITA_ID,
        inicio: INICIO,
        duracionMin: 50,
        tipoConsulta: 'Control',
        estado,
        tenantId: 'tenant-1',
        pacienteId: 'paciente-1',
        usuarioId,
        origen: OrigenCita.MANUAL,
        creadoEn: new Date('2026-10-01T00:00:00Z'),
        actualizadoEn: new Date('2026-10-01T00:00:00Z'),
      });

    const enlaceDe = (
      props: Partial<{
        citaId: string;
        tenantId: string;
        revocadoEn: Date | null;
      }> = {},
    ): EnlaceCita =>
      EnlaceCita.reconstituir({
        id: ENLACE_ID,
        citaId: props.citaId ?? CITA_ID,
        tenantId: props.tenantId ?? 'tenant-1',
        version: 1,
        tokenHash: HASH,
        emitidoEn: new Date('2026-10-19T12:00:00Z'),
        revocadoEn: props.revocadoEn ?? null,
        motivoRevocacion: null,
        revocadoPor: null,
        primeraAperturaEn: null,
      });

    const primerCambio = (): CambioCita =>
      (
        mockCambioCitaRepository.registrar.mock
          .calls as unknown as CambioCita[][]
      )[0][0];

    beforeEach(() => {
      reloj = ANTES;
      conReloj = new CitasService(
        mockCitaRepository,
        mockCambioCitaRepository,
        mockPacienteRepository,
        mockPacientesService as unknown as PacientesService,
        mockTx,
        mockEventos,
        'America/Santiago',
        mockHorario,
        () => reloj,
      );
      mockCitaRepository.guardar.mockImplementation((c: Cita) =>
        Promise.resolve(c),
      );
    });

    describe('mutaciones del profesional', () => {
      it('debería cargar la cita con FOR NO KEY UPDATE, en el tx y con el tenant del token (nunca sin bloqueo)', async () => {
        // Arrange
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );

        // Act
        await conReloj.confirmar(CITA_ID, usuarioAutenticado);

        // Assert
        expect(
          mockCitaRepository.buscarPorIdParaActualizar,
        ).toHaveBeenCalledWith(CITA_ID, 'tenant-1', 'tx');
        expect(mockCitaRepository.buscarPorId).not.toHaveBeenCalled();
      });

      it('debería registrar actor profesional (usuario del token) y publicar el hecho con el DUEÑO como usuarioId', async () => {
        // Arrange — un colega del tenant confirma una cita ajena
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );

        // Act
        await conReloj.confirmar(CITA_ID, usuarioAutenticado);

        // Assert — bitácora: quién lo hizo
        expect(primerCambio().actorTipo).toBe(ActorCambio.PROFESIONAL);
        expect(primerCambio().actorId).toBe(usuarioAutenticado.userId);
        // Assert — hecho: de quién es la cita y quién lo hizo
        const [evento] = llamadasPublicar()[0];
        expect(evento.payload.usuarioId).toBe(DUENO);
        expect(evento.payload.actor).toEqual({
          tipo: 'profesional',
          id: usuarioAutenticado.userId,
        });
      });

      it('al crear, el hecho lleva actor profesional y usuarioId = dueño (= usuario del token)', async () => {
        // Arrange
        mockPacienteRepository.buscarPorId.mockResolvedValue({
          id: 'paciente-1',
          rut: null,
          nombre: 'Ana',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          consentimiento: true,
          tenantId: 'tenant-1',
        });
        mockCitaRepository.guardar.mockImplementation((c: Cita) => {
          c.id = CITA_ID;
          return Promise.resolve(c);
        });

        // Act
        await conReloj.crearCita(
          {
            inicio: '2026-10-20T13:00:00Z',
            duracionMin: 50,
            tipoConsulta: 'Control',
            pacienteId: 'paciente-1',
          },
          usuarioAutenticado,
        );

        // Assert
        const [evento] = llamadasPublicar()[0];
        expect(evento.payload).toMatchObject({
          usuarioId: usuarioAutenticado.userId,
          actor: { tipo: 'profesional', id: usuarioAutenticado.userId },
        });
        expect(primerCambio().actorTipo).toBe(ActorCambio.PROFESIONAL);
      });
    });

    describe('confirmarComoPaciente', () => {
      it('debería confirmar la cita YA bloqueada, sin recargarla ni abrir otra transacción', async () => {
        // Arrange
        const cita = citaDe(EstadoCita.PENDIENTE);
        const txPortal = { soy: 'tx-del-portal' };

        // Act
        const resultado = await conReloj.confirmarComoPaciente(
          cita,
          enlaceDe(),
          txPortal,
        );

        // Assert
        expect(resultado.estado).toBe(EstadoCita.CONFIRMADA);
        expect(mockTx.run).not.toHaveBeenCalled();
        expect(mockCitaRepository.buscarPorId).not.toHaveBeenCalled();
        expect(
          mockCitaRepository.buscarPorIdParaActualizar,
        ).not.toHaveBeenCalled();
        expect(mockCitaRepository.guardar).toHaveBeenCalledWith(cita, txPortal);
        expect(mockCambioCitaRepository.registrar).toHaveBeenCalledWith(
          expect.any(CambioCita),
          txPortal,
        );
        expect(llamadasPublicar()[0][1]).toBe(txPortal);
      });

      it('debería dejar en la bitácora actor paciente con actor_id = id del enlace', async () => {
        // Act
        await conReloj.confirmarComoPaciente(
          citaDe(EstadoCita.PENDIENTE),
          enlaceDe(),
          'tx',
        );

        // Assert
        const cambio = primerCambio();
        expect(cambio.tipo).toBe(TipoCambio.CONFIRMADA);
        expect(cambio.actorTipo).toBe(ActorCambio.PACIENTE);
        expect(cambio.actorId).toBe(ENLACE_ID);
        expect(cambio.estadoAnterior).toBe(EstadoCita.PENDIENTE);
        expect(cambio.estadoNuevo).toBe(EstadoCita.CONFIRMADA);
      });

      it('debería publicar CitaConfirmada con actor paciente, usuarioId = dueño y sin el hash del enlace', async () => {
        // Act
        await conReloj.confirmarComoPaciente(
          citaDe(EstadoCita.PENDIENTE),
          enlaceDe(),
          'tx',
        );

        // Assert
        const [evento] = llamadasPublicar()[0];
        expect(evento.nombre).toBe('CitaConfirmada');
        expect(evento.tenantId).toBe('tenant-1');
        expect(evento.payload).toMatchObject({
          citaId: CITA_ID,
          usuarioId: DUENO,
          estado: EstadoCita.CONFIRMADA,
          actor: { tipo: 'paciente', id: ENLACE_ID },
        });
        expect(JSON.stringify(evento)).not.toContain(HASH);
      });

      it('debería lanzar TransicionEstadoInvalidaError (409) si la cita ya estaba confirmada, sin escribir nada', async () => {
        // Act & Assert
        await expect(
          conReloj.confirmarComoPaciente(
            citaDe(EstadoCita.CONFIRMADA),
            enlaceDe(),
            'tx',
          ),
        ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);
        expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
        expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
        expect(mockEventos.publicar).not.toHaveBeenCalled();
      });

      it.each<[string, () => { cita: Cita; enlace: EnlaceCita }]>([
        [
          'el inicio ya llegó',
          () => {
            reloj = INICIO;
            return { cita: citaDe(EstadoCita.PENDIENTE), enlace: enlaceDe() };
          },
        ],
        [
          'el enlace está revocado',
          () => ({
            cita: citaDe(EstadoCita.PENDIENTE),
            enlace: enlaceDe({ revocadoEn: new Date('2026-10-19T00:00:00Z') }),
          }),
        ],
        [
          'el enlace es de otra cita',
          () => ({
            cita: citaDe(EstadoCita.PENDIENTE),
            enlace: enlaceDe({ citaId: 'otra-cita' }),
          }),
        ],
        [
          'el enlace es de otro tenant',
          () => ({
            cita: citaDe(EstadoCita.PENDIENTE),
            enlace: enlaceDe({ tenantId: 'tenant-2' }),
          }),
        ],
      ])(
        'debería lanzar EnlaceCitaNoValidoError (mismo 404) si %s, sin escribir nada',
        async (_caso, preparar) => {
          // Arrange
          const { cita, enlace } = preparar();

          // Act & Assert
          await expect(
            conReloj.confirmarComoPaciente(cita, enlace, 'tx'),
          ).rejects.toBeInstanceOf(EnlaceCitaNoValidoError);
          expect(cita.estado).toBe(EstadoCita.PENDIENTE);
          expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
          expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
          expect(mockEventos.publicar).not.toHaveBeenCalled();
        },
      );

      it('debería usar el inicio VIGENTE: una cita reagendada más tarde sigue aceptando el enlace', async () => {
        // Arrange — el reloj ya pasó el inicio original, no el nuevo
        reloj = new Date(INICIO.getTime() + 3_600_000);
        const cita = citaDe(EstadoCita.PENDIENTE);
        cita.reagendar(new Date(INICIO.getTime() + 2 * 86_400_000));

        // Act
        const resultado = await conReloj.confirmarComoPaciente(
          cita,
          enlaceDe(),
          'tx',
        );

        // Assert
        expect(resultado.estado).toBe(EstadoCita.CONFIRMADA);
      });
    });

    describe('cancelarComoPaciente', () => {
      it('debería cancelar con motivo, actor paciente y hecho CitaCancelada', async () => {
        // Act
        const resultado = await conReloj.cancelarComoPaciente(
          citaDe(EstadoCita.CONFIRMADA),
          enlaceDe(),
          'No alcanzo a llegar',
          'tx',
        );

        // Assert
        expect(resultado.estado).toBe(EstadoCita.CANCELADA);
        const cambio = primerCambio();
        expect(cambio.tipo).toBe(TipoCambio.CANCELADA);
        expect(cambio.motivo).toBe('No alcanzo a llegar');
        expect(cambio.actorTipo).toBe(ActorCambio.PACIENTE);
        expect(cambio.actorId).toBe(ENLACE_ID);
        const [evento] = llamadasPublicar()[0];
        expect(evento.nombre).toBe('CitaCancelada');
        expect(evento.payload.actor).toEqual({
          tipo: 'paciente',
          id: ENLACE_ID,
        });
        // El motivo es texto libre: no viaja en el hecho.
        expect(JSON.stringify(evento)).not.toContain('No alcanzo');
      });

      it('sin motivo deja motivo nulo en la bitácora', async () => {
        await conReloj.cancelarComoPaciente(
          citaDe(EstadoCita.PENDIENTE),
          enlaceDe(),
          undefined,
          'tx',
        );
        expect(primerCambio().motivo).toBeNull();
      });

      it('nada después de inicio: con el reloj en el inicio no cancela ni escribe', async () => {
        // Arrange
        reloj = INICIO;
        const cita = citaDe(EstadoCita.PENDIENTE);

        // Act & Assert
        await expect(
          conReloj.cancelarComoPaciente(cita, enlaceDe(), undefined, 'tx'),
        ).rejects.toBeInstanceOf(EnlaceCitaNoValidoError);
        expect(cita.estado).toBe(EstadoCita.PENDIENTE);
        expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
        expect(mockEventos.publicar).not.toHaveBeenCalled();
      });
    });

    describe('US-07.01: marcas con el reloj, quién lo pidió y cierre del sistema', () => {
      const primerEvento = (): EventoDominio => llamadasPublicar()[0][0];

      it('las marcas usan el reloj inyectado: antes del inicio → CitaAunNoComienzaError sin escribir', async () => {
        // Arrange — reloj = ANTES (una hora antes del inicio)
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );

        // Act & Assert
        await expect(
          conReloj.marcarAsistencia(CITA_ID, usuarioAutenticado),
        ).rejects.toBeInstanceOf(CitaAunNoComienzaError);
        await expect(
          conReloj.marcarInasistencia(CITA_ID, usuarioAutenticado),
        ).rejects.toBeInstanceOf(CitaAunNoComienzaError);
        expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
        expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
        expect(mockEventos.publicar).not.toHaveBeenCalled();
      });

      it('asistencia desde pendiente (a la hora de inicio) → asistio, bitácora asistio y CitaAsistida', async () => {
        // Arrange
        reloj = INICIO;
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );

        // Act
        const result = await conReloj.marcarAsistencia(
          CITA_ID,
          usuarioAutenticado,
        );

        // Assert
        expect(result.estado).toBe(EstadoCita.ASISTIO);
        expect(primerCambio().tipo).toBe(TipoCambio.ASISTIO);
        expect(primerCambio().estadoAnterior).toBe(EstadoCita.PENDIENTE);
        expect(primerEvento().nombre).toBe('CitaAsistida');
      });

      it('inasistencia desde pendiente → ghosting, bitácora ghosting del profesional y CitaNoAsistida con estado ghosting', async () => {
        // Arrange
        reloj = INICIO;
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );

        // Act
        const result = await conReloj.marcarInasistencia(
          CITA_ID,
          usuarioAutenticado,
        );

        // Assert — la respuesta trae el estado real de destino
        expect(result.estado).toBe(EstadoCita.GHOSTING);
        const cambio = primerCambio();
        expect(cambio.tipo).toBe(TipoCambio.GHOSTING);
        expect(cambio.estadoNuevo).toBe(EstadoCita.GHOSTING);
        expect(cambio.actorTipo).toBe(ActorCambio.PROFESIONAL);
        expect(cambio.actorId).toBe(usuarioAutenticado.userId);
        const evento = primerEvento();
        expect(evento.nombre).toBe('CitaNoAsistida');
        expect(evento.payload).toMatchObject({
          estado: EstadoCita.GHOSTING,
          actor: { tipo: 'profesional', id: usuarioAutenticado.userId },
        });
      });

      it('inasistencia desde confirmada → no_asistio y bitácora no_asistio', async () => {
        // Arrange
        reloj = INICIO;
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.CONFIRMADA),
        );

        // Act
        const result = await conReloj.marcarInasistencia(
          CITA_ID,
          usuarioAutenticado,
        );

        // Assert
        expect(result.estado).toBe(EstadoCita.NO_ASISTIO);
        expect(primerCambio().tipo).toBe(TipoCambio.NO_ASISTIO);
        expect(primerEvento().nombre).toBe('CitaNoAsistida');
      });

      it.each<[string, PedidoPor | null | undefined, PedidoPor | null]>([
        ['paciente', PedidoPor.PACIENTE, PedidoPor.PACIENTE],
        ['profesional', PedidoPor.PROFESIONAL, PedidoPor.PROFESIONAL],
        ['sin dato', undefined, null],
        ['null', null, null],
      ])(
        'cancelar con pedidoPor %s deja %s en la bitácora y nada en el hecho',
        async (_caso, pedidoPor, esperado) => {
          // Arrange
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
            citaDe(EstadoCita.PENDIENTE),
          );

          // Act
          await conReloj.cancelar(
            CITA_ID,
            usuarioAutenticado,
            undefined,
            pedidoPor,
          );

          // Assert
          expect(primerCambio().pedidoPor).toBe(esperado);
          expect(primerEvento().payload).not.toHaveProperty('pedidoPor');
        },
      );

      it.each<[string, PedidoPor | undefined, PedidoPor | null]>([
        ['paciente', PedidoPor.PACIENTE, PedidoPor.PACIENTE],
        ['sin dato', undefined, null],
      ])(
        'reagendar con pedidoPor %s lo deja en la bitácora',
        async (_caso, pedidoPor, esperado) => {
          // Arrange
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
            citaDe(EstadoCita.CONFIRMADA),
          );

          // Act
          await conReloj.reagendar(
            CITA_ID,
            { inicio: '2026-10-22T15:00:00-03:00', pedidoPor },
            usuarioAutenticado,
          );

          // Assert
          expect(primerCambio().tipo).toBe(TipoCambio.REAGENDADA);
          expect(primerCambio().pedidoPor).toBe(esperado);
        },
      );

      it('cancelarComoPaciente anota pedido_por = paciente', async () => {
        // Act
        await conReloj.cancelarComoPaciente(
          citaDe(EstadoCita.PENDIENTE),
          enlaceDe(),
          undefined,
          'tx',
        );

        // Assert
        expect(primerCambio().pedidoPor).toBe(PedidoPor.PACIENTE);
      });

      describe('cerrarPorGhostingEnTx (job G1)', () => {
        it('cierra la cita YA bloqueada en el tx del job: bitácora ghosting del sistema y CitaNoAsistida', async () => {
          // Arrange
          reloj = new Date(INICIO.getTime() + 86_400_000);
          const cita = citaDe(EstadoCita.PENDIENTE);
          const txJob = { soy: 'tx-del-job' };

          // Act
          const cerrada = await conReloj.cerrarPorGhostingEnTx(cita, txJob);

          // Assert — sin recargar ni abrir otra transacción
          expect(cerrada.estado).toBe(EstadoCita.GHOSTING);
          expect(mockTx.run).not.toHaveBeenCalled();
          expect(
            mockCitaRepository.buscarPorIdParaActualizar,
          ).not.toHaveBeenCalled();
          expect(mockCitaRepository.guardar).toHaveBeenCalledWith(cita, txJob);
          const cambio = primerCambio();
          expect(cambio.tipo).toBe(TipoCambio.GHOSTING);
          expect(cambio.estadoAnterior).toBe(EstadoCita.PENDIENTE);
          expect(cambio.actorTipo).toBe(ActorCambio.SISTEMA);
          expect(cambio.actorId).toBeNull();
          expect(cambio.pedidoPor).toBeNull();
          const [evento, txPublicado] = llamadasPublicar()[0];
          expect(txPublicado).toBe(txJob);
          expect(evento.nombre).toBe('CitaNoAsistida');
          expect(evento.payload).toMatchObject({
            citaId: CITA_ID,
            usuarioId: DUENO,
            estado: EstadoCita.GHOSTING,
            actor: { tipo: 'sistema', id: null },
          });
        });

        it('una cita que ya no está pendiente → TransicionEstadoInvalidaError sin escribir', async () => {
          // Arrange
          reloj = new Date(INICIO.getTime() + 86_400_000);

          // Act & Assert
          await expect(
            conReloj.cerrarPorGhostingEnTx(citaDe(EstadoCita.ASISTIO), 'tx'),
          ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);
          expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
          expect(mockEventos.publicar).not.toHaveBeenCalled();
        });
      });
    });

    describe('reagendarEnTx (bandeja)', () => {
      it('debería mover la cita en el tx de quien llama, con FOR NO KEY UPDATE, sin abrir otra transacción', async () => {
        // Arrange
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.CONFIRMADA),
        );
        const txBandeja = { soy: 'tx-de-la-bandeja' };

        // Act
        const result = await conReloj.reagendarEnTx(
          CITA_ID,
          '2026-10-22T15:00:00-03:00',
          usuarioAutenticado,
          txBandeja,
          PedidoPor.PACIENTE,
        );

        // Assert
        expect(mockTx.run).not.toHaveBeenCalled();
        expect(
          mockCitaRepository.buscarPorIdParaActualizar,
        ).toHaveBeenCalledWith(CITA_ID, 'tenant-1', txBandeja);
        expect(result.id).toBe(CITA_ID);
        expect(result.inicio).toEqual(new Date('2026-10-22T18:00:00Z'));
        expect(result.estado).toBe(EstadoCita.PENDIENTE);
        expect(result.avisos).toEqual(SIN_AVISOS);
        const [evento, txPublicado] = llamadasPublicar()[0];
        expect(evento.nombre).toBe('CitaReagendada');
        expect(evento.payload.inicioAnterior).toEqual(INICIO);
        expect(evento.payload.usuarioId).toBe(DUENO);
        expect(txPublicado).toBe(txBandeja);
        const cambio = primerCambio();
        expect(cambio.actorTipo).toBe(ActorCambio.PROFESIONAL);
        expect(cambio.actorId).toBe(usuarioAutenticado.userId);
        // US-07.01 (H3): la bandeja anota quién lo pidió; no viaja en el hecho.
        expect(cambio.pedidoPor).toBe(PedidoPor.PACIENTE);
        expect(evento.payload).not.toHaveProperty('pedidoPor');
      });

      it.each([PedidoPor.PACIENTE, PedidoPor.PROFESIONAL])(
        'debería anotar en la bitácora el pedidoPor que recibe (%s), sin inventarlo',
        async (pedidoPor) => {
          // Arrange
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
            citaDe(EstadoCita.PENDIENTE),
          );

          // Act
          await conReloj.reagendarEnTx(
            CITA_ID,
            new Date('2026-10-23T13:00:00Z'),
            usuarioAutenticado,
            'tx',
            pedidoPor,
          );

          // Assert
          expect(primerCambio().tipo).toBe(TipoCambio.REAGENDADA);
          expect(primerCambio().pedidoPor).toBe(pedidoPor);
          expect(primerCambio().motivo).toBeNull();
        },
      );

      it('debería aceptar un Date como nuevo inicio', async () => {
        // Arrange
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.PENDIENTE),
        );
        const nuevo = new Date('2026-10-23T13:00:00Z');

        // Act
        const result = await conReloj.reagendarEnTx(
          CITA_ID,
          nuevo,
          usuarioAutenticado,
          'tx',
          PedidoPor.PACIENTE,
        );

        // Assert
        expect(result.inicio).toEqual(nuevo);
      });

      it('cita terminal → TransicionEstadoInvalidaError (la bandeja responde 409)', async () => {
        // Arrange
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
          citaDe(EstadoCita.CANCELADA),
        );

        // Act & Assert
        await expect(
          conReloj.reagendarEnTx(
            CITA_ID,
            new Date('2026-10-23T13:00:00Z'),
            usuarioAutenticado,
            'tx',
            PedidoPor.PACIENTE,
          ),
        ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);
        expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
      });

      it('cita de otro tenant → CitaNoEncontradaError', async () => {
        // Arrange
        mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(null);

        // Act & Assert
        await expect(
          conReloj.reagendarEnTx(
            CITA_ID,
            new Date('2026-10-23T13:00:00Z'),
            usuarioAutenticado,
            'tx',
            PedidoPor.PACIENTE,
          ),
        ).rejects.toBeInstanceOf(CitaNoEncontradaError);
      });
    });

    describe('detalle: confirmadaPor y canceladaPor (G3)', () => {
      const paciente = {
        id: 'paciente-1',
        rut: null,
        nombre: 'Ana',
        telefono: '+56 9 1111 1111',
        correo: null,
        consentimiento: true,
        tenantId: 'tenant-1',
      };

      // `actores`: el actor del último cambio de cada tipo. El puerto también
      // devuelve cuándo ocurrió; aquí basta un instante fijo.
      const detalleCon = async (
        estado: EstadoCita,
        actores: Partial<Record<TipoCambio, ActorCambio>>,
      ): Promise<CitaDetalleDto> => {
        const ultimos: Partial<Record<TipoCambio, UltimoCambio>> = {};
        for (const [tipo, actor] of Object.entries(actores) as [
          TipoCambio,
          ActorCambio,
        ][]) {
          ultimos[tipo] = {
            actor,
            ocurridoEn: new Date('2026-10-01T12:00:00Z'),
          };
        }
        mockCitaRepository.buscarPorId.mockResolvedValue(citaDe(estado));
        mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);
        mockCambioCitaRepository.ultimosCambiosPorTipo.mockResolvedValue(
          ultimos,
        );
        return conReloj.detalle(CITA_ID, usuarioAutenticado);
      };

      it.each([
        [EstadoCita.CONFIRMADA, ActorCambio.PACIENTE],
        [EstadoCita.ASISTIO, ActorCambio.PROFESIONAL],
        [EstadoCita.NO_ASISTIO, ActorCambio.PACIENTE],
      ])(
        'con estado %s, confirmadaPor = último actor de "confirmada" (%s)',
        async (estado, actor) => {
          // Act
          const result = await detalleCon(estado, {
            [TipoCambio.CONFIRMADA]: actor,
          });

          // Assert
          expect(result.confirmadaPor).toBe(actor);
          expect(result.canceladaPor).toBeNull();
        },
      );

      it('consulta la bitácora con el id de la cita, el tenant del token y solo los tipos que hacen falta', async () => {
        // Act
        await detalleCon(EstadoCita.CONFIRMADA, {});

        // Assert — también el último reagendamiento, para la regla H9
        expect(
          mockCambioCitaRepository.ultimosCambiosPorTipo,
        ).toHaveBeenCalledWith(CITA_ID, 'tenant-1', [
          TipoCambio.CONFIRMADA,
          TipoCambio.REAGENDADA,
        ]);
      });

      describe('H9 (US-07.01): solo cuenta una confirmación posterior al último reagendamiento', () => {
        const ultimosCon = (
          estado: EstadoCita,
          ultimos: Partial<Record<TipoCambio, UltimoCambio>>,
        ): Promise<CitaDetalleDto> => {
          mockCitaRepository.buscarPorId.mockResolvedValue(citaDe(estado));
          mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);
          mockCambioCitaRepository.ultimosCambiosPorTipo.mockResolvedValue(
            ultimos,
          );
          return conReloj.detalle(CITA_ID, usuarioAutenticado);
        };
        const T1 = new Date('2026-10-01T12:00:00Z');
        const T2 = new Date('2026-10-02T12:00:00Z');

        it('confirmada → reagendada → asistio desde pendiente: null', async () => {
          const result = await ultimosCon(EstadoCita.ASISTIO, {
            [TipoCambio.CONFIRMADA]: {
              actor: ActorCambio.PACIENTE,
              ocurridoEn: T1,
            },
            [TipoCambio.REAGENDADA]: {
              actor: ActorCambio.PROFESIONAL,
              ocurridoEn: T2,
            },
          });

          expect(result.confirmadaPor).toBeNull();
        });

        it('reagendada → confirmada → asistio: el actor de la confirmación', async () => {
          const result = await ultimosCon(EstadoCita.ASISTIO, {
            [TipoCambio.REAGENDADA]: {
              actor: ActorCambio.PROFESIONAL,
              ocurridoEn: T1,
            },
            [TipoCambio.CONFIRMADA]: {
              actor: ActorCambio.PACIENTE,
              ocurridoEn: T2,
            },
          });

          expect(result.confirmadaPor).toBe(ActorCambio.PACIENTE);
        });

        it('a igual instante no cuenta (a favor de no mostrar una confirmación de otra hora)', async () => {
          const result = await ultimosCon(EstadoCita.NO_ASISTIO, {
            [TipoCambio.CONFIRMADA]: {
              actor: ActorCambio.PACIENTE,
              ocurridoEn: T1,
            },
            [TipoCambio.REAGENDADA]: {
              actor: ActorCambio.PROFESIONAL,
              ocurridoEn: new Date(T1.getTime()),
            },
          });

          expect(result.confirmadaPor).toBeNull();
        });
      });

      it('pendiente tras reagendar: una confirmación vieja NO cuenta (y no se consulta)', async () => {
        // Act
        const result = await detalleCon(EstadoCita.PENDIENTE, {
          [TipoCambio.CONFIRMADA]: ActorCambio.PACIENTE,
        });

        // Assert
        expect(result.confirmadaPor).toBeNull();
        expect(result.canceladaPor).toBeNull();
        expect(
          mockCambioCitaRepository.ultimosCambiosPorTipo,
        ).not.toHaveBeenCalled();
      });

      it('cancelada: canceladaPor = último actor de "cancelada"; una confirmación previa no se muestra', async () => {
        // Act
        const result = await detalleCon(EstadoCita.CANCELADA, {
          [TipoCambio.CONFIRMADA]: ActorCambio.PROFESIONAL,
          [TipoCambio.CANCELADA]: ActorCambio.PACIENTE,
        });

        // Assert
        expect(result.canceladaPor).toBe(ActorCambio.PACIENTE);
        expect(result.confirmadaPor).toBeNull();
      });

      it('sin cambio registrado del tipo → null', async () => {
        // Act
        const result = await detalleCon(EstadoCita.CANCELADA, {});

        // Assert
        expect(result.canceladaPor).toBeNull();
      });

      it('viaja en el JSON como texto ("paciente")', async () => {
        // Act
        const json = JSON.stringify(
          await detalleCon(EstadoCita.CONFIRMADA, {
            [TipoCambio.CONFIRMADA]: ActorCambio.PACIENTE,
          }),
        );

        // Assert
        expect(json).toContain('"confirmadaPor":"paciente"');
        expect(json).toContain('"canceladaPor":null');
      });
    });

    describe('US-08: corrección de un cierre, voucher, historial y citas sin cerrar', () => {
      // Primer cierre una hora después del inicio; el reloj, dentro del plazo.
      const CERRADA_EN = new Date(INICIO.getTime() + 3_600_000);
      const LIMITE = new Date(CERRADA_EN.getTime() + 7 * 24 * 3_600_000);
      const primerEvento = (): EventoDominio => llamadasPublicar()[0][0];

      const conCierre = (estadoAnterior: EstadoCita): void => {
        mockCambioCitaRepository.primerCierre.mockResolvedValue({
          ocurridoEn: CERRADA_EN,
          estadoAnterior,
        });
      };

      beforeEach(() => {
        reloj = new Date(CERRADA_EN.getTime() + 60_000);
      });

      describe('corregirCierre', () => {
        it('ghosting del job G1 → asistio: carga con bloqueo, lee el primer cierre en el MISMO tx y deja la fila de la corrección', async () => {
          // Arrange
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
            citaDe(EstadoCita.GHOSTING),
          );
          conCierre(EstadoCita.PENDIENTE);

          // Act
          const result = await conReloj.corregirCierre(
            CITA_ID,
            { desenlace: 'asistio', motivo: 'Sí vino, me equivoqué' },
            usuarioAutenticado,
          );

          // Assert — carga bloqueada y lectura del cierre en el tx de la mutación
          expect(
            mockCitaRepository.buscarPorIdParaActualizar,
          ).toHaveBeenCalledWith(CITA_ID, 'tenant-1', 'tx');
          expect(mockCambioCitaRepository.primerCierre).toHaveBeenCalledWith(
            CITA_ID,
            'tenant-1',
            'tx',
          );
          expect(result.estado).toBe(EstadoCita.ASISTIO);
          expect(result.avisos).toBeUndefined();
          // Bitácora: tipo del destino, estado anterior terminal, profesional, motivo
          const cambio = primerCambio();
          expect(cambio).toMatchObject({
            tipo: TipoCambio.ASISTIO,
            estadoAnterior: EstadoCita.GHOSTING,
            estadoNuevo: EstadoCita.ASISTIO,
            actorTipo: ActorCambio.PROFESIONAL,
            actorId: usuarioAutenticado.userId,
            motivo: 'Sí vino, me equivoqué',
            pedidoPor: null,
          });
          expect(mockCambioCitaRepository.registrar).toHaveBeenCalledWith(
            expect.anything(),
            'tx',
          );
          // Hecho de siempre (ningún tipo nuevo), en el mismo tx
          expect(mockEventos.publicar).toHaveBeenCalledTimes(1);
          expect(primerEvento().nombre).toBe('CitaAsistida');
          expect(primerEvento().payload).toMatchObject({
            estado: EstadoCita.ASISTIO,
            actor: { tipo: 'profesional', id: usuarioAutenticado.userId },
          });
          expect(llamadasPublicar()[0][1]).toBe('tx');
          expect(mockTx.run).toHaveBeenCalledTimes(1);
        });

        it.each<[EstadoCita, EstadoCita, TipoCambio]>([
          [EstadoCita.CONFIRMADA, EstadoCita.NO_ASISTIO, TipoCambio.NO_ASISTIO],
          [EstadoCita.PENDIENTE, EstadoCita.GHOSTING, TipoCambio.GHOSTING],
        ])(
          'asistio → "No asistió" con primer cierre desde %s → %s y CitaNoAsistida',
          async (estadoAnterior, destino, tipo) => {
            // Arrange
            mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
              citaDe(EstadoCita.ASISTIO),
            );
            conCierre(estadoAnterior);

            // Act
            const result = await conReloj.corregirCierre(
              CITA_ID,
              { desenlace: 'no_asistio' },
              usuarioAutenticado,
            );

            // Assert
            expect(result.estado).toBe(destino);
            expect(primerCambio()).toMatchObject({
              tipo,
              estadoAnterior: EstadoCita.ASISTIO,
              estadoNuevo: destino,
              motivo: null,
            });
            expect(primerEvento().nombre).toBe('CitaNoAsistida');
            expect(primerEvento().payload).toMatchObject({ estado: destino });
          },
        );

        it('a los 7 días exactos del primer cierre → PlazoCorreccionVencidoError sin escribir nada', async () => {
          // Arrange
          reloj = LIMITE;
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
            citaDe(EstadoCita.NO_ASISTIO),
          );
          conCierre(EstadoCita.CONFIRMADA);

          // Act & Assert
          await expect(
            conReloj.corregirCierre(
              CITA_ID,
              { desenlace: 'asistio' },
              usuarioAutenticado,
            ),
          ).rejects.toBeInstanceOf(PlazoCorreccionVencidoError);
          expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
          expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
          expect(mockEventos.publicar).not.toHaveBeenCalled();
        });

        it.each<[string, EstadoCita, boolean]>([
          ['una cancelada', EstadoCita.CANCELADA, true],
          ['una pendiente', EstadoCita.PENDIENTE, true],
          [
            'un cierre sin primer cierre en la bitácora',
            EstadoCita.GHOSTING,
            false,
          ],
        ])(
          '%s → TransicionEstadoInvalidaError sin escribir nada',
          async (_caso, estado, hayCierre) => {
            // Arrange
            mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(
              citaDe(estado),
            );
            if (hayCierre) conCierre(EstadoCita.CONFIRMADA);

            // Act & Assert
            await expect(
              conReloj.corregirCierre(
                CITA_ID,
                { desenlace: 'asistio' },
                usuarioAutenticado,
              ),
            ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);
            expect(mockCitaRepository.guardar).not.toHaveBeenCalled();
            expect(mockCambioCitaRepository.registrar).not.toHaveBeenCalled();
            expect(mockEventos.publicar).not.toHaveBeenCalled();
          },
        );

        it('cita inexistente u otro tenant → CitaNoEncontradaError, sin leer la bitácora', async () => {
          // Arrange
          mockCitaRepository.buscarPorIdParaActualizar.mockResolvedValue(null);

          // Act & Assert
          await expect(
            conReloj.corregirCierre(
              CITA_ID,
              { desenlace: 'asistio' },
              usuarioAutenticado,
            ),
          ).rejects.toBeInstanceOf(CitaNoEncontradaError);
          expect(mockCambioCitaRepository.primerCierre).not.toHaveBeenCalled();
        });
      });

      describe('detalle: corregibleHasta y corregirCierre', () => {
        const paciente = {
          id: 'paciente-1',
          rut: null,
          nombre: 'Ana',
          telefono: '+56 9 1111 1111',
          correo: null,
          consentimiento: true,
          tenantId: 'tenant-1',
        };

        const detalleDe = (estado: EstadoCita): Promise<CitaDetalleDto> => {
          mockCitaRepository.buscarPorId.mockResolvedValue(citaDe(estado));
          mockPacienteRepository.buscarPorId.mockResolvedValue(paciente);
          return conReloj.detalle(CITA_ID, usuarioAutenticado);
        };

        it.each([
          EstadoCita.ASISTIO,
          EstadoCita.NO_ASISTIO,
          EstadoCita.GHOSTING,
        ])(
          'en %s dentro del plazo: corregibleHasta = primer cierre + 7 días y la acción corregirCierre',
          async (estado) => {
            // Arrange
            conCierre(EstadoCita.CONFIRMADA);

            // Act
            const result = await detalleDe(estado);

            // Assert — lectura sin bloqueo, con el tenant del token
            expect(mockCambioCitaRepository.primerCierre).toHaveBeenCalledWith(
              CITA_ID,
              'tenant-1',
            );
            expect(result.corregibleHasta).toEqual(LIMITE);
            expect(result.accionesPermitidas).toEqual(['corregirCierre']);
          },
        );

        it('vencido el plazo: corregibleHasta sigue viniendo, sin la acción', async () => {
          // Arrange
          reloj = LIMITE;
          conCierre(EstadoCita.PENDIENTE);

          // Act
          const result = await detalleDe(EstadoCita.GHOSTING);

          // Assert
          expect(result.corregibleHasta).toEqual(LIMITE);
          expect(result.accionesPermitidas).toEqual([]);
        });

        it('cerrada sin primer cierre en la bitácora → corregibleHasta null y sin la acción', async () => {
          // Act — el doble devuelve null por defecto
          const result = await detalleDe(EstadoCita.ASISTIO);

          // Assert
          expect(result.corregibleHasta).toBeNull();
          expect(result.accionesPermitidas).toEqual([]);
        });

        it.each([
          EstadoCita.PENDIENTE,
          EstadoCita.CONFIRMADA,
          EstadoCita.CANCELADA,
        ])(
          'en %s no lee el primer cierre y corregibleHasta es null',
          async (estado) => {
            // Act
            const result = await detalleDe(estado);

            // Assert
            expect(
              mockCambioCitaRepository.primerCierre,
            ).not.toHaveBeenCalled();
            expect(result.corregibleHasta).toBeNull();
            expect(result.accionesPermitidas).not.toContain('corregirCierre');
          },
        );
      });

      describe('historial → CambioCitaDto', () => {
        const cambio = (
          props: Partial<Parameters<typeof CambioCita.registrar>[0]>,
          id: string,
        ): CambioCita => {
          const c = CambioCita.registrar({
            citaId: CITA_ID,
            tenantId: 'tenant-1',
            tipo: TipoCambio.CREADA,
            actorTipo: ActorCambio.PROFESIONAL,
            actorId: 'usuario-secreto',
            ...props,
          });
          c.id = id;
          c.ocurridoEn = new Date('2026-10-20T14:00:00Z');
          return c;
        };

        it('verifica la cita en el tenant del token y mapea sin tenantId, actorId ni citaId, con correccion', async () => {
          // Arrange
          mockCitaRepository.buscarPorId.mockResolvedValue(
            citaDe(EstadoCita.ASISTIO),
          );
          mockCambioCitaRepository.historialDeCita.mockResolvedValue([
            cambio(
              {
                tipo: TipoCambio.GHOSTING,
                estadoAnterior: EstadoCita.PENDIENTE,
                estadoNuevo: EstadoCita.GHOSTING,
                actorTipo: ActorCambio.SISTEMA,
                actorId: null,
              },
              'c-1',
            ),
            cambio(
              {
                tipo: TipoCambio.ASISTIO,
                estadoAnterior: EstadoCita.GHOSTING,
                estadoNuevo: EstadoCita.ASISTIO,
                motivo: 'Sí vino',
              },
              'c-2',
            ),
          ]);

          // Act
          const result = await conReloj.historial(CITA_ID, usuarioAutenticado);

          // Assert
          expect(mockCitaRepository.buscarPorId).toHaveBeenCalledWith(
            CITA_ID,
            'tenant-1',
            undefined,
          );
          expect(result).toHaveLength(2);
          for (const dto of result) {
            expect(dto).toBeInstanceOf(CambioCitaDto);
            expect(dto).not.toHaveProperty('tenantId');
            expect(dto).not.toHaveProperty('actorId');
            expect(dto).not.toHaveProperty('citaId');
          }
          expect(result[0]).toEqual({
            id: 'c-1',
            tipo: TipoCambio.GHOSTING,
            estadoAnterior: EstadoCita.PENDIENTE,
            estadoNuevo: EstadoCita.GHOSTING,
            inicioAnterior: null,
            inicioNuevo: null,
            motivo: null,
            actorTipo: ActorCambio.SISTEMA,
            pedidoPor: null,
            correccion: false,
            ocurridoEn: new Date('2026-10-20T14:00:00Z'),
          });
          expect(result[1]).toMatchObject({
            id: 'c-2',
            tipo: TipoCambio.ASISTIO,
            estadoAnterior: EstadoCita.GHOSTING,
            actorTipo: ActorCambio.PROFESIONAL,
            motivo: 'Sí vino',
            correccion: true,
          });
          expect(JSON.stringify(result)).not.toContain('usuario-secreto');
        });

        it.each<[EstadoCita | null, boolean]>([
          [null, false],
          [EstadoCita.PENDIENTE, false],
          [EstadoCita.CONFIRMADA, false],
          [EstadoCita.CANCELADA, false],
          [EstadoCita.ASISTIO, true],
          [EstadoCita.NO_ASISTIO, true],
          [EstadoCita.GHOSTING, true],
        ])(
          'estadoAnterior %s → correccion %s',
          async (estadoAnterior, esperado) => {
            // Arrange
            mockCitaRepository.buscarPorId.mockResolvedValue(
              citaDe(EstadoCita.ASISTIO),
            );
            mockCambioCitaRepository.historialDeCita.mockResolvedValue([
              cambio({ tipo: TipoCambio.ASISTIO, estadoAnterior }, 'c-1'),
            ]);

            // Act
            const [dto] = await conReloj.historial(CITA_ID, usuarioAutenticado);

            // Assert
            expect(dto.correccion).toBe(esperado);
          },
        );

        it('cita de otro tenant → CitaNoEncontradaError sin leer la bitácora', async () => {
          // Arrange
          mockCitaRepository.buscarPorId.mockResolvedValue(null);

          // Act & Assert
          await expect(
            conReloj.historial(CITA_ID, usuarioAutenticado),
          ).rejects.toBeInstanceOf(CitaNoEncontradaError);
          expect(
            mockCambioCitaRepository.historialDeCita,
          ).not.toHaveBeenCalled();
        });
      });

      describe('sinCerrar', () => {
        it('pasa usuario y tenant del token, el reloj del servicio y el tope 100; responde la forma de la agenda', async () => {
          // Arrange
          mockCitaRepository.buscarSinCerrar.mockResolvedValue([
            citaDe(EstadoCita.PENDIENTE, usuarioAutenticado.userId),
          ]);
          mockPacienteRepository.buscarPorIds.mockResolvedValue([
            { id: 'paciente-1', nombre: 'Ana', tenantId: 'tenant-1' },
          ]);

          // Act
          const result = await conReloj.sinCerrar(usuarioAutenticado);

          // Assert
          expect(TOPE_SIN_CERRAR).toBe(100);
          expect(mockCitaRepository.buscarSinCerrar).toHaveBeenCalledWith(
            usuarioAutenticado.userId,
            usuarioAutenticado.tenantId,
            reloj,
            100,
          );
          expect(result).toHaveLength(1);
          expect(result[0]).toBeInstanceOf(CitaDashboardDto);
          expect(result[0]).toMatchObject({
            id: CITA_ID,
            pacienteNombre: 'Ana',
            estado: EstadoCita.PENDIENTE,
            // 13:00Z = 10:00 en Santiago (UTC-3 en octubre)
            fecha: '2026-10-20',
            hora: '10:00',
          });
        });

        it('sin citas → [] sin buscar pacientes', async () => {
          // Act
          const result = await conReloj.sinCerrar(usuarioAutenticado);

          // Assert
          expect(result).toEqual([]);
          expect(mockPacienteRepository.buscarPorIds).not.toHaveBeenCalled();
        });
      });
    });
  });
});
