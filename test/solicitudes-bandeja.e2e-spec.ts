import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { JwtAuthGuard } from '../src/modules/auth/jwt-auth.guard';
import { JwtPayload } from '../src/modules/auth/jwt-payload.interface';
import { JwtStrategy } from '../src/modules/auth/jwt.strategy';
import { CitasService } from '../src/modules/cita/application/citas.service';
import { PedidoPor } from '../src/modules/cita/domain/cambio-cita.entity';
import {
  Cita,
  EstadoCita,
  OrigenCita,
} from '../src/modules/cita/domain/cita.entity';
import { PacientesService } from '../src/modules/paciente/application/pacientes.service';
import { CanalAceptacion } from '../src/modules/paciente/domain/aceptacion-terminos.entity';
import { MENSAJE_VERSION_TERMINOS_NO_VIGENTE } from '../src/modules/paciente/presentation/dto/version-terminos.decorator';
import { BandejaSolicitudesService } from '../src/modules/solicitud/application/bandeja-solicitudes.service';
import { SolicitudesService } from '../src/modules/solicitud/application/solicitudes.service';
import {
  EstadoSolicitud,
  SolicitudCita,
  TipoSolicitud,
} from '../src/modules/solicitud/domain/solicitud-cita.entity';
import { SolicitudesPublicasController } from '../src/modules/solicitud/presentation/solicitudes-publicas.controller';
import { SolicitudesController } from '../src/modules/solicitud/presentation/solicitudes.controller';
import { ITenantRepository } from '../src/modules/tenant/domain/tenant.repository';
import { Tenant, TipoTenant } from '../src/modules/tenant/domain/tenant.entity';
import { RolUsuario } from '../src/modules/usuario/domain/usuario.entity';
import {
  ContadorTransacciones,
  InMemoryAceptacionTerminosRepository,
  InMemoryCambioCitaRepository,
  InMemoryCitaRepository,
  InMemoryPacienteRepository,
  InMemorySolicitudCitaRepository,
  PublicadorEnMemoria,
} from './support/in-memory-repositories';
import { SESION_VIGENTE_FALSA } from './support/sesion-vigente-falsa';

