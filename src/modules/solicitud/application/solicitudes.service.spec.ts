import {
  ContadorTransacciones,
  PublicadorEnMemoria,
} from '../../../../test/support/in-memory-repositories';
import { RutInvalidoError } from '../../../shared/domain/rut-invalido.error';
import {
  EstadoSolicitud,
  SolicitudCita,
} from '../domain/solicitud-cita.entity';
import { CrearSolicitudDto } from '../presentation/dto/crear-solicitud.dto';
import { HoraNoOfrecidaError } from './hora-no-ofrecida.error';
import {
  SOLICITUD_CITA_RECIBIDA,
  SolicitudesService,
} from './solicitudes.service';

describe('SolicitudesService', () => {
  let service: SolicitudesService;
  let mockSolicitudRepository: {
    guardar: jest.Mock;
    buscarAbiertaPorRut: jest.Mock;
    buscarPorId: jest.Mock;
    buscarPorIdParaActualizar: jest.Mock;
    buscarReagendamientoAbierto: jest.Mock;
    buscarReagendamientoAbiertoParaActualizar: jest.Mock;
    listarPorEstado: jest.Mock;
  };
  let mockTenantRepository: {
    guardar: jest.Mock;
    findById: jest.Mock;
    findBySlug: jest.Mock;
  };

  let mockHorario: { ofrece: jest.Mock };
  let transacciones: ContadorTransacciones;
  let eventos: PublicadorEnMemoria;

  const SLUG = 'clinica-demo';
  const TENANT = { id: 'tenant-1', nombre: 'Clínica Demo', slug: SLUG };
  const VENTANA_HORAS = 72;
  const RECIBIDA_EN = new Date('2026-12-27T15:00:00.000Z');

  const dto: CrearSolicitudDto = {
    rut: '12.345.678-5',
    nombrePaciente: '  Ana Soto  ',
    telefono: ' +56 9 1111 1111 ',
    correo: 'ana@mail.com',
    motivo: 'Dolor de muela',
    preferenciaHoraria: 'mañanas',
    consentimiento: true,
    terminosVersion: '1.0',
  };

  beforeEach(() => {
    mockSolicitudRepository = {
      // Como el adaptador real en un INSERT: id y recibidaEn de la base.
      guardar: jest.fn((s: SolicitudCita) =>
        Promise.resolve(
          SolicitudCita.reconstituir({
            ...s,
            id: 'solicitud-1',
            estado: s.estado,
            recibidaEn: RECIBIDA_EN,
          }),
        ),
      ),
      buscarAbiertaPorRut: jest.fn().mockResolvedValue(null),
      buscarPorId: jest.fn().mockResolvedValue(null),
      buscarPorIdParaActualizar: jest.fn().mockResolvedValue(null),
      buscarReagendamientoAbierto: jest.fn().mockResolvedValue(null),
      buscarReagendamientoAbiertoParaActualizar: jest
        .fn()
        .mockResolvedValue(null),
      listarPorEstado: jest.fn().mockResolvedValue([]),
    };
    mockTenantRepository = {
      guardar: jest.fn(),
      findById: jest.fn(),
      findBySlug: jest.fn().mockResolvedValue(TENANT),
    };

    mockHorario = { ofrece: jest.fn().mockResolvedValue(true) };
    transacciones = new ContadorTransacciones();
    eventos = new PublicadorEnMemoria();

    service = new SolicitudesService(
      mockSolicitudRepository,
      mockTenantRepository,
      VENTANA_HORAS,
      mockHorario,
      transacciones,
      eventos,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  const primeraGuardada = (): SolicitudCita =>
    (
      mockSolicitudRepository.guardar.mock.calls as unknown as SolicitudCita[][]
    )[0][0];

  describe('recibir', () => {
    it('debería guardar la solicitud en estado RECIBIDA, con el RUT canónico', async () => {
      // Act
      await service.recibir(SLUG, dto);

      // Assert
      const solicitud = primeraGuardada();
      expect(solicitud).toBeInstanceOf(SolicitudCita);
      expect(solicitud.estado).toBe(EstadoSolicitud.RECIBIDA);
      expect(solicitud.rut).toBe('123456785');
      expect(solicitud.tenantId).toBe(TENANT.id);
    });

    it('debería recortar los espacios de los datos que escribió el paciente', async () => {
      // Act
      await service.recibir(SLUG, dto);

      // Assert
      const solicitud = primeraGuardada();
      expect(solicitud.nombrePaciente).toBe('Ana Soto');
      expect(solicitud.telefono).toBe('+56 9 1111 1111');
    });

    it('debería guardar la versión de los términos que aceptó el paciente (US-11)', async () => {
      // Act
      await service.recibir(SLUG, dto);

      // Assert
      expect(primeraGuardada().terminosVersion).toBe('1.0');
      expect(primeraGuardada().consentimiento).toBe(true);
    });

    it('debería guardar y publicar SolicitudCitaRecibida en la MISMA transacción, solo con el id (ADR-19)', async () => {
      // Act
      await service.recibir(SLUG, dto);

      // Assert
      expect(transacciones.abiertas).toBe(1);
      expect(mockSolicitudRepository.guardar).toHaveBeenCalledTimes(1);
      expect(mockSolicitudRepository.guardar).toHaveBeenCalledWith(
        expect.any(SolicitudCita),
        transacciones.ultimoContexto,
      );
      expect(SOLICITUD_CITA_RECIBIDA).toBe('SolicitudCitaRecibida');
      expect(eventos.eventos).toEqual([
        {
          nombre: 'SolicitudCitaRecibida',
          ocurridoEn: RECIBIDA_EN,
          tenantId: TENANT.id,
          payload: { solicitudId: 'solicitud-1' },
        },
      ]);
      expect(eventos.contextos).toEqual([transacciones.ultimoContexto]);
    });

    it('debería leer la organización y la solicitud abierta ANTES de abrir la transacción', async () => {
      // Arrange
      const run = jest.spyOn(transacciones, 'run');

      // Act
      await service.recibir(SLUG, dto);

      // Assert
      const [apertura] = run.mock.invocationCallOrder;
      for (const lectura of [
        mockTenantRepository.findBySlug,
        mockSolicitudRepository.buscarAbiertaPorRut,
      ]) {
        expect(lectura.mock.invocationCallOrder[0]).toBeLessThan(apertura);
      }
    });

    it('debería propagar el error si no se puede publicar (la transacción se revierte)', async () => {
      // Arrange
      jest.spyOn(eventos, 'publicar').mockRejectedValue(new Error('outbox'));

      // Act & Assert
      await expect(service.recibir(SLUG, dto)).rejects.toThrow('outbox');
    });

    it('NO debería asignar profesional ni cita al recibirla', async () => {
      // Act
      await service.recibir(SLUG, dto);

      // Assert — el enlace es de la organización; el dueño se define al aceptar
      expect(primeraGuardada().usuarioId).toBeNull();
      expect(primeraGuardada().citaId).toBeNull();
    });

    it('debería descartar en SILENCIO si la organización no existe', async () => {
      // Arrange — un slug inventado
      mockTenantRepository.findBySlug.mockResolvedValue(null);

      // Act & Assert — no lanza: responder distinto permitiría enumerar clientes
      await expect(service.recibir('no-existe', dto)).resolves.toBeUndefined();
      expect(mockSolicitudRepository.guardar).not.toHaveBeenCalled();
      expect(transacciones.abiertas).toBe(0);
      expect(eventos.eventos).toEqual([]);
    });

    it('debería descartar en SILENCIO si ese RUT ya tiene una solicitud abierta', async () => {
      // Arrange
      mockSolicitudRepository.buscarAbiertaPorRut.mockResolvedValue(
        SolicitudCita.recibir({
          tenantId: TENANT.id,
          rut: '123456785',
          nombrePaciente: 'Ana Soto',
          telefono: '+56 9 1111 1111',
          correo: 'ana@mail.com',
          motivo: 'Ya pedí hora',
          preferenciaHoraria: 'tardes',
          consentimiento: true,
          terminosVersion: '1.0',
        }),
      );

      // Act & Assert — silencio: si respondiera distinto se podría sondear qué
      // RUT es paciente de qué profesional
      await expect(service.recibir(SLUG, dto)).resolves.toBeUndefined();
      expect(mockSolicitudRepository.guardar).not.toHaveBeenCalled();
      expect(transacciones.abiertas).toBe(0);
      expect(eventos.eventos).toEqual([]);
    });

    it('debería acotar la búsqueda de duplicados a la ventana configurada', async () => {
      // Act
      const antes = Date.now();
      await service.recibir(SLUG, dto);
      const despues = Date.now();

      // Assert — el `desde` cae dentro de [ahora - ventana, ahora - ventana]
      const [rut, tenantId, desde] = mockSolicitudRepository.buscarAbiertaPorRut
        .mock.calls[0] as [string, string, Date];
      expect(rut).toBe('123456785');
      expect(tenantId).toBe(TENANT.id);

      const ventanaMs = VENTANA_HORAS * 60 * 60 * 1000;
      expect(desde.getTime()).toBeGreaterThanOrEqual(antes - ventanaMs);
      expect(desde.getTime()).toBeLessThanOrEqual(despues - ventanaMs);
    });

    it('debería rechazar un RUT con dígito verificador incorrecto sin tocar nada', async () => {
      // Act & Assert — este error SÍ se revela: habla del dato que escribió el
      // usuario, no de qué existe en el sistema
      await expect(
        service.recibir(SLUG, { ...dto, rut: '12.345.678-9' }),
      ).rejects.toBeInstanceOf(RutInvalidoError);

      expect(mockTenantRepository.findBySlug).not.toHaveBeenCalled();
      expect(mockSolicitudRepository.guardar).not.toHaveBeenCalled();
      expect(transacciones.abiertas).toBe(0);
      expect(eventos.eventos).toEqual([]);
    });

    it('debería rechazar un RUT mal escrito que normalizado sería otro RUT válido', async () => {
      // Arrange — sin la validación de forma, la X se borraba y quedaba el RUT
      // 1.789.012-3, que sí pasa el módulo 11: la solicitud de una persona
      // quedaba a nombre de otra.
      const malEscrito = { ...dto, rut: '17.890.123-X' };

      // Act & Assert
      await expect(service.recibir(SLUG, malEscrito)).rejects.toBeInstanceOf(
        RutInvalidoError,
      );

      expect(mockTenantRepository.findBySlug).not.toHaveBeenCalled();
      expect(
        mockSolicitudRepository.buscarAbiertaPorRut,
      ).not.toHaveBeenCalled();
      expect(mockSolicitudRepository.guardar).not.toHaveBeenCalled();
      expect(transacciones.abiertas).toBe(0);
      expect(eventos.eventos).toEqual([]);
    });

    it.each(['12345678-5', '123456785'])(
      'debería seguir aceptando el RUT %p sin puntos y guardarlo canónico',
      async (rut) => {
        // Act
        await service.recibir(SLUG, { ...dto, rut });

        // Assert
        expect(primeraGuardada().rut).toBe('123456785');
      },
    );
  });

  describe('recibir con fecha y hora (ADR-18)', () => {
    const conHora: CrearSolicitudDto = {
      ...dto,
      fecha: '2026-09-17',
      hora: '10:00',
    };

    it('debería guardar la preferencia armada desde lo validado, no el texto que llegó', async () => {
      // Act — el texto dice otra cosa
      await service.recibir(SLUG, {
        ...conHora,
        preferenciaHoraria: 'domingo, 20 de septiembre a las 23:00',
      });

      // Assert
      expect(mockHorario.ofrece).toHaveBeenCalledWith(
        SLUG,
        '2026-09-17',
        '10:00',
      );
      expect(primeraGuardada().preferenciaHoraria).toBe(
        'jueves, 17 de septiembre a las 10:00',
      );
    });

    it('debería rechazar una hora que no se ofrece ANTES de buscar la organización y la solicitud abierta', async () => {
      // Arrange
      mockHorario.ofrece.mockResolvedValue(false);

      // Act & Assert
      await expect(service.recibir(SLUG, conHora)).rejects.toBeInstanceOf(
        HoraNoOfrecidaError,
      );
      expect(mockTenantRepository.findBySlug).not.toHaveBeenCalled();
      expect(
        mockSolicitudRepository.buscarAbiertaPorRut,
      ).not.toHaveBeenCalled();
      expect(mockSolicitudRepository.guardar).not.toHaveBeenCalled();
      expect(transacciones.abiertas).toBe(0);
      expect(eventos.eventos).toEqual([]);
    });

    it('debería revisar primero el RUT', async () => {
      // Act & Assert
      await expect(
        service.recibir(SLUG, { ...conHora, rut: '12.345.678-9' }),
      ).rejects.toBeInstanceOf(RutInvalidoError);
      expect(mockHorario.ofrece).not.toHaveBeenCalled();
    });

    it('sin fecha ni hora (frontend anterior): el texto de siempre y sin mirar el horario', async () => {
      // Act
      await service.recibir(SLUG, {
        ...dto,
        preferenciaHoraria: '  mañanas  ',
      });

      // Assert
      expect(primeraGuardada().preferenciaHoraria).toBe('mañanas');
      expect(mockHorario.ofrece).not.toHaveBeenCalled();
    });
  });
});