/**
 * E2E de la bandeja de solicitudes (cierre de Fase 1 §c) SIN base de datos.
 *
 * Pila HTTP real: prefijo `api`, ValidationPipe global (whitelist +
 * transform), JwtAuthGuard + JwtStrategy reales, ParseUUIDPipe,
 * SolicitudesController, BandejaSolicitudesService, CitasService y
 * PacientesService reales. Solo la persistencia es en memoria (contrato del
 * puerto, con copias). Desde US-11 también el formulario público
 * (`SolicitudesPublicasController` + `SolicitudesService` reales): exige
 * `consentimiento: true` y `terminosVersion`, y la bandeja registra la
 * aceptación `formulario_publico` al aceptar. Lo que NO cubre (pendiente
 * contra Postgres, DT-20): el
 * `SELECT ... FOR UPDATE` real bajo concurrencia, la migración `resuelta_en`
 * y el adaptador TypeORM.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-e2e';

const TZ = 'America/Santiago';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const USUARIO_A = 'usuario-a';
const COLEGA_A = 'usuario-a2';
const USUARIO_B = 'usuario-b';

const SOL_A = '5f0c0000-0000-4000-8000-00000000000a';
const SOL_A_VIEJA = '5f0c0000-0000-4000-8000-0000000000a0';
const SOL_A_RUT_CONOCIDO = '5f0c0000-0000-4000-8000-0000000000ac';
const SOL_A_ACEPTADA = '5f0c0000-0000-4000-8000-0000000000aa';
const SOL_A_RECHAZADA = '5f0c0000-0000-4000-8000-0000000000ab';
const SOL_B = '5f0c0000-0000-4000-8000-00000000000b';
const INEXISTENTE = '5f0c0000-0000-4000-8000-000000000fff';

const PACIENTE_CONOCIDO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CITA_EXISTENTE = '11111111-1111-4111-8111-111111111111';

const RECIBIDA_EN = '2026-09-17T14:02:11.000Z';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// Matcher asimétrico tipado como `unknown` (expect.stringMatching es `any`).
const UN_INSTANTE_ISO: unknown = expect.stringMatching(ISO);
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Hora que elige el profesional: 18-sep 10:00 en Santiago = 13:00Z.
const CUERPO_ACEPTAR = {
  inicio: '2026-09-18T10:00:00-03:00',
  duracionMin: 50,
  tipoConsulta: 'Dolor de muela desde el lunes',
};

// --- Formas de respuesta -----------------------------------------------------

interface SolicitudBody {
  id: string;
  estado: string;
  rut: string;
  nombrePaciente: string;
  telefono: string;
  correo: string;
  motivo: string;
  preferenciaHoraria: string;
  consentimiento: boolean;
  recibidaEn: string;
  resueltaEn: string | null;
  citaId: string | null;
  tipo: string;
  citaOrigenId: string | null;
  citaOrigen: { inicio: string; duracionMin: number; estado: string } | null;
  // US-11 (D13): null en las de reagendamiento y en las anteriores.
  terminosVersion: string | null;
}

interface CitaBody {
  id: string;
  inicio: string;
  duracionMin: number;
  tipoConsulta: string;
  estado: string;
  pacienteId: string;
  paciente: Record<string, unknown>;
  avisos: { solapamientos: { id: string; pacienteNombre: string }[] };
}

interface AceptadaBody {
  solicitud: SolicitudBody;
  cita: CitaBody;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
}

describe('Bandeja de solicitudes /api/solicitudes (e2e sin BD)', () => {
  let app: INestApplication;
  let jwt: JwtService;

  const solicitudRepo = new InMemorySolicitudCitaRepository();
  const citaRepo = new InMemoryCitaRepository(TZ);
  const cambioRepo = new InMemoryCambioCitaRepository();
  const pacienteRepo = new InMemoryPacienteRepository();
  const tx = new ContadorTransacciones();
  const eventos = new PublicadorEnMemoria();
  // US-11: la bandeja y el alta comparten el registro de aceptaciones. Se
  // limpia en `sembrar()`, como los demás dobles.
  const aceptacionRepo = new InMemoryAceptacionTerminosRepository(pacienteRepo);
  const pacientesService = new PacientesService(
    pacienteRepo,
    aceptacionRepo,
    tx,
  );
  // US-11: las organizaciones del formulario público (solo se busca por slug).
  const SLUG_A = 'clinica-a';
  const tenantRepo: ITenantRepository = {
    guardar: () => Promise.reject(new Error('no se usa')),
    findById: () => Promise.resolve(null),
    findBySlug: (slug: string) =>
      Promise.resolve(
        slug === SLUG_A
          ? Object.assign(new Tenant(), {
              id: TENANT_A,
              nombre: 'Clínica A',
              slug: SLUG_A,
              tipo: TipoTenant.CLINICA,
              plan: 'base',
              creadoEn: new Date('2026-01-01T00:00:00Z'),
            })
          : null,
      ),
  };

  let tokenA: string;
  let tokenColegaA: string;
  let tokenB: string;

  const server = (): App => app.getHttpServer() as App;

  const firmar = (sub: string, tenantId: string): Promise<string> =>
    jwt.signAsync({
      sub,
      email: `${sub}@demo.com`,
      tenantId,
      rol: RolUsuario.PROFESIONAL,
    } satisfies JwtPayload);

  const solicitud = (
    id: string,
    tenantId: string,
    props: Partial<{
      rut: string;
      estado: EstadoSolicitud;
      recibidaEn: string;
      resueltaEn: string | null;
      consentimiento: boolean;
      terminosVersion: string | null;
    }> = {},
  ): SolicitudCita =>
    SolicitudCita.reconstituir({
      id,
      tenantId,
      usuarioId:
        (props.estado ?? EstadoSolicitud.RECIBIDA) === EstadoSolicitud.RECIBIDA
          ? null
          : USUARIO_A,
      rut: props.rut ?? '111111111',
      nombrePaciente: 'Paciente Público',
      telefono: '+56 9 5555 5555',
      correo: 'publico@mail.com',
      motivo: 'Dolor de muela desde el lunes',
      preferenciaHoraria: 'viernes, 18 de septiembre a las 10:00',
      consentimiento: props.consentimiento ?? true,
      estado: props.estado ?? EstadoSolicitud.RECIBIDA,
      citaId: props.estado === EstadoSolicitud.ACEPTADA ? CITA_EXISTENTE : null,
      recibidaEn: new Date(props.recibidaEn ?? RECIBIDA_EN),
      resueltaEn: props.resueltaEn ? new Date(props.resueltaEn) : null,
      // US-11: sin versión por defecto (las anteriores al despliegue).
      terminosVersion: props.terminosVersion ?? null,
    });

  const sembrar = (): void => {
    solicitudRepo.solicitudes.clear();
    solicitudRepo.cargasConBloqueo.length = 0;
    citaRepo.citas.clear();
    cambioRepo.cambios.length = 0;
    pacienteRepo.pacientes.clear();
    aceptacionRepo.aceptaciones.length = 0;
    eventos.limpiar();
    tx.abiertas = 0;

    solicitudRepo.sembrar(solicitud(SOL_A, TENANT_A));
    // Más antigua que la ventana anti-spam: la bandeja NO la oculta.
    solicitudRepo.sembrar(
      solicitud(SOL_A_VIEJA, TENANT_A, {
        rut: '222222222',
        recibidaEn: '2026-01-02T10:00:00.000Z',
      }),
    );
    solicitudRepo.sembrar(
      solicitud(SOL_A_RUT_CONOCIDO, TENANT_A, {
        rut: '123456785',
        recibidaEn: '2026-09-18T09:00:00.000Z',
        consentimiento: false,
      }),
    );
    solicitudRepo.sembrar(
      solicitud(SOL_A_ACEPTADA, TENANT_A, {
        estado: EstadoSolicitud.ACEPTADA,
        resueltaEn: '2026-09-19T10:00:00.000Z',
      }),
    );
    solicitudRepo.sembrar(
      solicitud(SOL_A_RECHAZADA, TENANT_A, {
        estado: EstadoSolicitud.RECHAZADA,
        resueltaEn: '2026-09-20T10:00:00.000Z',
      }),
    );
    solicitudRepo.sembrar(solicitud(SOL_B, TENANT_B));

    // Paciente ya conocido en A (RUT 12.345.678-5).
    pacienteRepo.pacientes.set(PACIENTE_CONOCIDO, {
      id: PACIENTE_CONOCIDO,
      rut: '123456785',
      nombre: 'Ana Pérez (ficha)',
      telefono: '+56 9 1111 1111',
      correo: 'ana@mail.com',
      consentimiento: true,
      tenantId: TENANT_A,
    });
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PassportModule,
        JwtModule.registerAsync({
          inject: [ConfigService],
          useFactory: (config: ConfigService) => ({
            secret: config.getOrThrow<string>('JWT_SECRET'),
          }),
        }),
      ],
      // US-11: también el formulario público (sin guard, como en producción).
      controllers: [SolicitudesController, SolicitudesPublicasController],
      providers: [
        JwtStrategy,
        // US-10: la estrategia verifica la sesion en cada peticion; los
        // usuarios de esta suite no existen en ninguna base (ver el doble).
        SESION_VIGENTE_FALSA,
        JwtAuthGuard,
        {
          provide: CitasService,
          useFactory: () =>
            new CitasService(
              citaRepo,
              cambioRepo,
              pacienteRepo,
              pacientesService,
              tx,
              eventos,
              TZ,
              { fueraDeHorario: () => Promise.resolve(false) },
            ),
        },
        {
          provide: SolicitudesService,
          useFactory: () =>
            new SolicitudesService(
              solicitudRepo,
              tenantRepo,
              72,
              { ofrece: () => Promise.resolve(true) },
              tx,
              eventos,
            ),
        },
        {
          provide: BandejaSolicitudesService,
          inject: [CitasService],
          useFactory: (citas: CitasService) =>
            new BandejaSolicitudesService(
              solicitudRepo,
              citas,
              pacientesService,
              tx,
              eventos,
            ),
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    // Igual que src/main.ts.
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    jwt = moduleFixture.get(JwtService);
    tokenA = await firmar(USUARIO_A, TENANT_A);
    tokenColegaA = await firmar(COLEGA_A, TENANT_A);
    tokenB = await firmar(USUARIO_B, TENANT_B);
  });

  beforeEach(() => {
    sembrar();
  });

  afterAll(async () => {
    await app.close();
  });

  const aceptar = (
    id: string,
    token: string,
    cuerpo: object = CUERPO_ACEPTAR,
  ) =>
    request(server())
      .post(`/api/solicitudes/${id}/aceptar`)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);

  const rechazar = (id: string, token: string) =>
    request(server())
      .post(`/api/solicitudes/${id}/rechazar`)
      .set('Authorization', `Bearer ${token}`);

  const estadoPersistido = (id: string): EstadoSolicitud | undefined =>
    solicitudRepo.solicitudes.get(id)?.estado;

  // ---------------------------------------------------------------------
  describe('autenticación (JwtAuthGuard real)', () => {
    it.each([
      ['GET', '/api/solicitudes'],
      ['POST', `/api/solicitudes/${SOL_A}/aceptar`],
      ['POST', `/api/solicitudes/${SOL_A}/rechazar`],
      // El guard corre antes que ParseUUIDPipe: sin token no se valida el id.
      ['POST', '/api/solicitudes/no-es-uuid/aceptar'],
    ])('debería responder 401 sin token en %s %s', async (metodo, ruta) => {
      // Act
      const req =
        metodo === 'GET'
          ? request(server()).get(ruta)
          : request(server()).post(ruta).send(CUERPO_ACEPTAR);

      // Assert
      await req.expect(401);
      expect(estadoPersistido(SOL_A)).toBe(EstadoSolicitud.RECIBIDA);
      expect(citaRepo.citas.size).toBe(0);
    });

    it('debería responder 401 con un token firmado con otro secreto', async () => {
      // Arrange
      const falso = await jwt.signAsync(
        { sub: USUARIO_A, tenantId: TENANT_A },
        { secret: 'otro-secreto' },
      );

      // Act & Assert
      await aceptar(SOL_A, falso).expect(401);
    });
  });

  // ---------------------------------------------------------------------
  describe('validación (400)', () => {
    it.each(['aceptar', 'rechazar'])(
      'debería responder 400 cuando el id no es UUID (%s)',
      async (accion) => {
        // Act
        const res = await request(server())
          .post(`/api/solicitudes/no-es-uuid/${accion}`)
          .set('Authorization', `Bearer ${tokenA}`)
          .send(CUERPO_ACEPTAR)
          .expect(400);

        // Assert
        expect((res.body as ErrorBody).statusCode).toBe(400);
      },
    );

    it('debería responder 400 con message como arreglo cuando el cuerpo está vacío', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA, {}).expect(400);

      // Assert — desde la Fase 3 el DTO solo exige `inicio`
      const body = res.body as ErrorBody;
      expect(body.error).toBe('Bad Request');
      expect(Array.isArray(body.message)).toBe(true);
      const mensajes = (body.message as string[]).join(' | ');
      expect(mensajes).toMatch(/inicio/);
      expect(tx.abiertas).toBe(0);
    });

    it.each([
      ['sin duracionMin', { duracionMin: undefined }],
      ['sin tipoConsulta', { tipoConsulta: undefined }],
    ])(
      'debería responder 400 al aceptar una solicitud NUEVA %s (lo valida el servicio, Fase 3)',
      async (_caso, faltante) => {
        // Act
        const res = await aceptar(SOL_A, tokenA, {
          ...CUERPO_ACEPTAR,
          ...faltante,
        }).expect(400);

        // Assert
        expect(res.body).toEqual({
          statusCode: 400,
          message:
            'Para aceptar una solicitud nueva, duracionMin y tipoConsulta son obligatorios',
          error: 'Bad Request',
        });
        expect(estadoPersistido(SOL_A)).toBe(EstadoSolicitud.RECIBIDA);
        expect(citaRepo.citas.size).toBe(0);
        expect(eventos.eventos).toEqual([]);
      },
    );

    it('debería responder 400 cuando inicio no trae zona horaria explícita', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA, {
        ...CUERPO_ACEPTAR,
        inicio: '2026-09-18T10:00:00',
      }).expect(400);

      // Assert
      expect((res.body as ErrorBody).message).toEqual([
        'inicio debe incluir la zona horaria explícita (Z o ±HH:MM), p. ej. 2026-09-18T10:00:00-03:00',
      ]);
    });

    it('debería responder 400 cuando duracionMin supera 1440', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA, {
        ...CUERPO_ACEPTAR,
        duracionMin: 1441,
      }).expect(400);

      // Assert
      expect((res.body as ErrorBody).message).toEqual([
        'duracionMin must not be greater than 1440',
      ]);
    });

    it('no debería tocar nada cuando el cuerpo es inválido', async () => {
      // Act
      await aceptar(SOL_A, tokenA, { ...CUERPO_ACEPTAR, tipoConsulta: '' });

      // Assert
      expect(estadoPersistido(SOL_A)).toBe(EstadoSolicitud.RECIBIDA);
      expect(citaRepo.citas.size).toBe(0);
      expect(eventos.eventos).toEqual([]);
      expect(tx.abiertas).toBe(0);
    });

    it('debería responder 400 cuando el estado de la bandeja no es válido', async () => {
      await request(server())
        .get('/api/solicitudes?estado=pendiente')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(400);
    });
  });

  // ---------------------------------------------------------------------
  describe('GET /api/solicitudes', () => {
    it('debería listar por defecto las recibidas del tenant del token, la que más espera primero', async () => {
      // Act
      const res = await request(server())
        .get('/api/solicitudes')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      // Assert — incluye la vieja (la ventana anti-spam no oculta la bandeja)
      const body = res.body as SolicitudBody[];
      expect(body.map((s) => s.id)).toEqual([
        SOL_A_VIEJA,
        SOL_A,
        SOL_A_RUT_CONOCIDO,
      ]);
      expect(body.every((s) => s.estado === 'recibida')).toBe(true);
      expect(res.text).not.toContain(SOL_B);
    });

    it('debería devolver la forma de SolicitudBandejaDto, sin tenantId/usuarioId y con RUT formateado', async () => {
      // Act
      const res = await request(server())
        .get('/api/solicitudes')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      // Assert
      const item = (res.body as SolicitudBody[]).find((s) => s.id === SOL_A);
      expect(item).toEqual({
        id: SOL_A,
        estado: 'recibida',
        rut: '11.111.111-1',
        nombrePaciente: 'Paciente Público',
        telefono: '+56 9 5555 5555',
        correo: 'publico@mail.com',
        motivo: 'Dolor de muela desde el lunes',
        preferenciaHoraria: 'viernes, 18 de septiembre a las 10:00',
        consentimiento: true,
        recibidaEn: RECIBIDA_EN,
        resueltaEn: null,
        citaId: null,
        tipo: 'nueva',
        citaOrigenId: null,
        citaOrigen: null,
        terminosVersion: null,
      });
      expect(res.text).not.toMatch(/tenantId|usuarioId|enlaceId/);
      expect(res.text).not.toContain('"111111111"');
    });

    it('debería listar las resueltas con estado=aceptada', async () => {
      // Act
      const res = await request(server())
        .get('/api/solicitudes?estado=aceptada')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      // Assert
      expect((res.body as SolicitudBody[]).map((s) => s.id)).toEqual([
        SOL_A_ACEPTADA,
      ]);
    });
  });

  // ---------------------------------------------------------------------
  describe('POST /api/solicitudes/:id/aceptar', () => {
    it('debería responder 201 con la forma exacta del contrato { solicitud, cita }', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(Object.keys(body).sort()).toEqual(['cita', 'solicitud']);

      const cita = body.cita;
      expect(cita.id).toMatch(UUID);
      expect(cita.pacienteId).toMatch(UUID);
      expect(Object.keys(cita).sort()).toEqual(
        [
          'avisos',
          'duracionMin',
          'estado',
          'id',
          'inicio',
          'paciente',
          'pacienteId',
          'tipoConsulta',
        ].sort(),
      );
      expect(cita).toEqual({
        id: cita.id,
        inicio: '2026-09-18T13:00:00.000Z',
        duracionMin: 50,
        tipoConsulta: 'Dolor de muela desde el lunes',
        estado: 'pendiente',
        pacienteId: cita.pacienteId,
        paciente: {
          id: cita.pacienteId,
          rut: '11.111.111-1',
          nombre: 'Paciente Público',
          telefono: '+56 9 5555 5555',
          correo: 'publico@mail.com',
          consentimiento: true,
          tenantId: TENANT_A,
        },
        avisos: { solapamientos: [], fueraDeHorario: false },
      });

      const sol = body.solicitud;
      expect(Object.keys(sol).sort()).toEqual(
        [
          'citaId',
          'citaOrigen',
          'citaOrigenId',
          'tipo',
          'consentimiento',
          'correo',
          'estado',
          'id',
          'motivo',
          'nombrePaciente',
          'preferenciaHoraria',
          'recibidaEn',
          'resueltaEn',
          'rut',
          'telefono',
          'terminosVersion',
        ].sort(),
      );
      expect(sol).toEqual({
        id: SOL_A,
        estado: 'aceptada',
        rut: '11.111.111-1',
        nombrePaciente: 'Paciente Público',
        telefono: '+56 9 5555 5555',
        correo: 'publico@mail.com',
        motivo: 'Dolor de muela desde el lunes',
        preferenciaHoraria: 'viernes, 18 de septiembre a las 10:00',
        consentimiento: true,
        recibidaEn: RECIBIDA_EN,
        resueltaEn: UN_INSTANTE_ISO,
        citaId: cita.id,
        tipo: 'nueva',
        citaOrigenId: null,
        citaOrigen: null,
        terminosVersion: null,
      });
    });

    it('debería persistir la solicitud aceptada con el profesional del token como dueño de solicitud y cita', async () => {
      // Act — acepta un colega del mismo tenant (la bandeja es de la organización)
      const res = await aceptar(SOL_A, tokenColegaA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      const persistida = solicitudRepo.solicitudes.get(SOL_A);
      expect(persistida?.estado).toBe(EstadoSolicitud.ACEPTADA);
      expect(persistida?.usuarioId).toBe(COLEGA_A);
      expect(persistida?.citaId).toBe(body.cita.id);
      expect(persistida?.resueltaEn).toBeInstanceOf(Date);

      const cita = citaRepo.citas.get(body.cita.id);
      expect(cita?.tenantId).toBe(TENANT_A);
      expect(cita?.usuarioId).toBe(COLEGA_A);
      expect(cita?.estado).toBe(EstadoCita.PENDIENTE);
    });

    it('debería crear la cita con origen solicitud_publica (US-07.01, H4), sin exponerlo en la respuesta', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert — persistido…
      const body = res.body as AceptadaBody;
      const cita = citaRepo.citas.get(body.cita.id);
      expect(cita?.origen).toBe(OrigenCita.SOLICITUD_PUBLICA);
      // …y no expuesto (H11)
      expect(body.cita).not.toHaveProperty('origen');
      expect(res.text).not.toContain('solicitud_publica');
      // La bitácora del alta no lleva "quién lo pidió" (solo cancelar/reagendar)
      expect(cambioRepo.cambios.map((c) => [c.tipo, c.pedidoPor])).toEqual([
        ['creada', null],
      ]);
    });

    it('debería hacerlo todo en UNA transacción, cargando con bloqueo', async () => {
      // Act
      await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      expect(tx.abiertas).toBe(1);
      expect(solicitudRepo.cargasConBloqueo).toHaveLength(1);
      // Bitácora de la cita: "creada" por el profesional
      expect(cambioRepo.cambios.map((c) => c.tipo)).toEqual(['creada']);
      // CitaCreada y SolicitudCitaAceptada, ambos con el tx de ESA
      // transacción (ADR-12 §2)
      expect(eventos.contextos).toHaveLength(2);
      for (const contexto of eventos.contextos) {
        expect(contexto).toBe(tx.ultimoContexto);
      }
    });

    it('debería vincular al paciente existente por RUT sin crear otro ni tocar su ficha', async () => {
      // Act
      const res = await aceptar(SOL_A_RUT_CONOCIDO, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(body.cita.pacienteId).toBe(PACIENTE_CONOCIDO);
      expect(body.cita.paciente.nombre).toBe('Ana Pérez (ficha)');
      expect(pacienteRepo.pacientes.size).toBe(1);
      // Ya tenía un correo distinto: nunca se reemplaza (ADR-13 §14).
      expect(body.cita.paciente.correo).toBe('ana@mail.com');
      expect(pacienteRepo.pacientes.get(PACIENTE_CONOCIDO)?.correo).toBe(
        'ana@mail.com',
      );
    });

    it('debería completar el correo vacío del paciente existente con el de la solicitud (ADR-13 §14)', async () => {
      // Arrange — ficha vieja, anterior al correo obligatorio
      const ficha = pacienteRepo.pacientes.get(PACIENTE_CONOCIDO)!;
      pacienteRepo.pacientes.set(PACIENTE_CONOCIDO, { ...ficha, correo: null });

      // Act
      const res = await aceptar(SOL_A_RUT_CONOCIDO, tokenA).expect(201);

      // Assert — se completa SOLO el correo; el resto de la ficha no cambia
      const body = res.body as AceptadaBody;
      expect(body.cita.pacienteId).toBe(PACIENTE_CONOCIDO);
      expect(body.cita.paciente.correo).toBe('publico@mail.com');
      expect(pacienteRepo.pacientes.get(PACIENTE_CONOCIDO)).toEqual({
        ...ficha,
        correo: 'publico@mail.com',
      });
      expect(pacienteRepo.pacientes.size).toBe(1);
    });

    it('debería crear el paciente con el consentimiento que marcó el paciente', async () => {
      // Arrange — solicitud sin consentimiento y con RUT no conocido
      solicitudRepo.sembrar(
        solicitud(SOL_A, TENANT_A, { rut: '111111111', consentimiento: false }),
      );

      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(body.cita.paciente.consentimiento).toBe(false);
      expect(
        pacienteRepo.pacientes.get(body.cita.pacienteId)?.consentimiento,
      ).toBe(false);
    });

    it('debería informar solapamientos en cita.avisos sin bloquear (sigue 201)', async () => {
      // Arrange — el profesional ya tiene una cita confirmada a esa hora
      citaRepo.sembrar(
        Cita.reconstituir({
          id: CITA_EXISTENTE,
          inicio: new Date('2026-09-18T13:30:00.000Z'),
          duracionMin: 50,
          tipoConsulta: 'Control',
          estado: EstadoCita.CONFIRMADA,
          tenantId: TENANT_A,
          pacienteId: PACIENTE_CONOCIDO,
          usuarioId: USUARIO_A,
          origen: OrigenCita.MANUAL,
          creadoEn: new Date('2026-09-01T00:00:00Z'),
          actualizadoEn: new Date('2026-09-01T00:00:00Z'),
        }),
      );

      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      const avisos = (res.body as AceptadaBody).cita.avisos;
      expect(avisos.solapamientos).toEqual([
        {
          id: CITA_EXISTENTE,
          pacienteNombre: 'Ana Pérez (ficha)',
          fecha: '2026-09-18',
          hora: '10:30',
          inicio: '2026-09-18T13:30:00.000Z',
          duracionMin: 50,
          tipoConsulta: 'Control',
          estado: 'confirmada',
        },
      ]);
    });

    it('debería publicar CitaCreada y SolicitudCitaAceptada sin RUT ni nombre en el payload', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      const citaId = (res.body as AceptadaBody).cita.id;
      expect(eventos.eventos.map((e) => e.nombre)).toEqual([
        'CitaCreada',
        'SolicitudCitaAceptada',
      ]);
      expect(eventos.eventos[1].payload).toEqual({
        solicitudId: SOL_A,
        citaId,
        usuarioId: USUARIO_A,
      });
      const json = JSON.stringify(eventos.eventos);
      expect(json).not.toContain('111111111');
      expect(json).not.toContain('11.111.111-1');
      expect(json).not.toContain('Paciente Público');
    });

    it('debería ignorar tenantId/usuarioId en el cuerpo (whitelist): mandan los del token', async () => {
      // Act
      const res = await aceptar(SOL_A, tokenA, {
        ...CUERPO_ACEPTAR,
        tenantId: TENANT_B,
        usuarioId: USUARIO_B,
      }).expect(201);

      // Assert
      const cita = citaRepo.citas.get((res.body as AceptadaBody).cita.id);
      expect(cita?.tenantId).toBe(TENANT_A);
      expect(cita?.usuarioId).toBe(USUARIO_A);
    });

    it('debería responder 409 al aceptar dos veces SIN crear una segunda cita ni paciente', async () => {
      // Arrange
      await aceptar(SOL_A, tokenA).expect(201);
      const eventosAntes = eventos.eventos.length;

      // Act — un segundo profesional llega tarde
      const res = await aceptar(SOL_A, tokenColegaA).expect(409);

      // Assert
      expect(res.body).toEqual({
        statusCode: 409,
        message:
          'Transición inválida: no se puede aplicar "aceptar" a una solicitud "aceptada"',
        error: 'Conflict',
      });
      expect(citaRepo.citas.size).toBe(1);
      expect(pacienteRepo.pacientes.size).toBe(2); // el conocido + el creado
      expect(eventos.eventos).toHaveLength(eventosAntes);
      // Sigue siendo del primero
      expect(solicitudRepo.solicitudes.get(SOL_A)?.usuarioId).toBe(USUARIO_A);
    });

    it('debería responder 409 al aceptar una solicitud ya rechazada', async () => {
      // Act
      const res = await aceptar(SOL_A_RECHAZADA, tokenA).expect(409);

      // Assert
      expect((res.body as ErrorBody).message).toBe(
        'Transición inválida: no se puede aplicar "aceptar" a una solicitud "rechazada"',
      );
      expect(citaRepo.citas.size).toBe(0);
    });

    it('debería responder 404 con cuerpo idéntico para otro tenant y para una inexistente', async () => {
      // Arrange — la solicitud existe de verdad para su dueño
      const deB = await request(server())
        .get('/api/solicitudes')
        .set('Authorization', `Bearer ${tokenB}`)
        .expect(200);
      expect((deB.body as SolicitudBody[]).map((s) => s.id)).toEqual([SOL_B]);

      // Act 1 — A intenta aceptar la de B
      const otroTenant = await aceptar(SOL_B, tokenA).expect(404);

      // Act 2 — misma URL cuando ya no existe en ningún tenant
      solicitudRepo.solicitudes.delete(SOL_B);
      const inexistente = await aceptar(SOL_B, tokenA).expect(404);

      // Assert
      expect(otroTenant.body).toEqual({
        statusCode: 404,
        message: `Solicitud "${SOL_B}" no encontrada`,
        error: 'Not Found',
      });
      expect(otroTenant.text).toBe(inexistente.text);
      expect(otroTenant.text).not.toContain(TENANT_B);
      expect(citaRepo.citas.size).toBe(0);
    });

    it('debería responder 404 para un UUID que no existe', async () => {
      await aceptar(INEXISTENTE, tokenA).expect(404);
    });
  });

  // ---------------------------------------------------------------------
  describe('POST /api/solicitudes/:id/rechazar', () => {
    it('debería responder 200 con SolicitudBandejaDto rechazada, sin crear cita ni paciente', async () => {
      // Act
      const res = await rechazar(SOL_A, tokenA).expect(200);

      // Assert
      expect(res.body).toEqual({
        id: SOL_A,
        estado: 'rechazada',
        rut: '11.111.111-1',
        nombrePaciente: 'Paciente Público',
        telefono: '+56 9 5555 5555',
        correo: 'publico@mail.com',
        motivo: 'Dolor de muela desde el lunes',
        preferenciaHoraria: 'viernes, 18 de septiembre a las 10:00',
        consentimiento: true,
        recibidaEn: RECIBIDA_EN,
        resueltaEn: UN_INSTANTE_ISO,
        citaId: null,
        tipo: 'nueva',
        citaOrigenId: null,
        citaOrigen: null,
        terminosVersion: null,
      });
      expect(citaRepo.citas.size).toBe(0);
      expect(pacienteRepo.pacientes.size).toBe(1);
      const persistida = solicitudRepo.solicitudes.get(SOL_A);
      expect(persistida?.estado).toBe(EstadoSolicitud.RECHAZADA);
      expect(persistida?.usuarioId).toBe(USUARIO_A);
      expect(tx.abiertas).toBe(1);
      expect(solicitudRepo.cargasConBloqueo).toHaveLength(1);
      // SolicitudCitaRechazada, con el tx de ESA transacción (ADR-12 §2)
      expect(eventos.contextos).toHaveLength(1);
      expect(eventos.contextos[0]).toBe(tx.ultimoContexto);
    });

    it('debería descartar un cuerpo si llega (no se guarda motivo)', async () => {
      // Act
      await request(server())
        .post(`/api/solicitudes/${SOL_A}/rechazar`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ motivo: 'no atiendo esto' })
        .expect(200);

      // Assert
      expect(
        JSON.stringify(solicitudRepo.solicitudes.get(SOL_A)),
      ).not.toContain('no atiendo esto');
    });

    it('debería publicar SolicitudCitaRechazada con solo ids', async () => {
      // Act
      await rechazar(SOL_A, tokenA).expect(200);

      // Assert
      expect(eventos.eventos).toHaveLength(1);
      expect(eventos.eventos[0].nombre).toBe('SolicitudCitaRechazada');
      expect(eventos.eventos[0].payload).toEqual({
        solicitudId: SOL_A,
        usuarioId: USUARIO_A,
      });
    });

    it('debería responder 409 al rechazar dos veces', async () => {
      // Arrange
      await rechazar(SOL_A, tokenA).expect(200);

      // Act
      const res = await rechazar(SOL_A, tokenA).expect(409);

      // Assert
      expect((res.body as ErrorBody).message).toBe(
        'Transición inválida: no se puede aplicar "rechazar" a una solicitud "rechazada"',
      );
      expect(eventos.eventos).toHaveLength(1);
    });

    it('debería responder 409 al rechazar una solicitud ya aceptada (no deja una cita huérfana)', async () => {
      // Arrange
      const aceptada = await aceptar(SOL_A, tokenA).expect(201);

      // Act
      await rechazar(SOL_A, tokenColegaA).expect(409);

      // Assert
      const persistida = solicitudRepo.solicitudes.get(SOL_A);
      expect(persistida?.estado).toBe(EstadoSolicitud.ACEPTADA);
      expect(persistida?.citaId).toBe((aceptada.body as AceptadaBody).cita.id);
    });

    it('debería responder 404 para una solicitud de otro tenant', async () => {
      // Act
      await rechazar(SOL_B, tokenA).expect(404);

      // Assert
      expect(estadoPersistido(SOL_B)).toBe(EstadoSolicitud.RECIBIDA);
    });
  });

  // ---------------------------------------------------------------------
  // Fase 3 (R2-R5): una petición de otra hora en la bandeja.
  describe('peticiones de otra hora (reagendamiento, Fase 3)', () => {
    const CITA_ORIGEN = '0c1a0000-0000-4000-8000-0000000000c1';
    const SOL_REAGENDA = '5f0c0000-0000-4000-8000-0000000000c2';
    const ENLACE = 'e1000000-0000-4000-8000-0000000000c3';
    const PACIENTE_ORIGEN = 'aaaaaaaa-aaaa-4aaa-8aaa-0000000000c4';
    const INICIO_ORIGINAL = '2026-09-21T13:00:00.000Z';

    const sembrarPeticion = (estadoCita = EstadoCita.CONFIRMADA): void => {
      pacienteRepo.pacientes.set(PACIENTE_ORIGEN, {
        id: PACIENTE_ORIGEN,
        rut: null,
        nombre: 'Paciente Reagenda',
        telefono: '+56 9 4444 4444',
        correo: null,
        consentimiento: true,
        tenantId: TENANT_A,
      });
      citaRepo.sembrar(
        Cita.reconstituir({
          id: CITA_ORIGEN,
          inicio: new Date(INICIO_ORIGINAL),
          duracionMin: 45,
          tipoConsulta: 'Control',
          estado: estadoCita,
          tenantId: TENANT_A,
          pacienteId: PACIENTE_ORIGEN,
          usuarioId: USUARIO_A,
          origen: OrigenCita.MANUAL,
          creadoEn: new Date('2026-09-01T00:00:00Z'),
          actualizadoEn: new Date('2026-09-01T00:00:00Z'),
        }),
      );
      solicitudRepo.sembrar(
        SolicitudCita.reconstituir({
          id: SOL_REAGENDA,
          tenantId: TENANT_A,
          usuarioId: USUARIO_A,
          rut: null,
          nombrePaciente: 'Paciente Reagenda',
          telefono: '+56 9 4444 4444',
          correo: null,
          motivo: '',
          preferenciaHoraria: 'martes en la tarde',
          consentimiento: true,
          estado: EstadoSolicitud.RECIBIDA,
          citaId: null,
          recibidaEn: new Date('2026-09-18T12:00:00.000Z'),
          resueltaEn: null,
          tipo: TipoSolicitud.REAGENDAMIENTO,
          citaOrigenId: CITA_ORIGEN,
          enlaceId: ENLACE,
        }),
      );
    };

    const listarDeCita = (token: string, citaOrigenId = CITA_ORIGEN) =>
      request(server())
        .get(`/api/solicitudes?citaOrigenId=${citaOrigenId}&estado=recibida`)
        .set('Authorization', `Bearer ${token}`);

    beforeEach(() => {
      sembrarPeticion();
    });

    it('GET ?citaOrigenId=&estado=recibida → solo la petición de esa cita, con tipo y citaOrigen', async () => {
      // Act
      const res = await listarDeCita(tokenA).expect(200);

      // Assert
      expect(res.body).toEqual([
        {
          id: SOL_REAGENDA,
          estado: 'recibida',
          rut: null,
          nombrePaciente: 'Paciente Reagenda',
          telefono: '+56 9 4444 4444',
          correo: null,
          motivo: '',
          preferenciaHoraria: 'martes en la tarde',
          consentimiento: true,
          recibidaEn: '2026-09-18T12:00:00.000Z',
          resueltaEn: null,
          citaId: null,
          tipo: 'reagendamiento',
          citaOrigenId: CITA_ORIGEN,
          citaOrigen: {
            inicio: INICIO_ORIGINAL,
            duracionMin: 45,
            estado: 'confirmada',
          },
          // US-11: una petición de otra hora nunca trae versión (CHECK).
          terminosVersion: null,
        },
      ]);
      expect(res.text).not.toContain(ENLACE);
    });

    it('GET ?citaOrigenId= con el token de OTRO tenant → lista vacía', async () => {
      // Act
      const res = await listarDeCita(tokenB).expect(200);

      // Assert
      expect(res.body).toEqual([]);
    });

    it('GET ?citaOrigenId=no-uuid → 400', async () => {
      await listarDeCita(tokenA, 'no-uuid').expect(400);
    });

    it('aceptar con SOLO fecha y hora MUEVE la misma cita (mismo id, pendiente), sin crear cita ni paciente', async () => {
      // Arrange
      const pacientesAntes = pacienteRepo.pacientes.size;

      // Act
      const res = await aceptar(SOL_REAGENDA, tokenColegaA, {
        inicio: '2026-09-22T16:00:00-03:00',
      }).expect(201);

      // Assert — la respuesta
      const body = res.body as AceptadaBody;
      expect(body.cita).toMatchObject({
        id: CITA_ORIGEN,
        inicio: '2026-09-22T19:00:00.000Z',
        estado: 'pendiente',
        duracionMin: 45,
        tipoConsulta: 'Control',
        avisos: { solapamientos: [], fueraDeHorario: false },
      });
      expect(body.solicitud).toMatchObject({
        id: SOL_REAGENDA,
        estado: 'aceptada',
        tipo: 'reagendamiento',
        citaId: CITA_ORIGEN,
        citaOrigenId: CITA_ORIGEN,
        citaOrigen: {
          inicio: '2026-09-22T19:00:00.000Z',
          duracionMin: 45,
          estado: 'pendiente',
        },
      });
      // Persistido: la MISMA cita movida; nada nuevo
      expect(citaRepo.citas.size).toBe(1);
      const movida = citaRepo.citas.get(CITA_ORIGEN)!;
      expect(movida.inicio.toISOString()).toBe('2026-09-22T19:00:00.000Z');
      expect(movida.estado).toBe(EstadoCita.PENDIENTE);
      expect(movida.usuarioId).toBe(USUARIO_A);
      expect(pacienteRepo.pacientes.size).toBe(pacientesAntes);
      const sol = solicitudRepo.solicitudes.get(SOL_REAGENDA)!;
      expect(sol.estado).toBe(EstadoSolicitud.ACEPTADA);
      expect(sol.citaId).toBe(CITA_ORIGEN);
      expect(sol.usuarioId).toBe(COLEGA_A);
      // Bitácora y hechos, en UNA transacción
      expect(cambioRepo.cambios.map((c) => c.tipo)).toEqual(['reagendada']);
      expect(eventos.eventos.map((e) => e.nombre)).toEqual([
        'CitaReagendada',
        'SolicitudCitaAceptada',
      ]);
      expect(eventos.eventos[0].payload).toMatchObject({
        citaId: CITA_ORIGEN,
        usuarioId: USUARIO_A,
        actor: { tipo: 'profesional', id: COLEGA_A },
      });
      expect(tx.abiertas).toBe(1);
    });

    it('aceptar deja pedido_por = paciente en la bitácora (US-07.01, H3) y conserva el origen de la cita movida', async () => {
      // Act
      await aceptar(SOL_REAGENDA, tokenColegaA, {
        inicio: '2026-09-22T16:00:00-03:00',
      }).expect(201);

      // Assert — la hizo el profesional, la pidió el paciente
      expect(cambioRepo.cambios).toHaveLength(1);
      expect(cambioRepo.cambios[0]).toMatchObject({
        tipo: 'reagendada',
        actorTipo: 'profesional',
        actorId: COLEGA_A,
        pedidoPor: PedidoPor.PACIENTE,
      });
      // Reagendar no es un origen: la cita sigue siendo manual
      expect(citaRepo.citas.get(CITA_ORIGEN)?.origen).toBe(OrigenCita.MANUAL);
      // Y no viaja en el hecho
      expect(eventos.eventos[0].payload).not.toHaveProperty('pedidoPor');
    });

    it('aceptar con la cita de origen ya terminal → 409, sin resolver la solicitud', async () => {
      // Arrange
      citaRepo.citas.clear();
      sembrarPeticion(EstadoCita.CANCELADA);

      // Act
      const res = await aceptar(SOL_REAGENDA, tokenA, {
        inicio: '2026-09-22T16:00:00-03:00',
      }).expect(409);

      // Assert
      expect((res.body as ErrorBody).statusCode).toBe(409);
      expect(estadoPersistido(SOL_REAGENDA)).toBe(EstadoSolicitud.RECIBIDA);
      expect(citaRepo.citas.get(CITA_ORIGEN)?.inicio.toISOString()).toBe(
        INICIO_ORIGINAL,
      );
    });

    it('rechazar NO toca la cita de origen (R3)', async () => {
      // Act
      const res = await rechazar(SOL_REAGENDA, tokenA).expect(200);

      // Assert
      expect(res.body).toMatchObject({
        estado: 'rechazada',
        tipo: 'reagendamiento',
        citaId: null,
        citaOrigen: { inicio: INICIO_ORIGINAL, estado: 'confirmada' },
      });
      const cita = citaRepo.citas.get(CITA_ORIGEN)!;
      expect(cita.inicio.toISOString()).toBe(INICIO_ORIGINAL);
      expect(cita.estado).toBe(EstadoCita.CONFIRMADA);
      expect(cambioRepo.cambios).toEqual([]);
    });

    it('GET ?estado=descartada → 200 (estado válido desde la Fase 3)', async () => {
      await request(server())
        .get('/api/solicitudes?estado=descartada')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);
    });
  });

  // ---------------------------------------------------------------------
  // US-11 (ADR-16 §5–§6, D5, D10, D13): el formulario público exige la
  // autorización y la versión (400 ANTES de buscar la organización), la
  // versión se ve en la bandeja y, al aceptar, nace la fila
  // `formulario_publico` con la hora del envío.
  describe('US-11: términos del paciente en el formulario y en la bandeja', () => {
    const FORMULARIO = {
      rut: '15.678.901-1',
      nombrePaciente: 'Paciente del Formulario',
      telefono: '+56 9 6666 6666',
      correo: 'formulario@mail.com',
      motivo: 'Control',
      preferenciaHoraria: 'mañanas',
      consentimiento: true,
      terminosVersion: '1.0',
    };

    const enviar = (cuerpo: Record<string, unknown>, slug = SLUG_A) =>
      request(server()).post(`/api/publico/${slug}/solicitudes`).send(cuerpo);

    const sin = (
      campo: 'consentimiento' | 'terminosVersion',
    ): Record<string, unknown> => {
      const cuerpo: Record<string, unknown> = { ...FORMULARIO };
      delete cuerpo[campo];
      return cuerpo;
    };

    describe('POST /api/publico/:tenantSlug/solicitudes', () => {
      it('debería responder 202 con la casilla y la versión, y guardar la versión', async () => {
        // Arrange
        const antes = solicitudRepo.solicitudes.size;

        // Act
        await enviar(FORMULARIO).expect(202);

        // Assert
        expect(solicitudRepo.solicitudes.size).toBe(antes + 1);
        const guardada = [...solicitudRepo.solicitudes.values()].find(
          (s) => s.nombrePaciente === 'Paciente del Formulario',
        );
        expect(guardada).toMatchObject({
          consentimiento: true,
          terminosVersion: '1.0',
          tipo: TipoSolicitud.NUEVA,
        });
        // Una transacción: la solicitud y su hecho, solo con el id (ADR-19).
        expect(tx.abiertas).toBe(1);
        expect(eventos.eventos).toEqual([
          expect.objectContaining({
            nombre: 'SolicitudCitaRecibida',
            tenantId: TENANT_A,
            payload: { solicitudId: guardada?.id },
          }),
        ]);
        expect(eventos.contextos).toEqual([tx.ultimoContexto]);
        // Sin aceptación: la fila nace al aceptarla (D10)
        expect(aceptacionRepo.aceptaciones).toHaveLength(0);
      });

      it.each<[string, Record<string, unknown>, string]>([
        [
          'consentimiento: false',
          { ...FORMULARIO, consentimiento: false },
          'Debes aceptar los términos de uso y el aviso de privacidad',
        ],
        [
          'sin consentimiento',
          sin('consentimiento'),
          'Debes aceptar los términos de uso y el aviso de privacidad',
        ],
        [
          'sin terminosVersion',
          sin('terminosVersion'),
          MENSAJE_VERSION_TERMINOS_NO_VIGENTE,
        ],
        [
          'una versión desconocida',
          { ...FORMULARIO, terminosVersion: '9.9' },
          MENSAJE_VERSION_TERMINOS_NO_VIGENTE,
        ],
      ])(
        'debería responder 400 con %s, sin guardar nada',
        async (_caso, cuerpo, mensaje) => {
          // Arrange
          const antes = solicitudRepo.solicitudes.size;

          // Act
          const res = await enviar(cuerpo).expect(400);

          // Assert
          expect((res.body as ErrorBody).message).toEqual(
            expect.arrayContaining([mensaje]),
          );
          expect(solicitudRepo.solicitudes.size).toBe(antes);
        },
      );

      it('el 400 llega ANTES de buscar la organización: con un slug que no existe también es 400 (y el 202 sigue uniforme)', async () => {
        // Act & Assert
        await enviar(
          { ...FORMULARIO, consentimiento: false },
          'no-existe',
        ).expect(400);
        await enviar(FORMULARIO, 'no-existe').expect(202);
      });
    });

    it('GET /api/solicitudes: la que trae versión la muestra; la anterior al despliegue, null', async () => {
      // Arrange
      await enviar(FORMULARIO).expect(202);

      // Act
      const res = await request(server())
        .get('/api/solicitudes')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      // Assert
      const lista = res.body as SolicitudBody[];
      expect(
        lista.find((s) => s.nombrePaciente === 'Paciente del Formulario')
          ?.terminosVersion,
      ).toBe('1.0');
      expect(lista.find((s) => s.id === SOL_A)?.terminosVersion).toBeNull();
    });

    it('aceptar una con versión: la fila formulario_publico con la solicitud y la hora del ENVÍO, y la respuesta con consentimiento: true', async () => {
      // Arrange
      solicitudRepo.sembrar(
        solicitud(SOL_A, TENANT_A, { terminosVersion: '1.0' }),
      );

      // Act
      const res = await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(body.cita.paciente.consentimiento).toBe(true);
      expect(body.solicitud.terminosVersion).toBe('1.0');
      expect(aceptacionRepo.filas()).toEqual([
        expect.objectContaining({
          tenantId: TENANT_A,
          pacienteId: body.cita.pacienteId,
          version: '1.0',
          canal: CanalAceptacion.FORMULARIO_PUBLICO,
          aceptadaEn: new Date(RECIBIDA_EN),
          solicitudId: SOL_A,
          usuarioId: null,
          enlaceId: null,
        }),
      ]);
      // Una sola transacción para todo
      expect(tx.abiertas).toBe(1);
    });

    it('aceptar una con versión de un paciente que ya existía por RUT con consentimiento false: su ficha queda en true', async () => {
      // Arrange — la ficha conocida (12.345.678-5), sin autorización
      pacienteRepo.pacientes.set(PACIENTE_CONOCIDO, {
        ...pacienteRepo.pacientes.get(PACIENTE_CONOCIDO)!,
        consentimiento: false,
      });
      solicitudRepo.sembrar(
        solicitud(SOL_A_RUT_CONOCIDO, TENANT_A, {
          rut: '123456785',
          consentimiento: true,
          terminosVersion: '1.0',
        }),
      );

      // Act
      const res = await aceptar(SOL_A_RUT_CONOCIDO, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(body.cita.pacienteId).toBe(PACIENTE_CONOCIDO);
      expect(body.cita.paciente.consentimiento).toBe(true);
      expect(
        pacienteRepo.pacientes.get(PACIENTE_CONOCIDO)?.consentimiento,
      ).toBe(true);
      expect(pacienteRepo.pacientes.size).toBe(1);
      expect(aceptacionRepo.filas().map((a) => a.pacienteId)).toEqual([
        PACIENTE_CONOCIDO,
      ]);
    });

    it('aceptar una SIN versión (anterior al despliegue) no registra nada', async () => {
      // Act
      await aceptar(SOL_A, tokenA).expect(201);

      // Assert
      expect(aceptacionRepo.aceptaciones).toHaveLength(0);
    });

    it('rechazar una con versión no registra nada: la versión queda solo en la solicitud', async () => {
      // Arrange
      solicitudRepo.sembrar(
        solicitud(SOL_A, TENANT_A, { terminosVersion: '1.0' }),
      );

      // Act
      const res = await rechazar(SOL_A, tokenA).expect(200);

      // Assert
      expect((res.body as SolicitudBody).terminosVersion).toBe('1.0');
      expect(aceptacionRepo.aceptaciones).toHaveLength(0);
    });

    it('de punta a punta: formulario → bandeja → aceptar deja la fila con la hora del envío', async () => {
      // Arrange
      await enviar(FORMULARIO).expect(202);
      const enviada = [...solicitudRepo.solicitudes.values()].find(
        (s) => s.nombrePaciente === 'Paciente del Formulario',
      )!;

      // Act
      const res = await aceptar(enviada.id, tokenA).expect(201);

      // Assert
      const body = res.body as AceptadaBody;
      expect(aceptacionRepo.filas()).toEqual([
        expect.objectContaining({
          canal: CanalAceptacion.FORMULARIO_PUBLICO,
          solicitudId: enviada.id,
          pacienteId: body.cita.pacienteId,
          aceptadaEn: enviada.recibidaEn,
        }),
      ]);
      expect(
        pacienteRepo.pacientes.get(body.cita.pacienteId)?.consentimiento,
      ).toBe(true);
    });
  });
});
